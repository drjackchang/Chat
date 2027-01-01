'use strict';
/**
 * 寫 ZIP 檔（活動封存用，不依賴其他套件）
 * 照片、影片本來就壓縮過，直接存放；文字（對話紀錄）才壓縮。檔案一段一段讀寫，不會把整支影片讀進記憶體。
 * 支援 ZIP64：整包超過 4GB 或超過 65535 個檔案也能用。單一檔案上限 4GB（Lian 的上傳上限遠低於這個）。
 */
const fsp = require('fs/promises');
const zlib = require('zlib');
const { promisify } = require('util');
const deflateRaw = promisify(zlib.deflateRaw);

const U32 = 0xffffffff, U16 = 0xffff;
const CHUNK = 1024 * 1024;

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
  #header(name, method, dos) {
    const b = Buffer.alloc(30);
    b.writeUInt32LE(0x04034b50, 0); b.writeUInt16LE(20, 4); b.writeUInt16LE(0x0800, 6); // 0x0800：檔名是 UTF-8
    b.writeUInt16LE(method, 8); b.writeUInt16LE(dos.time, 10); b.writeUInt16LE(dos.date, 12);
    b.writeUInt16LE(name.length, 26);
    return Buffer.concat([b, name]);
  }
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
    const start = this.pos;
    for (const e of this.entries) {
      const big = e.offset >= U32;
      const b = Buffer.alloc(46);
      b.writeUInt32LE(0x02014b50, 0); b.writeUInt16LE(big ? 45 : 20, 4); b.writeUInt16LE(big ? 45 : 20, 6); b.writeUInt16LE(0x0800, 8);
      b.writeUInt16LE(e.method, 10); b.writeUInt16LE(e.dos.time, 12); b.writeUInt16LE(e.dos.date, 14);
      b.writeUInt32LE(e.crc, 16); b.writeUInt32LE(e.csize, 20); b.writeUInt32LE(e.size, 24);
      b.writeUInt16LE(e.name.length, 28); b.writeUInt16LE(big ? 12 : 0, 30);
      b.writeUInt32LE(big ? U32 : e.offset, 42);
      const extra = Buffer.alloc(big ? 12 : 0);
      if (big) { extra.writeUInt16LE(1, 0); extra.writeUInt16LE(8, 2); extra.writeBigUInt64LE(BigInt(e.offset), 4); }
      await this.#write(Buffer.concat([b, e.name, extra]));
    }
    const size = this.pos - start, n = this.entries.length;
    if (start >= U32 || size >= U32 || n >= U16) {
      const z = Buffer.alloc(56), at = this.pos;
      z.writeUInt32LE(0x06064b50, 0); z.writeBigUInt64LE(44n, 4); z.writeUInt16LE(45, 12); z.writeUInt16LE(45, 14);
      z.writeBigUInt64LE(BigInt(n), 24); z.writeBigUInt64LE(BigInt(n), 32); z.writeBigUInt64LE(BigInt(size), 40); z.writeBigUInt64LE(BigInt(start), 48);
      const loc = Buffer.alloc(20);
      loc.writeUInt32LE(0x07064b50, 0); loc.writeBigUInt64LE(BigInt(at), 8); loc.writeUInt32LE(1, 16);
      await this.#write(Buffer.concat([z, loc]));
    }
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(Math.min(n, U16), 8); end.writeUInt16LE(Math.min(n, U16), 10);
    end.writeUInt32LE(Math.min(size, U32), 12); end.writeUInt32LE(Math.min(start, U32), 16);
    await this.#write(end);
    await this.fh.sync(); // 確定真的寫進硬碟，後面才敢刪原始資料
    await this.fh.close(); this.fh = null;
    return this.pos;
  }
  async abort() { try { await this.fh?.close(); } catch { /* ignore */ } this.fh = null; }
}

module.exports = { ZipWriter };
