'use strict';
/**
 * 每個人的儲存空間：用量、快滿提醒、滿了自動清掉最早的檔案，以及一鍵打包下載
 *
 * 規則：
 *   - 算在「上傳的人」頭上，別人轉傳同一個檔案不會重複算。
 *   - 滿了才清，清到放得下為止。順序：沒有人在用的 → 檔案 → 影片、照片、語音；同一類從最早的開始。
 *   - 不會自動清掉：相簿裡的、貼圖、頭像、待處理檢舉的證據、活動封存檔、剛上傳還沒送出的。
 *   - 活動封存檔由系統產生，也不算在空間裡。
 *   - UNLIMITED_USERS 裡的帳號不限容量，不提醒也不清；但硬碟快滿時一樣不收。
 *   - 清掉的檔案，訊息還在，附件標成 expired（畫面顯示「檔案已過期」）。
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { zipSize, streamZip, crcOfFile } = require('./zip');

const DAY = 86400e3;
const FRESH = DAY;              // 上傳後這段時間內還沒被用到，可能正要送出，先不當成垃圾
const TICKET_TTL = 30 * 60e3;   // 打包下載連結的有效時間
const KINDS = ['image', 'video', 'file', 'audio', 'album', 'archive'];

module.exports = function createStorage({ db, q, now, fail, route, UPLOAD_DIR, UPLOAD_RE, isMember, memberIds, requireMember,
  sendToUser, broadcastChat, pushToUser, isEn, unreadTotal, getMsg, SERVER_NAME }) {
  const QUOTA = (Number(process.env.USER_QUOTA_MB) || 5120) * 1048576;
  // 不限容量的帳號 ID，逗號分隔
  const UNLIMITED = new Set((process.env.UNLIMITED_USERS ?? 'emtpjack').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean));
  const limitOf = (uid) => UNLIMITED.has(q('SELECT username AS n FROM users WHERE id = ?').get(uid)?.n.toLowerCase()) ? Infinity : QUOTA;
  // 整台 NAS 至少保留這麼多空間，低於就不再收檔案（0 也可以，代表不保留）
  const MIN_FREE = (process.env.MIN_FREE_GB === undefined ? 20 : Number(process.env.MIN_FREE_GB) || 0) * 1024 ** 3;

  db.exec(`
  CREATE TABLE IF NOT EXISTS uploads (
    url TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL,                -- 誰上傳的（帳號刪除後，被別人轉傳的檔案還會留著）
    size INTEGER NOT NULL,
    kind TEXT NOT NULL DEFAULT 'upload',     -- upload | archive（活動封存檔）
    crc INTEGER,                             -- 打包用，第一次算好就記下來
    created_at INTEGER NOT NULL,
    gone_at INTEGER                          -- 被自動清掉的時間
  );
  CREATE INDEX IF NOT EXISTS idx_uploads_user ON uploads(user_id, created_at);
  CREATE INDEX IF NOT EXISTS idx_messages_att_url ON messages(json_extract(attachment, '$.url')) WHERE attachment IS NOT NULL;
  CREATE INDEX IF NOT EXISTS idx_album_items_url ON album_items(url);
  CREATE INDEX IF NOT EXISTS idx_stickers_url ON stickers(url);`);
  if (!db.prepare('PRAGMA table_info(users)').all().some((c) => c.name === 'storage_warn')) {
    db.exec('ALTER TABLE users ADD COLUMN storage_warn INTEGER NOT NULL DEFAULT 0');
  }
  const BY_URL = "attachment IS NOT NULL AND json_extract(attachment, '$.url') = ?";
  const fileOf = (url) => path.join(UPLOAD_DIR, path.basename(url));

  // ── 補登以前上傳的檔案：看是誰最早用到它。查不到主人的就不算在任何人頭上
  function backfill() {
    const known = new Set(q('SELECT url FROM uploads').all().map((r) => r.url));
    const names = fs.readdirSync(UPLOAD_DIR).filter((f) => UPLOAD_RE.test('/uploads/' + f) && !known.has('/uploads/' + f));
    if (!names.length) return;
    const ins = q('INSERT OR IGNORE INTO uploads (url, user_id, size, kind, created_at) VALUES (?, ?, ?, ?, ?)');
    let n = 0;
    db.exec('BEGIN');
    try {
      for (const f of names) {
        const url = '/uploads/' + f;
        const m = q(`SELECT sender_id AS uid, attachment FROM messages WHERE ${BY_URL} AND sender_id IS NOT NULL ORDER BY id LIMIT 1`).get(url);
        const uid = m?.uid
          ?? q('SELECT added_by AS uid FROM album_items WHERE url = ? ORDER BY id LIMIT 1').get(url)?.uid
          ?? q('SELECT user_id AS uid FROM stickers WHERE url = ? ORDER BY id LIMIT 1').get(url)?.uid
          ?? q('SELECT id AS uid FROM users WHERE avatar = ?').get(url)?.uid
          ?? q('SELECT created_by AS uid FROM chats WHERE avatar = ?').get(url)?.uid;
        if (!uid) continue;
        let st; try { st = fs.statSync(fileOf(url)); } catch { continue; }
        ins.run(url, uid, st.size, m && JSON.parse(m.attachment).event ? 'archive' : 'upload', Math.round(st.mtimeMs));
        n++;
      }
      db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw e; }
    if (n) console.log(`儲存空間：補登了 ${n} 個以前上傳的檔案`);
  }
  backfill();

  const usedBy = (uid) => q("SELECT COALESCE(SUM(size), 0) AS n FROM uploads WHERE user_id = ? AND gone_at IS NULL AND kind = 'upload'").get(uid).n;

  /** 這個人的每個檔案：屬於哪一類、能不能自動清 */
  function filesOf(uid) {
    const keep = new Set();
    for (const r of q('SELECT avatar FROM users WHERE avatar IS NOT NULL UNION SELECT avatar FROM chats WHERE avatar IS NOT NULL').all()) keep.add(r.avatar);
    for (const u of evidenceUrls()) keep.add(u);
    return q(`SELECT u.*, EXISTS (SELECT 1 FROM album_items a WHERE a.url = u.url) AS album,
                EXISTS (SELECT 1 FROM stickers s WHERE s.url = u.url)
                  OR EXISTS (SELECT 1 FROM messages m WHERE m.attachment IS NOT NULL AND json_extract(m.attachment, '$.url') = u.url AND m.type = 'sticker' AND m.deleted = 0) AS sticker,
                (SELECT m.type FROM messages m WHERE m.attachment IS NOT NULL AND json_extract(m.attachment, '$.url') = u.url AND m.deleted = 0 ORDER BY m.id LIMIT 1) AS type
              FROM uploads u WHERE u.user_id = ? AND u.gone_at IS NULL ORDER BY u.created_at, u.rowid`).all(uid).map((r) => {
      const kind = r.kind === 'archive' ? 'archive' : r.album ? 'album' : r.sticker ? 'sticker' : r.type || (keep.has(r.url) ? 'sticker' : 'unused');
      const fresh = kind === 'unused' && now() - r.created_at < FRESH;
      return { url: r.url, size: r.size, at: r.created_at, kind, fixed: fresh || keep.has(r.url) || ['archive', 'album', 'sticker'].includes(kind) };
    });
  }
  // 待處理檢舉的快照裡的照片、檔案，處理完之前不能刪
  function evidenceUrls() {
    const out = [];
    for (const r of q("SELECT snapshot FROM reports WHERE status = 'open' AND snapshot IS NOT NULL").all()) out.push(...(r.snapshot.match(/\/uploads\/[a-f0-9]{32}(?:\.[a-z0-9]{1,8})?/g) || []));
    return out;
  }

  const gb = (n) => n >= 1024 ** 3 ? `${+(n / 1024 ** 3).toFixed(1)}GB` : `${Math.round(n / 1048576)}MB`;
  const FULL = `空間不夠：你的 ${gb(QUOTA)} 幾乎都是相簿和貼圖，這些不會自動清掉。請先刪掉一些再上傳`;
  /** 上傳前：就算把能清的都清了還是放不下，就先擋掉，不要讓人白傳 */
  function check(uid, size) {
    const st = fs.statfsSync(UPLOAD_DIR);
    if (st.bavail * st.bsize < size + MIN_FREE) fail(507, '伺服器空間不足');
    const limit = limitOf(uid);
    if (size > limit) fail(413, `檔案超過每人 ${gb(QUOTA)} 的空間上限`);
    if (usedBy(uid) + size <= limit) return;
    if (filesOf(uid).reduce((n, f) => n + (f.fixed && f.kind !== 'archive' ? f.size : 0), 0) + size > limit) fail(507, FULL);
  }
  /** 上傳完成：登記，超過上限就清掉最早的。還是放不下（同時傳很多個）就不收這一個 */
  function add(uid, url, size) {
    q('INSERT INTO uploads (url, user_id, size, created_at) VALUES (?, ?, ?, ?)').run(url, uid, size, now());
    let over = usedBy(uid) - limitOf(uid);
    if (over > 0) {
      const rank = (f) => f.kind === 'unused' ? 0 : f.kind === 'file' ? 1 : 2;
      const pool = filesOf(uid).filter((f) => !f.fixed).sort((a, b) => rank(a) - rank(b) || a.at - b.at);
      if (pool.reduce((n, f) => n + f.size, 0) < over) {
        q('DELETE FROM uploads WHERE url = ?').run(url);
        fs.rm(fileOf(url), { force: true }, () => {});
        fail(507, FULL);
      }
      const out = [];
      for (const f of pool) { if (over <= 0) break; out.push(f); over -= f.size; }
      expire(uid, out);
    }
    warn(uid);
  }
  function expire(uid, files) {
    const touched = [];
    db.exec('BEGIN');
    try {
      for (const f of files) {
        for (const m of q(`SELECT id, chat_id FROM messages WHERE ${BY_URL}`).all(f.url)) touched.push(m);
        q(`UPDATE messages SET attachment = json_set(attachment, '$.expired', 1) WHERE ${BY_URL}`).run(f.url);
        q('UPDATE uploads SET gone_at = ? WHERE url = ?').run(now(), f.url);
      }
      db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw e; }
    for (const f of files) fs.rm(fileOf(f.url), { force: true }, () => {});
    for (const m of touched) broadcastChat(m.chat_id, { type: 'message_update', message: getMsg(m.id) });
    const seen = files.filter((f) => f.kind !== 'unused').length;
    if (!seen) return;
    console.log(`儲存空間：使用者 ${uid} 已滿，清掉最早的 ${seen} 個檔案（${gb(files.reduce((n, f) => n + f.size, 0))}）`);
    sendToUser(uid, { type: 'storage', removed: seen });
    if (now() - (toldRemoved.get(uid) || 0) > DAY) {
      toldRemoved.set(uid, now());
      tell(uid, `空間滿了，已開始清掉最早的檔案。相簿和貼圖不受影響`, 'Your storage is full, so your oldest files are being removed. Albums and stickers are kept.');
    }
  }
  const toldRemoved = new Map(); // 清檔案的推播一天最多一次
  function tell(uid, zh, en) {
    try { pushToUser(uid, { title: SERVER_NAME, body: isEn(uid) ? en : zh, icon: '/icon-192.png', tag: 'storage', badge: unreadTotal(uid) }); } catch (e) { console.error(e); }
  }
  /** 用到 80%、95% 各提醒一次；清出空間後再滿會重新提醒 */
  function warn(uid) {
    const used = usedBy(uid), limit = limitOf(uid), level = used >= limit * 0.95 ? 2 : used >= limit * 0.8 ? 1 : 0;
    const before = q('SELECT storage_warn AS n FROM users WHERE id = ?').get(uid)?.n || 0;
    if (level === before) return;
    q('UPDATE users SET storage_warn = ? WHERE id = ?').run(level, uid);
    if (level < before) return;
    const p = Math.min(100, Math.floor(used / limit * 100));
    sendToUser(uid, { type: 'storage', percent: p });
    tell(uid, `你的空間已用了 ${p}%。滿了會從最早的檔案開始清掉，需要的請先到設定打包下載`, `You’ve used ${p}% of your storage. When it’s full, your oldest files are removed. Download what you need in Settings first.`);
  }
  /** 檔案真的從硬碟刪掉了（收回、刪相簿、刪帳號…） */
  const removed = (url) => { q('DELETE FROM uploads WHERE url = ?').run(url); };
  const isGone = (url) => !!q('SELECT 1 FROM uploads WHERE url = ? AND gone_at IS NOT NULL').get(url);
  const addArchive = (uid, url, size) => { q("INSERT OR REPLACE INTO uploads (url, user_id, size, kind, created_at) VALUES (?, ?, ?, 'archive', ?)").run(url, uid, size, now()); };

  route('GET', '/api/storage', ({ user }) => {
    const groups = {};
    for (const f of filesOf(user.id)) {
      const g = groups[f.kind] ||= { count: 0, bytes: 0 };
      g.count++; g.bytes += f.size;
    }
    const limit = limitOf(user.id);
    return { used: usedBy(user.id), limit: limit === Infinity ? null : limit, groups }; // null 代表不限容量
  });

  // ───────────── 一鍵打包 ─────────────
  // 邊讀邊送，不在 NAS 上另外存一份；大小先算好，下載時看得到進度，中途斷掉也會被發現
  const tickets = new Map(); // id → { uid, name, files, size, until }
  setInterval(() => { for (const [k, v] of tickets) if (v.until < now() && !v.active) tickets.delete(k); }, 60e3).unref();
  const FOLDER = { image: ['照片', 'Photos'], video: ['影片', 'Videos'], file: ['檔案', 'Files'], audio: ['語音', 'Voice'], album: ['相簿', 'Albums'], archive: ['活動封存', 'Event archives'] };
  function safeName(s, max = 80) {
    const n = [...String(s || '').normalize('NFC').replace(/[\\/:*?"<>|\u0000-\u001f\u007f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '_').replace(/\.{2,}/g, '.').trim()].slice(0, max).join('').toWellFormed().replace(/^[. ]+|[. ]+$/g, '');
    return /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(n) ? '_' + n : n || 'file';
  }
  function clock(tz) {
    let f;
    const opt = { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' };
    try { f = new Intl.DateTimeFormat('en-CA', { ...opt, timeZone: String(tz || 'Asia/Taipei') }); } catch { f = new Intl.DateTimeFormat('en-CA', { ...opt, timeZone: 'Asia/Taipei' }); }
    return (ms) => {
      const p = Object.fromEntries(f.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
      return { day: `${p.year}-${p.month}-${p.day}`, dos: { time: (p.hour << 11) | (p.minute << 5) | (p.second >> 1), date: ((Math.max(1980, p.year) - 1980) << 9) | (p.month << 5) | Number(p.day) } };
    };
  }
  const ALBUM_SQL = 'SELECT i.*, a.name AS album FROM album_items i JOIN albums a ON a.id = i.album_id';
  /** 列出要打包的東西：一本相簿、一個聊天室，或我自己上傳的全部 */
  function collect(user, body) {
    const out = [], albumRow = (r, folder = true) => ({ kind: 'album', url: r.url, att: JSON.parse(r.attachment), at: r.created_at, folder: folder ? r.album : null });
    const msgRow = (m) => { const att = JSON.parse(m.attachment); return { kind: m.type, url: att.url, att, at: m.created_at }; };
    if (body.albumId) {
      const a = q('SELECT * FROM albums WHERE id = ?').get(Number(body.albumId));
      if (!a || !isMember(user.id, a.chat_id)) fail(404, '找不到相簿');
      out.push(...q(`${ALBUM_SQL} WHERE i.album_id = ? ORDER BY i.id`).all(a.id).map((r) => albumRow(r, false)));
      return { title: a.name, items: out };
    }
    if (body.chatId) {
      const id = requireMember(user.id, body.chatId);
      const c = q('SELECT * FROM chats WHERE id = ?').get(id);
      const peer = c.type === 'direct' ? q('SELECT display_name AS n FROM users WHERE id = ?').get(memberIds(id).find((x) => x !== user.id) ?? 0)?.n : null;
      out.push(...q(`${ALBUM_SQL} WHERE a.chat_id = ? ORDER BY i.id`).all(id).map((r) => albumRow(r)));
      out.push(...q("SELECT * FROM messages WHERE chat_id = ? AND deleted = 0 AND attachment IS NOT NULL AND type IN ('image', 'video', 'file', 'audio') ORDER BY id").all(id).map(msgRow));
      return { title: c.name || peer || SERVER_NAME, items: out };
    }
    for (const f of filesOf(user.id)) {
      if (!KINDS.includes(f.kind)) continue;
      const r = f.kind === 'album' ? q(`${ALBUM_SQL} WHERE i.url = ? ORDER BY i.id LIMIT 1`).get(f.url) : null;
      if (r) { out.push(albumRow(r)); continue; }
      const m = q(`SELECT * FROM messages WHERE ${BY_URL} AND deleted = 0 ORDER BY id LIMIT 1`).get(f.url);
      if (m) out.push({ ...msgRow(m), kind: f.kind });
    }
    return { title: SERVER_NAME, items: out };
  }
  // dry：只回報每一類有幾個、多大（給選擇畫面用）；否則建立下載連結
  route('POST', '/api/pack', async ({ user, body }) => {
    const { title, items } = collect(user, body);
    const en = isEn(user.id), at = clock(body.tz), want = new Set(Array.isArray(body.kinds) ? body.kinds : KINDS);
    const kinds = {}, used = new Set(), urls = new Set(), files = [];
    for (const [i, it] of items.entries()) {
      if (i % 200 === 199) await new Promise((r) => setImmediate(r)); // 檔案很多時不要卡住其他人
      if (!UPLOAD_RE.test(it.url || '') || it.att.expired || urls.has(it.url)) continue;
      if (!body.dry && !want.has(it.kind)) continue;
      let size; try { size = fs.statSync(fileOf(it.url)).size; } catch { continue; }
      urls.add(it.url);
      const k = kinds[it.kind] ||= { count: 0, bytes: 0 };
      k.count++; k.bytes += size;
      if (body.dry) continue;
      const t = at(it.at), ext = path.extname(it.url), raw = safeName(it.att.name);
      const stem = raw.toLowerCase().endsWith(ext) && ext ? raw.slice(0, -ext.length) : raw;
      const dir = body.albumId ? '' : FOLDER[it.kind][en ? 1 : 0] + '/' + (it.folder ? safeName(it.folder, 40) + '/' : '');
      let name = `${dir}${t.day} ${stem}${ext}`;
      for (let n = 2; used.has(name.toLowerCase()); n++) name = `${dir}${t.day} ${stem} (${n})${ext}`;
      used.add(name.toLowerCase());
      files.push({ name, src: fileOf(it.url), url: it.url, size, dos: t.dos });
    }
    if (body.dry) return { kinds };
    if (!files.length) fail(404, '沒有可以打包的檔案');
    const mine = [...tickets].filter(([, v]) => v.uid === user.id && !v.active);
    for (const [k] of mine.slice(0, Math.max(0, mine.length - 4))) tickets.delete(k);
    const id = crypto.randomBytes(16).toString('hex'), size = zipSize(files);
    const name = `${safeName(title, 40)} ${at(now()).day}.zip`;
    tickets.set(id, { uid: user.id, name, files, size, until: now() + TICKET_TTL, active: 0 });
    return { url: `/uploads/pack-${id}.zip`, name, size, count: files.length };
  });

  async function crc(f) {
    const r = q('SELECT crc FROM uploads WHERE url = ?').get(f.url);
    if (r && r.crc !== null) return r.crc;
    const v = await crcOfFile(f.src);
    if (r) q('UPDATE uploads SET crc = ? WHERE url = ?').run(v, f.url);
    return v;
  }
  let streams = 0;
  /** 打包下載的連結（瀏覽器和手機的下載器帶不了登入資訊，所以用猜不到的短期網址） */
  async function servePack(req, res, pathname) {
    const t = tickets.get(/^\/uploads\/pack-([a-f0-9]{32})\.zip$/.exec(pathname)?.[1]);
    if (!t || (t.until < now() && !t.active)) fail(404, '下載連結已過期，請重新打包');
    if (streams >= 6 || t.active >= 2) fail(429, '現在下載的人太多，請稍後再試');
    res.writeHead(200, {
      'Content-Type': 'application/zip', 'Content-Length': t.size, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
      'Content-Disposition': `attachment; filename="lian.zip"; filename*=UTF-8''${encodeURIComponent(t.name).replace(/['()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase())}`,
    });
    if (req.method === 'HEAD') return res.end();
    streams++; t.active++;
    try { await streamZip(res, t.files, crc); }
    catch (e) { if (!res.destroyed) console.error('打包下載中斷', e.message); res.destroy(); } // 長度不符，下載器會顯示失敗，不會留下壞掉的檔案
    finally { streams--; t.active--; t.until = Math.max(t.until, now() + 5 * 60e3); }
  }

  return { check, add, removed, isGone, addArchive, evidenceUrls, servePack, usedBy, QUOTA };
};
