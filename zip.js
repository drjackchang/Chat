'use strict';
/**
 * 寫 ZIP 檔（活動封存、打包下載用，不依賴其他套件）
 * 照片、影片本來就壓縮過，直接存放；文字（對話紀錄）才壓縮。檔案一段一段讀寫，不會把整支影片讀進記憶體。
 * 支援 ZIP64：整包超過 4GB 或超過 65535 個檔案也能用。單一檔案上限 4GB（Lian 的上傳上限遠低於這個）。
 */
const fs = require('fs');
const fsp = require('fs/promises');
const zlib = require('zlib');
const { promisify } = require('util');
const deflateRaw = promisify(zlib.deflateRaw);

const U32 = 0xffffffff, U16 = 0xffff;
const CHUNK = 1024 * 1024;

function header(name, method, dos) {
  const b = Buffer.alloc(30);
  b.writeUInt32LE(0x04034b50, 0); b.writeUInt16LE(20, 4); b.writeUInt16LE(0x0800, 6); // 0x0800：檔名是 UTF-8
  b.writeUInt16LE(method, 8); b.writeUInt16LE(dos.time, 10); b.writeUInt16LE(dos.date, 12);
  b.writeUInt16LE(name.length, 26);
  return Buffer.concat([b, name]);
}
/** ZIP 最後面的目錄；start：目錄開始的位置 */
function* directory(entries, start) {
  let size = 0;
  for (const e of entries) {
    const big = e.offset >= U32;
    const b = Buffer.alloc(46);
    b.writeUInt32LE(0x02014b50, 0); b.writeUInt16LE(big ? 45 : 20, 4); b.writeUInt16LE(big ? 45 : 20, 6); b.writeUInt16LE(0x0800, 8);
    b.writeUInt16LE(e.method, 10); b.writeUInt16LE(e.dos.time, 12); b.writeUInt16LE(e.dos.date, 14);
    b.writeUInt32LE(e.crc, 16); b.writeUInt32LE(e.csize, 20); b.writeUInt32LE(e.size, 24);
    b.writeUInt16LE(e.name.length, 28); b.writeUInt16LE(big ? 12 : 0, 30);
    b.writeUInt32LE(big ? U32 : e.offset, 42);
    const extra = Buffer.alloc(big ? 12 : 0);
    if (big) { extra.writeUInt16LE(1, 0); extra.writeUInt16LE(8, 2); extra.writeBigUInt64LE(BigInt(e.offset), 4); }
    const out = Buffer.concat([b, e.name, extra]);
    size += out.length;
    yield out;
  }
  const n = entries.length;
  if (start >= U32 || size >= U32 || n >= U16) {
    const z = Buffer.alloc(56), at = start + size;
    z.writeUInt32LE(0x06064b50, 0); z.writeBigUInt64LE(44n, 4); z.writeUInt16LE(45, 12); z.writeUInt16LE(45, 14);
    z.writeBigUInt64LE(BigInt(n), 24); z.writeBigUInt64LE(BigInt(n), 32); z.writeBigUInt64LE(BigInt(size), 40); z.writeBigUInt64LE(BigInt(start), 48);
    const loc = Buffer.alloc(20);
    loc.writeUInt32LE(0x07064b50, 0); loc.writeBigUInt64LE(BigInt(at), 8); loc.writeUInt32LE(1, 16);
    yield Buffer.concat([z, loc]);
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(Math.min(n, U16), 8); end.writeUInt16LE(Math.min(n, U16), 10);
  end.writeUInt32LE(Math.min(size, U32), 12); end.writeUInt32LE(Math.min(start, U32), 16);
  yield end;
}

// ── 直接送給下載的人（不另外存檔）。files：[{ name, src, size, dos }]，內容不壓縮，所以整包大小事先就算得出來
function layout(files) {
  let pos = 0;
  const entries = files.map((f) => {
    const name = Buffer.from(f.name, 'utf8');
    const e = { name, method: 0, dos: f.dos, crc: 0, csize: f.size, size: f.size, offset: pos };
    pos += 30 + name.length + f.size;
    return e;
  });
  return { entries, start: pos };
}
function zipSize(files) {
  const { entries, start } = layout(files);
  let n = start;
  for (const b of directory(entries, start)) n += b.length;
  return n;
}
async function crcOfFile(src) {
  let crc = 0;
  for await (const part of fs.createReadStream(src, { highWaterMark: CHUNK })) crc = zlib.crc32(part, crc);
  return crc;
}
/** crcOf(file)：回傳檔案的 CRC（放在檔頭，解壓縮軟體的相容性最好） */
async function streamZip(res, files, crcOf) {
  const { entries, start } = layout(files);
  const put = async (buf) => {
    if (res.destroyed) throw new Error('對方中斷下載');
    if (!res.write(buf)) await new Promise((ok, no) => {
      const done = () => { res.off('drain', good); res.off('close', bad); };
      const good = () => { done(); ok(); }, bad = () => { done(); no(new Error('對方中斷下載')); };
      res.on('drain', good); res.on('close', bad);
    });
  };
  for (const [i, f] of files.entries()) {
    const e = entries[i];
    if (e.size >= U32) throw new Error('單一檔案超過 4GB');
    e.crc = await crcOf(f);
    const head = header(e.name, 0, e.dos);
    head.writeUInt32LE(e.crc, 14); head.writeUInt32LE(e.size, 18); head.writeUInt32LE(e.size, 22);
    await put(head);
    let n = 0;
    for await (const part of fs.createReadStream(f.src, { highWaterMark: CHUNK })) { n += part.length; await put(part); }
    if (n !== e.size) throw new Error('檔案大小有變動');
  }
  for (const b of directory(entries, start)) await put(b);
  res.end();
}

class ZipWriter {
  constructor(fh) { this.fh = fh; this.pos = 0; this.entries = []; }
  static async create(fp) { return new ZipWriter(await fsp.open(fp, 'wx')); }

  async #write(buf) {
    let off = 0;
    while (off < buf.length) {
      const { bytesWritten } = await this.fh.write(buf, off, buf.length - off, this.pos + off);
      if (!bytesWritten) throw new Error('ZIP 寫入失敗');
      off += bytesWritten;
    }
    this.pos += buf.length;
  }
  #header(name, method, dos) { return header(name, method, dos); }
  /** 小檔案（文字）：壓縮後寫入 */
  async addBuffer(name, data, dos) {
    const n = Buffer.from(name, 'utf8'), packed = await deflateRaw(data);
    const e = { name: n, method: 8, dos, crc: zlib.crc32(data), csize: packed.length, size: data.length, offset: this.pos };
    const head = this.#header(n, 8, dos);
    head.writeUInt32LE(e.crc, 14); head.writeUInt32LE(e.csize, 18); head.writeUInt32LE(e.size, 22);
    await this.#write(head); await this.#write(packed);
    this.entries.push(e);
  }
  /** 照片、影片、檔案：邊讀邊寫，最後回頭補上 CRC 和大小。來源檔打不開時會丟出錯誤，ZIP 不受影響 */
  async addFile(name, src, dos) {
    const from = await fsp.open(src, 'r');
    try {
      const n = Buffer.from(name, 'utf8');
      const e = { name: n, method: 0, dos, crc: 0, csize: 0, size: 0, offset: this.pos };
      await this.#write(this.#header(n, 0, dos));
      const buf = Buffer.allocUnsafe(CHUNK);
      for (;;) {
        const { bytesRead } = await from.read(buf, 0, CHUNK, e.size);
        if (!bytesRead) break;
        const part = buf.subarray(0, bytesRead);
        e.crc = zlib.crc32(part, e.crc); e.size += bytesRead;
        await this.#write(part);
      }
      if (e.size >= U32) throw new Error('單一檔案超過 4GB');
      e.csize = e.size;
      const fix = Buffer.alloc(12);
      fix.writeUInt32LE(e.crc, 0); fix.writeUInt32LE(e.csize, 4); fix.writeUInt32LE(e.size, 8);
      await this.fh.write(fix, 0, 12, e.offset + 14);
      this.entries.push(e);
    } finally { await from.close(); }
  }
  /** 寫入目錄並關檔，回傳整包大小 */
  async finish() {
    for (const b of directory(this.entries, this.pos)) await this.#write(b);
    await this.fh.sync(); // 確定真的寫進硬碟，後面才敢刪原始資料
    await this.fh.close(); this.fh = null;
    return this.pos;
  }
  async abort() { try { await this.fh?.close(); } catch { /* ignore */ } this.fh = null; }
}

module.exports = { ZipWriter, zipSize, streamZip, crcOfFile };
