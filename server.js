'use strict';
/**
 * Lian — 自架即時通訊伺服器
 * 依賴：Node.js >= 22.5（內建 node:sqlite）+ ws
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { WebSocketServer, WebSocket } = require('ws');
const { DatabaseSync } = require('node:sqlite');
const webpush = require('web-push');
const apns = require('./apns');
const fcm = require('./fcm');

// ───────────────────────── 設定 ─────────────────────────
const PORT = Number(process.env.PORT) || 3000;
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(__dirname, 'data'));
const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
const PUBLIC_DIR = path.join(__dirname, 'public');
const MAX_UPLOAD = (Number(process.env.MAX_UPLOAD_MB) || 50) * 1024 * 1024;
const ALLOW_REGISTER = process.env.ALLOW_REGISTER !== 'false';
const INVITE_CODE = process.env.INVITE_CODE || '';
const SERVER_NAME = process.env.SERVER_NAME || 'Lian';
const OPERATOR_NAME = process.env.OPERATOR_NAME || SERVER_NAME;
const CONTACT_EMAIL = process.env.CONTACT_EMAIL || '';
// Web Push：建議設定成你自己的 Email 或網站網址（Apple 推播服務會檢查）
const VAPID_SUBJECT = process.env.VAPID_SUBJECT || 'mailto:admin@example.com';
// 允許的推播服務主機（防止有人把伺服器當跳板去打任意網址）
const PUSH_HOSTS = ['fcm.googleapis.com', 'android.googleapis.com', 'updates.push.services.mozilla.com', 'push.services.mozilla.com',
  'web.push.apple.com', 'api.push.apple.com', 'notify.windows.com'];
const PUSH_EXTRA_HOSTS = (process.env.PUSH_EXTRA_HOSTS || '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);

fs.mkdirSync(UPLOAD_DIR, { recursive: true });

// ───────────────────────── 資料庫 ─────────────────────────
const db = new DatabaseSync(path.join(DATA_DIR, 'linkup.db'));
db.exec(`
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT UNIQUE NOT NULL COLLATE NOCASE,
  display_name TEXT NOT NULL,
  pw_hash TEXT NOT NULL,
  salt TEXT NOT NULL,
  avatar TEXT,
  status_msg TEXT NOT NULL DEFAULT '',
  last_seen INTEGER,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS friends (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  friend_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, friend_id)
);
CREATE TABLE IF NOT EXISTS chats (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  type TEXT NOT NULL,            -- note | direct | group
  name TEXT,
  avatar TEXT,
  pinned_message_id INTEGER,
  created_by INTEGER,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS chat_members (
  chat_id INTEGER NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  last_read_id INTEGER NOT NULL DEFAULT 0,
  pinned INTEGER NOT NULL DEFAULT 0,
  muted INTEGER NOT NULL DEFAULT 0,
  joined_at INTEGER NOT NULL,
  PRIMARY KEY (chat_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_members_user ON chat_members(user_id);
CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  chat_id INTEGER NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
  sender_id INTEGER,
  type TEXT NOT NULL,            -- text | sticker | image | video | audio | file | system
  text TEXT NOT NULL DEFAULT '',
  attachment TEXT,
  reply_to INTEGER,
  edited_at INTEGER,
  deleted INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_messages_chat ON messages(chat_id, id);
CREATE TABLE IF NOT EXISTS apns_tokens (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  preview INTEGER NOT NULL DEFAULT 1,
  env TEXT,                      -- production | sandbox（第一次送出成功後記下）
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_apns_user ON apns_tokens(user_id);
CREATE TABLE IF NOT EXISTS fcm_tokens (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  preview INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_fcm_user ON fcm_tokens(user_id);
CREATE TABLE IF NOT EXISTS push_subs (
  endpoint TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  preview INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_push_user ON push_subs(user_id);
CREATE TABLE IF NOT EXISTS circles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'social',   -- relation 人際關係 | social 交友圈 | project 專案
  color TEXT NOT NULL,
  emoji TEXT NOT NULL DEFAULT '',
  chat_id INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_circles_owner ON circles(owner_id);
CREATE TABLE IF NOT EXISTS circle_members (
  circle_id INTEGER NOT NULL REFERENCES circles(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (circle_id, user_id)
);
CREATE TABLE IF NOT EXISTS contacts (
  owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  contact_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  nickname TEXT NOT NULL DEFAULT '',
  company TEXT NOT NULL DEFAULT '',
  met_at TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  tags TEXT NOT NULL DEFAULT '',
  starred INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER,
  PRIMARY KEY (owner_id, contact_id)
);
CREATE TABLE IF NOT EXISTS reactions (
  message_id INTEGER NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL,
  emoji TEXT NOT NULL,
  PRIMARY KEY (message_id, user_id)
);
CREATE TABLE IF NOT EXISTS blocks (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  blocked_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, blocked_id)
);
CREATE TABLE IF NOT EXISTS reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  reporter_id INTEGER,
  target_user_id INTEGER,
  message_id INTEGER,
  chat_id INTEGER,
  reason TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '',
  snapshot TEXT,
  status TEXT NOT NULL DEFAULT 'open',   -- open | resolved | dismissed
  created_at INTEGER NOT NULL,
  resolved_by INTEGER,
  resolved_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_reports_status ON reports(status, id);
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS stickers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  url TEXT NOT NULL,
  w INTEGER NOT NULL DEFAULT 0,
  h INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_stickers_user ON stickers(user_id, id);
`);
// ── 舊資料庫升級：使用者角色與停權
{
  const cols = new Set(db.prepare('PRAGMA table_info(users)').all().map((c) => c.name));
  if (!cols.has('role')) db.exec("ALTER TABLE users ADD COLUMN role TEXT NOT NULL DEFAULT 'user'");
  if (!cols.has('banned')) db.exec('ALTER TABLE users ADD COLUMN banned INTEGER NOT NULL DEFAULT 0');
  if (!cols.has('terms_at')) db.exec('ALTER TABLE users ADD COLUMN terms_at INTEGER');
  if (!cols.has('lang')) db.exec("ALTER TABLE users ADD COLUMN lang TEXT NOT NULL DEFAULT 'zh'");
  // 圈子顏色隨介面改版更新
  const OLD = ['#f97316', '#ef4444', '#ec4899', '#a855f7', '#6366f1', '#0ea5e9', '#14b8a6', '#22c55e', '#eab308', '#64748b'];
  const NEW = ['#c4661f', '#c23a2b', '#9e2a4a', '#6a4c8c', '#2b4c7e', '#2e6e80', '#2f6b4f', '#6b7a2e', '#b08a2e', '#5a5650'];
  const st = db.prepare('UPDATE circles SET color = ? WHERE color = ?');
  OLD.forEach((c, i) => st.run(NEW[i], c));
  // 「紙本」時期的傳統色 → 現在的明亮色
  const PAPER = ['#c23a2b', '#c4661f', '#b08a2e', '#6b7a2e', '#2f6b4f', '#2e6e80', '#2b4c7e', '#6a4c8c', '#9e2a4a', '#5a5650'];
  const BRIGHT = ['#ef5a5a', '#f2994a', '#e6b422', '#27ae60', '#27ae60', '#1fb5a6', '#5b7cf0', '#9b6be0', '#e0609a', '#6b7a8f'];
  PAPER.forEach((c, i) => st.run(BRIGHT[i], c));
  // 沒有管理員時，最早註冊的帳號成為管理員
  if (!db.prepare("SELECT 1 FROM users WHERE role = 'admin'").get()) {
    db.exec("UPDATE users SET role = 'admin' WHERE id = (SELECT MIN(id) FROM users)");
  }
}

// ── 可在管理後台調整的設定（覆蓋環境變數）
const getSetting = (key) => db.prepare('SELECT value FROM settings WHERE key = ?').get(key)?.value;
function setSetting(key, value) {
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value').run(key, String(value));
}
const cfg = {
  allowRegister: () => { const v = getSetting('allowRegister'); return v === undefined ? ALLOW_REGISTER : v === '1'; },
  inviteCode: () => getSetting('inviteCode') ?? INVITE_CODE,
  operatorName: () => getSetting('operatorName') ?? OPERATOR_NAME,
  contactEmail: () => getSetting('contactEmail') ?? CONTACT_EMAIL,
  // 只填了主機和埠號（例如 http://192.168.1.20:1234）時自動補上 /v1，LM Studio、Ollama 的 OpenAI 相容 API 都在那裡
  aiBaseUrl: () => {
    const u = (getSetting('aiBaseUrl') ?? process.env.AI_BASE_URL ?? '').trim().replace(/\/+$/, '');
    return u && /^https?:\/\/[^/]+$/i.test(u) ? u + '/v1' : u;
  },
  aiModel: () => (getSetting('aiModel') ?? process.env.AI_MODEL ?? '').trim(),
  aiImageModel: () => (getSetting('aiImageModel') ?? process.env.AI_IMAGE_MODEL ?? '').trim(),
  blockedWords: () => (getSetting('blockedWords') || '').split(/[\n,，]/).map((w) => w.trim()).filter(Boolean),
};

// ── VAPID 金鑰：優先用環境變數，否則第一次啟動時自動產生並存在資料目錄
let vapid;
if (process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY) {
  vapid = { publicKey: process.env.VAPID_PUBLIC_KEY, privateKey: process.env.VAPID_PRIVATE_KEY };
} else {
  const f = path.join(DATA_DIR, 'vapid.json');
  try { vapid = JSON.parse(fs.readFileSync(f, 'utf8')); }
  catch { vapid = webpush.generateVAPIDKeys(); fs.writeFileSync(f, JSON.stringify(vapid), { mode: 0o600 }); }
}
webpush.setVapidDetails(VAPID_SUBJECT, vapid.publicKey, vapid.privateKey);

const stmtCache = new Map();
const q = (sql) => {
  let s = stmtCache.get(sql);
  if (!s) { s = db.prepare(sql); stmtCache.set(sql, s); }
  return s;
};
const now = () => Date.now();

// ───────────────────────── 工具 ─────────────────────────
class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const fail = (status, msg) => { throw new HttpError(status, msg); };

function hashPw(password, salt = crypto.randomBytes(16).toString('hex')) {
  return { salt, hash: crypto.scryptSync(password, salt, 64).toString('hex') };
}
function verifyPw(password, salt, hash) {
  const a = Buffer.from(hashPw(password, salt).hash, 'hex');
  const b = Buffer.from(hash, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

const online = new Map(); // userId -> Set<WebSocket>

function publicUser(u) {
  if (!u) return null;
  return {
    id: u.id, username: u.username, displayName: u.display_name,
    avatar: u.avatar || null, statusMsg: u.status_msg || '',
    online: online.has(u.id), lastSeen: u.last_seen || null,
  };
}
const getUser = (id) => q('SELECT * FROM users WHERE id = ?').get(Number(id));
// 只回給本人：多帶角色
const selfUser = (u) => u && { ...publicUser(u), role: u.role || 'user', lang: u.lang || 'zh' };
const isAdmin = (u) => u?.role === 'admin';
function requireAdmin(u) { if (!isAdmin(u)) fail(403, '需要管理員權限'); }

// ── 封鎖
const hasBlocked = (a, b) => !!q('SELECT 1 FROM blocks WHERE user_id = ? AND blocked_id = ?').get(a, b);
const blockedEither = (a, b) => hasBlocked(a, b) || hasBlocked(b, a);

// ── 不當字詞過濾：以全形星號遮蔽
function escapeRe(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
function filterText(text) {
  const words = cfg.blockedWords();
  if (!words.length || !text) return text;
  const re = new RegExp(words.map(escapeRe).join('|'), 'gi');
  return text.replace(re, (m) => '＊'.repeat([...m].length));
}

const UPLOAD_RE = /^\/uploads\/[a-f0-9]{32}(\.[a-z0-9]{1,8})?$/;
function cleanAttachment(a) {
  if (!a || typeof a !== 'object' || typeof a.url !== 'string' || !UPLOAD_RE.test(a.url)) return null;
  const out = {
    url: a.url,
    name: String(a.name || 'file').slice(0, 200),
    size: Math.max(0, Number(a.size) || 0),
    mime: String(a.mime || '').slice(0, 100),
  };
  if (a.w && a.h) { out.w = Math.min(10000, Number(a.w) || 0); out.h = Math.min(10000, Number(a.h) || 0); }
  if (a.duration) out.duration = Math.min(36000, Number(a.duration) || 0);
  return out;
}

// 位置訊息：text 存 {"lat","lng","acc","label"}，只留合法的數字與名稱
function cleanLocation(raw) {
  let d;
  try { d = JSON.parse(raw); } catch { return null; }
  const lat = Number(d?.lat), lng = Number(d?.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  const out = { lat: Math.round(lat * 1e6) / 1e6, lng: Math.round(lng * 1e6) / 1e6 };
  const acc = Number(d.acc);
  if (Number.isFinite(acc) && acc > 0) out.acc = Math.min(100000, Math.round(acc));
  const label = filterText(String(d.label || '').replace(/[\r\n]+/g, ' ').trim().slice(0, 80));
  if (label) out.label = label;
  return JSON.stringify(out);
}
function locationLabel(text) { try { return JSON.parse(text).label || ''; } catch { return ''; } }

function formatMsg(m) {
  if (!m) return null;
  const reactions = q('SELECT user_id, emoji FROM reactions WHERE message_id = ?').all(m.id);
  let replyTo = null;
  if (m.reply_to) {
    const r = q('SELECT id, sender_id, type, text, attachment, deleted FROM messages WHERE id = ?').get(m.reply_to);
    if (r) {
      const att = r.attachment ? JSON.parse(r.attachment) : null;
      replyTo = {
        id: r.id, senderId: r.sender_id, type: r.type, deleted: !!r.deleted,
        text: r.deleted ? '' : r.text, name: r.deleted ? '' : att?.name || '',
      };
    }
  }
  return {
    id: m.id, chatId: m.chat_id, senderId: m.sender_id, type: m.type,
    text: m.deleted ? '' : m.text,
    attachment: m.deleted || !m.attachment ? null : JSON.parse(m.attachment),
    replyTo, editedAt: m.edited_at || null, deleted: !!m.deleted, removed: m.deleted === 2, createdAt: m.created_at,
    reactions: reactions.map((r) => ({ userId: r.user_id, emoji: r.emoji })),
  };
}
const getMsg = (id) => formatMsg(q('SELECT * FROM messages WHERE id = ?').get(Number(id)));

function isMember(userId, chatId) {
  return !!q('SELECT 1 FROM chat_members WHERE chat_id = ? AND user_id = ?').get(Number(chatId), userId);
}
function requireMember(userId, chatId) {
  if (!isMember(userId, chatId)) fail(404, '找不到聊天室');
  return Number(chatId);
}
const memberIds = (chatId) => q('SELECT user_id FROM chat_members WHERE chat_id = ?').all(chatId).map((r) => r.user_id);

function chatSummary(chatId, userId) {
  const c = q('SELECT * FROM chats WHERE id = ?').get(chatId);
  const me = q('SELECT * FROM chat_members WHERE chat_id = ? AND user_id = ?').get(chatId, userId);
  if (!c || !me) return null;
  const members = q(`SELECT u.*, m.last_read_id FROM chat_members m JOIN users u ON u.id = m.user_id
                     WHERE m.chat_id = ? ORDER BY m.joined_at`).all(chatId);
  const last = q('SELECT * FROM messages WHERE chat_id = ? ORDER BY id DESC LIMIT 1').get(chatId);
  const unread = q(`SELECT COUNT(*) AS n FROM messages WHERE chat_id = ? AND id > ?
                    AND sender_id IS NOT NULL AND sender_id != ? AND deleted = 0`).get(chatId, me.last_read_id, userId).n;
  return {
    id: c.id, type: c.type, name: c.name, avatar: c.avatar, createdBy: c.created_by, createdAt: c.created_at,
    members: members.map((m) => ({ ...publicUser(m), lastReadId: m.last_read_id })),
    pinned: !!me.pinned, muted: !!me.muted, unread,
    peerGone: c.type === 'direct' && members.length < 2,
    lastMessage: last ? formatMsg(last) : null,
    pinnedMessage: c.pinned_message_id ? getMsg(c.pinned_message_id) : null,
  };
}

// ───────────────────────── 即時推播 ─────────────────────────
function sendToUser(uid, obj) {
  const set = online.get(uid);
  if (!set) return;
  const data = JSON.stringify(obj);
  for (const ws of set) if (ws.readyState === WebSocket.OPEN) ws.send(data);
}
function broadcastChat(chatId, obj, exceptUid) {
  for (const uid of memberIds(chatId)) if (uid !== exceptUid) sendToUser(uid, obj);
}
function pushChatToMembers(chatId) {
  for (const uid of memberIds(chatId)) sendToUser(uid, { type: 'chat', chat: chatSummary(chatId, uid) });
}
function relatedUsers(uid) {
  return q(`SELECT DISTINCT m2.user_id AS id FROM chat_members m1
            JOIN chat_members m2 ON m1.chat_id = m2.chat_id
            WHERE m1.user_id = ? AND m2.user_id != ?
            UNION SELECT user_id FROM friends WHERE friend_id = ?`).all(uid, uid, uid).map((r) => r.id);
}
function broadcastUser(uid) {
  const u = publicUser(getUser(uid));
  for (const id of [uid, ...relatedUsers(uid)]) sendToUser(id, { type: 'user', user: u });
}

function postMessage(chatId, senderId, type, text, attachment = null, replyTo = null, opts = {}) {
  const t = now();
  const id = Number(q(`INSERT INTO messages (chat_id, sender_id, type, text, attachment, reply_to, created_at)
                       VALUES (?, ?, ?, ?, ?, ?, ?)`)
    .run(chatId, senderId, type, text, attachment ? JSON.stringify(attachment) : null, replyTo, t).lastInsertRowid);
  const msg = getMsg(id);
  broadcastChat(chatId, { type: 'message', message: msg });
  if (senderId && opts.push !== false) setImmediate(() => pushMessage(chatId, msg));
  if (senderId) {
    q('UPDATE chat_members SET last_read_id = ? WHERE chat_id = ? AND user_id = ?').run(id, chatId, senderId);
    broadcastChat(chatId, { type: 'read', chatId, userId: senderId, lastReadId: id });
  }
  return msg;
}

// ───────────────────────── HTTP 路由 ─────────────────────────
const routes = [];
function route(method, pattern, handler, opts = {}) {
  const re = new RegExp('^' + pattern.replace(/:(\w+)/g, '(?<$1>[^/]+)') + '$');
  routes.push({ method, re, handler, auth: opts.auth !== false, raw: !!opts.raw });
}

function sendJson(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}
function readJson(req) {
  return new Promise((resolve, reject) => {
    const chunks = []; let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > 1e6) { reject(new HttpError(413, '內容過大')); req.destroy(); } else chunks.push(c);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')) || {}); }
      catch { reject(new HttpError(400, 'JSON 格式錯誤')); }
    });
    req.on('error', reject);
  });
}
function authUser(req) {
  const m = /^Bearer (\w+)$/.exec(req.headers.authorization || '');
  if (!m) return null;
  const s = q('SELECT user_id FROM sessions WHERE token = ?').get(m[1]);
  const u = s ? getUser(s.user_id) : null;
  return u && !u.banned ? u : null;
}
function issueSession(uid) {
  const token = crypto.randomBytes(32).toString('hex');
  q('INSERT INTO sessions (token, user_id, created_at) VALUES (?, ?, ?)').run(token, uid, now());
  return { token, user: selfUser(getUser(uid)) };
}

// ── 帳號
// 前端檔案的版本：檔名、大小、修改時間算出的雜湊（public 用 volume 掛載、沒重啟也會更新）
let appVersion = { at: 0, v: '' };
function getAppVersion() {
  if (Date.now() - appVersion.at < 30e3) return appVersion.v;
  const hash = crypto.createHash('sha1');
  for (const f of fs.readdirSync(PUBLIC_DIR).sort()) {
    try { const st = fs.statSync(path.join(PUBLIC_DIR, f)); if (st.isFile()) hash.update(`${f}:${st.size}:${st.mtimeMs};`); } catch { /* ignore */ }
  }
  appVersion = { at: Date.now(), v: hash.digest('hex').slice(0, 12) };
  return appVersion.v;
}
route('GET', '/api/config', () => ({
  name: SERVER_NAME, allowRegister: cfg.allowRegister(), requireInvite: !!cfg.inviteCode(), maxUploadMB: MAX_UPLOAD / 1048576,
  operatorName: cfg.operatorName(), contactEmail: cfg.contactEmail(), apns: apns.enabled, fcm: fcm.enabled,
  aiStickers: !!(cfg.aiBaseUrl() && (cfg.aiModel() || cfg.aiImageModel())),
  version: getAppVersion(),
}), { auth: false });

route('POST', '/api/register', ({ body }) => {
  if (!cfg.allowRegister()) fail(403, '此伺服器已關閉註冊');
  const invite = cfg.inviteCode();
  if (invite && String(body.inviteCode || '').trim() !== invite) fail(403, '邀請碼錯誤');
  if (body.acceptTerms !== true) fail(400, '請先閱讀並同意服務條款與隱私權政策');
  const username = String(body.username || '').trim();
  if (!/^[a-zA-Z0-9_.]{3,20}$/.test(username)) fail(400, 'ID 需為 3–20 個英數字、底線或點');
  const password = String(body.password || '');
  if (password.length < 6) fail(400, '密碼至少需要 6 個字元');
  const displayName = String(body.displayName || '').trim().slice(0, 30) || username;
  if (q('SELECT 1 FROM users WHERE username = ?').get(username)) fail(409, '此 ID 已被使用');
  const { salt, hash } = hashPw(password);
  const t = now();
  const role = q('SELECT 1 FROM users LIMIT 1').get() ? 'user' : 'admin'; // 第一位註冊者是管理員
  const uid = Number(q(`INSERT INTO users (username, display_name, pw_hash, salt, created_at, last_seen, role, terms_at)
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(username, displayName, hash, salt, t, t, role, t).lastInsertRowid);
  const noteId = Number(q(`INSERT INTO chats (type, name, created_by, created_at) VALUES ('note', '我的筆記', ?, ?)`).run(uid, t).lastInsertRowid);
  q('INSERT INTO chat_members (chat_id, user_id, joined_at) VALUES (?, ?, ?)').run(noteId, uid, t);
  for (const [name, kind, color, emoji] of DEFAULT_CIRCLES) {
    q('INSERT INTO circles (owner_id, name, kind, color, emoji, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(uid, name, kind, color, emoji, t);
  }
  return issueSession(uid);
}, { auth: false });

route('POST', '/api/login', ({ body }) => {
  const u = q('SELECT * FROM users WHERE username = ?').get(String(body.username || '').trim());
  if (!u || !verifyPw(String(body.password || ''), u.salt, u.pw_hash)) fail(401, '帳號或密碼錯誤');
  if (u.banned) fail(403, '此帳號已被停權，如有疑問請聯絡管理員');
  return issueSession(u.id);
}, { auth: false });

route('POST', '/api/logout', ({ req }) => {
  const m = /^Bearer (\w+)$/.exec(req.headers.authorization || '');
  if (m) q('DELETE FROM sessions WHERE token = ?').run(m[1]);
  return { ok: true };
});

route('GET', '/api/me', ({ user }) => ({ user: selfUser(user) }));

route('PATCH', '/api/me', ({ user, body }) => {
  if (body.displayName !== undefined) {
    const v = String(body.displayName).trim().slice(0, 30);
    if (!v) fail(400, '名稱不可空白');
    q('UPDATE users SET display_name = ? WHERE id = ?').run(v, user.id);
  }
  if (body.lang !== undefined && ['zh', 'en'].includes(body.lang)) q('UPDATE users SET lang = ? WHERE id = ?').run(body.lang, user.id);
  if (body.statusMsg !== undefined) q('UPDATE users SET status_msg = ? WHERE id = ?').run(String(body.statusMsg).slice(0, 80), user.id);
  if (body.avatar !== undefined) {
    if (body.avatar !== null && !UPLOAD_RE.test(String(body.avatar))) fail(400, '無效的頭像');
    q('UPDATE users SET avatar = ? WHERE id = ?').run(body.avatar, user.id);
  }
  if (body.newPassword !== undefined) {
    if (!verifyPw(String(body.oldPassword || ''), user.salt, user.pw_hash)) fail(400, '舊密碼錯誤');
    if (String(body.newPassword).length < 6) fail(400, '新密碼至少需要 6 個字元');
    const { salt, hash } = hashPw(String(body.newPassword));
    q('UPDATE users SET pw_hash = ?, salt = ? WHERE id = ?').run(hash, salt, user.id);
  }
  broadcastUser(user.id);
  return { user: selfUser(getUser(user.id)) };
});

// ── 使用者與好友
route('GET', '/api/users/search', ({ user, query }) => {
  const s = String(query.get('q') || '').trim().replace(/[%_\\]/g, (c) => '\\' + c);
  if (!s) return { users: [] };
  const rows = q(`SELECT * FROM users WHERE id != ? AND banned = 0 AND (username LIKE ? ESCAPE '\\' OR display_name LIKE ? ESCAPE '\\')
                  ORDER BY (username = ?) DESC, username LIMIT 20`).all(user.id, s + '%', '%' + s + '%', s);
  const friendSet = new Set(q('SELECT friend_id FROM friends WHERE user_id = ?').all(user.id).map((r) => r.friend_id));
  return { users: rows.map((u) => ({ ...publicUser(u), isFriend: friendSet.has(u.id) })) };
});

route('GET', '/api/friends', ({ user }) => ({
  friends: q(`SELECT u.* FROM friends f JOIN users u ON u.id = f.friend_id WHERE f.user_id = ?
              ORDER BY u.display_name COLLATE NOCASE`).all(user.id).map(publicUser),
}));

route('POST', '/api/friends', ({ user, body }) => {
  const target = getUser(body.userId);
  if (!target || target.id === user.id) fail(400, '無效的使用者');
  q('INSERT OR IGNORE INTO friends (user_id, friend_id, created_at) VALUES (?, ?, ?)').run(user.id, target.id, now());
  return { friend: publicUser(target) };
});

route('DELETE', '/api/friends/:id', ({ user, params }) => {
  q('DELETE FROM friends WHERE user_id = ? AND friend_id = ?').run(user.id, Number(params.id));
  return { ok: true };
});

// ── 聊天室
route('GET', '/api/chats', ({ user }) => ({
  chats: q('SELECT chat_id FROM chat_members WHERE user_id = ?').all(user.id).map((r) => chatSummary(r.chat_id, user.id)),
}));

route('GET', '/api/chats/:id', ({ user, params }) => ({ chat: chatSummary(requireMember(user.id, params.id), user.id) }));

route('POST', '/api/chats', ({ user, body }) => {
  const t = now();
  if (body.type === 'direct') {
    const other = getUser(body.userId);
    if (!other || other.id === user.id) fail(400, '無效的使用者');
    const existing = q(`SELECT c.id FROM chats c
      JOIN chat_members a ON a.chat_id = c.id AND a.user_id = ?
      JOIN chat_members b ON b.chat_id = c.id AND b.user_id = ?
      WHERE c.type = 'direct' LIMIT 1`).get(user.id, other.id);
    if (existing) return { chat: chatSummary(existing.id, user.id) };
    if (blockedEither(user.id, other.id)) fail(403, '無法與此使用者開始聊天');
    const id = Number(q(`INSERT INTO chats (type, created_by, created_at) VALUES ('direct', ?, ?)`).run(user.id, t).lastInsertRowid);
    q('INSERT INTO chat_members (chat_id, user_id, joined_at) VALUES (?, ?, ?)').run(id, user.id, t);
    q('INSERT INTO chat_members (chat_id, user_id, joined_at) VALUES (?, ?, ?)').run(id, other.id, t);
    pushChatToMembers(id);
    return { chat: chatSummary(id, user.id) };
  }
  if (body.type === 'group') {
    const name = String(body.name || '').trim().slice(0, 40);
    if (!name) fail(400, '請輸入群組名稱');
    const ids = [...new Set((Array.isArray(body.memberIds) ? body.memberIds : []).map(Number))]
      .filter((id) => id !== user.id && getUser(id));
    const id = Number(q(`INSERT INTO chats (type, name, created_by, created_at) VALUES ('group', ?, ?, ?)`).run(name, user.id, t).lastInsertRowid);
    for (const uid of [user.id, ...ids]) q('INSERT INTO chat_members (chat_id, user_id, joined_at) VALUES (?, ?, ?)').run(id, uid, t);
    postMessage(id, null, 'system', `${user.display_name} 建立了群組「${name}」`);
    pushChatToMembers(id);
    return { chat: chatSummary(id, user.id) };
  }
  fail(400, '未知的聊天室類型');
});

route('PATCH', '/api/chats/:id', ({ user, params, body }) => {
  const chatId = requireMember(user.id, params.id);
  const chat = q('SELECT * FROM chats WHERE id = ?').get(chatId);
  if (body.pinned !== undefined) q('UPDATE chat_members SET pinned = ? WHERE chat_id = ? AND user_id = ?').run(body.pinned ? 1 : 0, chatId, user.id);
  if (body.muted !== undefined) q('UPDATE chat_members SET muted = ? WHERE chat_id = ? AND user_id = ?').run(body.muted ? 1 : 0, chatId, user.id);
  let shared = false;
  if (body.name !== undefined && chat.type === 'group') {
    const name = String(body.name).trim().slice(0, 40);
    if (!name) fail(400, '名稱不可空白');
    q('UPDATE chats SET name = ? WHERE id = ?').run(name, chatId);
    postMessage(chatId, null, 'system', `${user.display_name} 將群組名稱改為「${name}」`);
    shared = true;
  }
  if (body.avatar !== undefined && chat.type === 'group') {
    if (body.avatar !== null && !UPLOAD_RE.test(String(body.avatar))) fail(400, '無效的圖片');
    q('UPDATE chats SET avatar = ? WHERE id = ?').run(body.avatar, chatId);
    shared = true;
  }
  if (body.pinnedMessageId !== undefined) {
    const mid = body.pinnedMessageId ? Number(body.pinnedMessageId) : null;
    if (mid && !q('SELECT 1 FROM messages WHERE id = ? AND chat_id = ? AND deleted = 0').get(mid, chatId)) fail(400, '無效的訊息');
    q('UPDATE chats SET pinned_message_id = ? WHERE id = ?').run(mid, chatId);
    if (mid) postMessage(chatId, null, 'system', `${user.display_name} 置頂了一則訊息`);
    shared = true;
  }
  if (shared) pushChatToMembers(chatId);
  else sendToUser(user.id, { type: 'chat', chat: chatSummary(chatId, user.id) });
  return { chat: chatSummary(chatId, user.id) };
});

route('POST', '/api/chats/:id/members', ({ user, params, body }) => {
  const chatId = requireMember(user.id, params.id);
  const chat = q('SELECT * FROM chats WHERE id = ?').get(chatId);
  if (chat.type !== 'group') fail(400, '只有群組可以邀請成員');
  const added = [];
  for (const id of [...new Set((body.userIds || []).map(Number))]) {
    const u = getUser(id);
    if (!u || isMember(id, chatId)) continue;
    q('INSERT INTO chat_members (chat_id, user_id, joined_at) VALUES (?, ?, ?)').run(chatId, id, now());
    added.push(u.display_name);
  }
  if (added.length) {
    postMessage(chatId, null, 'system', `${user.display_name} 邀請了 ${added.join('、')} 加入群組`);
    pushChatToMembers(chatId);
  }
  return { chat: chatSummary(chatId, user.id) };
});

route('DELETE', '/api/chats/:id/members/me', ({ user, params }) => {
  const chatId = requireMember(user.id, params.id);
  const chat = q('SELECT * FROM chats WHERE id = ?').get(chatId);
  if (chat.type !== 'group') fail(400, '只能退出群組');
  q('DELETE FROM chat_members WHERE chat_id = ? AND user_id = ?').run(chatId, user.id);
  sendToUser(user.id, { type: 'chat_removed', chatId });
  if (memberIds(chatId).length === 0) {
    q('DELETE FROM chats WHERE id = ?').run(chatId);
  } else {
    postMessage(chatId, null, 'system', `${user.display_name} 已退出群組`);
    pushChatToMembers(chatId);
  }
  return { ok: true };
});

route('GET', '/api/chats/:id/messages', ({ user, params, query }) => {
  const chatId = requireMember(user.id, params.id);
  const before = Number(query.get('before')) || Number.MAX_SAFE_INTEGER;
  const limit = Math.min(Math.max(Number(query.get('limit')) || 50, 1), 100);
  const rows = q('SELECT * FROM messages WHERE chat_id = ? AND id < ? ORDER BY id DESC LIMIT ?').all(chatId, before, limit);
  return { messages: rows.reverse().map(formatMsg), hasMore: rows.length === limit };
});

route('GET', '/api/chats/:id/media', ({ user, params }) => {
  const chatId = requireMember(user.id, params.id);
  const rows = q(`SELECT * FROM messages WHERE chat_id = ? AND deleted = 0
                  AND type IN ('image', 'video', 'file', 'audio') ORDER BY id DESC LIMIT 300`).all(chatId);
  return { messages: rows.map(formatMsg) };
});

route('GET', '/api/search', ({ user, query }) => {
  const term = String(query.get('q') || '').trim();
  if (term.length < 1) return { results: [] };
  const like = '%' + term.replace(/[%_\\]/g, (c) => '\\' + c) + '%';
  const chatId = query.get('chatId');
  const rows = chatId
    ? q(`SELECT * FROM messages WHERE chat_id = ? AND deleted = 0 AND type = 'text' AND text LIKE ? ESCAPE '\\'
         ORDER BY id DESC LIMIT 50`).all(requireMember(user.id, chatId), like)
    : q(`SELECT m.* FROM messages m JOIN chat_members cm ON cm.chat_id = m.chat_id AND cm.user_id = ?
         WHERE m.deleted = 0 AND m.type = 'text' AND m.text LIKE ? ESCAPE '\\' ORDER BY m.id DESC LIMIT 50`).all(user.id, like);
  return { results: rows.map(formatMsg) };
});

// ── 人脈：圈子（人際關係／交友圈／專案）與私人聯絡人備註
const DEFAULT_CIRCLES = [
  ['家人', 'relation', '#f2994a', ''],
  ['同事', 'relation', '#5b7cf0', ''],
  ['好朋友', 'social', '#27ae60', ''],
];
const CIRCLE_KINDS = ['relation', 'social', 'project'];
function circleOut(c) {
  return {
    id: c.id, name: c.name, kind: c.kind, color: c.color, emoji: c.emoji, chatId: c.chat_id || null, createdAt: c.created_at,
    memberIds: q('SELECT user_id FROM circle_members WHERE circle_id = ?').all(c.id).map((r) => r.user_id),
  };
}
function ownCircle(userId, id) {
  const c = q('SELECT * FROM circles WHERE id = ? AND owner_id = ?').get(Number(id), userId);
  if (!c) fail(404, '找不到圈子');
  return c;
}
function circleFields(body, partial) {
  const out = {};
  if (!partial || body.name !== undefined) {
    out.name = String(body.name || '').trim().slice(0, 30);
    if (!out.name) fail(400, '請輸入圈子名稱');
  }
  if (!partial || body.kind !== undefined) out.kind = CIRCLE_KINDS.includes(body.kind) ? body.kind : 'social';
  if (!partial || body.color !== undefined) out.color = /^#[0-9a-f]{6}$/i.test(body.color || '') ? body.color : '#8b5cf6';
  if (!partial || body.emoji !== undefined) out.emoji = String(body.emoji || '').slice(0, 16);
  return out;
}
function addCircleMembers(userId, circleId, ids) {
  for (const id of [...new Set((ids || []).map(Number))]) {
    if (id === userId || !getUser(id)) continue;
    q('INSERT OR IGNORE INTO circle_members (circle_id, user_id) VALUES (?, ?)').run(circleId, id);
    q('INSERT OR IGNORE INTO friends (user_id, friend_id, created_at) VALUES (?, ?, ?)').run(userId, id, now());
  }
}

route('GET', '/api/circles', ({ user }) => ({
  circles: q('SELECT * FROM circles WHERE owner_id = ? ORDER BY created_at, id').all(user.id).map(circleOut),
}));
route('POST', '/api/circles', ({ user, body }) => {
  const f = circleFields(body, false);
  const id = Number(q('INSERT INTO circles (owner_id, name, kind, color, emoji, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(user.id, f.name, f.kind, f.color, f.emoji, now()).lastInsertRowid);
  addCircleMembers(user.id, id, body.memberIds);
  return { circle: circleOut(ownCircle(user.id, id)) };
});
route('PATCH', '/api/circles/:id', ({ user, params, body }) => {
  const c = ownCircle(user.id, params.id);
  const f = circleFields(body, true);
  for (const [k, v] of Object.entries(f)) q(`UPDATE circles SET ${k} = ? WHERE id = ?`).run(v, c.id);
  return { circle: circleOut(ownCircle(user.id, c.id)) };
});
route('DELETE', '/api/circles/:id', ({ user, params }) => {
  q('DELETE FROM circles WHERE id = ?').run(ownCircle(user.id, params.id).id);
  return { ok: true };
});
route('POST', '/api/circles/:id/members', ({ user, params, body }) => {
  const c = ownCircle(user.id, params.id);
  addCircleMembers(user.id, c.id, body.userIds);
  return { circle: circleOut(c) };
});
route('DELETE', '/api/circles/:id/members/:uid', ({ user, params }) => {
  const c = ownCircle(user.id, params.id);
  q('DELETE FROM circle_members WHERE circle_id = ? AND user_id = ?').run(c.id, Number(params.uid));
  return { circle: circleOut(c) };
});
// 由圈子一鍵建立（或打開已連結的）群組聊天，適合專案
route('POST', '/api/circles/:id/chat', ({ user, params }) => {
  const c = ownCircle(user.id, params.id);
  if (c.chat_id && isMember(user.id, c.chat_id)) return { chat: chatSummary(c.chat_id, user.id) };
  const t = now();
  const name = c.name.slice(0, 40);
  const id = Number(q(`INSERT INTO chats (type, name, created_by, created_at) VALUES ('group', ?, ?, ?)`).run(name, user.id, t).lastInsertRowid);
  for (const uid of [user.id, ...circleOut(c).memberIds]) q('INSERT INTO chat_members (chat_id, user_id, joined_at) VALUES (?, ?, ?)').run(id, uid, t);
  q('UPDATE circles SET chat_id = ? WHERE id = ?').run(id, c.id);
  postMessage(id, null, 'system', `${user.display_name} 建立了群組「${name}」`);
  pushChatToMembers(id);
  return { chat: chatSummary(id, user.id) };
});

route('GET', '/api/contacts', ({ user }) => ({
  contacts: q('SELECT * FROM contacts WHERE owner_id = ?').all(user.id).map((c) => ({
    contactId: c.contact_id, nickname: c.nickname, company: c.company, metAt: c.met_at, note: c.note,
    tags: c.tags ? c.tags.split(',').filter(Boolean) : [], starred: !!c.starred,
  })),
}));
route('PUT', '/api/contacts/:id', ({ user, params, body }) => {
  const target = getUser(params.id);
  if (!target || target.id === user.id) fail(400, '無效的使用者');
  const str = (v, n) => String(v ?? '').trim().slice(0, n);
  const tags = (Array.isArray(body.tags) ? body.tags : String(body.tags || '').split(/[,，#\s]+/))
    .map((t) => str(t, 20).replace(/,/g, '')).filter(Boolean).slice(0, 20);
  q(`INSERT INTO contacts (owner_id, contact_id, nickname, company, met_at, note, tags, starred, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (owner_id, contact_id) DO UPDATE SET nickname = excluded.nickname, company = excluded.company,
       met_at = excluded.met_at, note = excluded.note, tags = excluded.tags, starred = excluded.starred, updated_at = excluded.updated_at`)
    .run(user.id, target.id, str(body.nickname, 30), str(body.company, 60), str(body.metAt, 60), str(body.note, 1000),
      [...new Set(tags)].join(','), body.starred ? 1 : 0, now());
  q('INSERT OR IGNORE INTO friends (user_id, friend_id, created_at) VALUES (?, ?, ?)').run(user.id, target.id, now());
  return { ok: true };
});

// ── 封鎖使用者
route('GET', '/api/blocks', ({ user }) => ({
  blocks: q(`SELECT u.*, b.created_at AS blocked_at FROM blocks b JOIN users u ON u.id = b.blocked_id
             WHERE b.user_id = ? ORDER BY b.created_at DESC`).all(user.id).map((u) => ({ ...publicUser(u), blockedAt: u.blocked_at })),
}));
route('POST', '/api/blocks', ({ user, body }) => {
  const target = getUser(body.userId);
  if (!target || target.id === user.id) fail(400, '無效的使用者');
  q('INSERT OR IGNORE INTO blocks (user_id, blocked_id, created_at) VALUES (?, ?, ?)').run(user.id, target.id, now());
  q('DELETE FROM friends WHERE user_id = ? AND friend_id = ?').run(user.id, target.id);
  return { ok: true };
});
route('DELETE', '/api/blocks/:id', ({ user, params }) => {
  q('DELETE FROM blocks WHERE user_id = ? AND blocked_id = ?').run(user.id, Number(params.id));
  return { ok: true };
});

// ── 檢舉
const REPORT_REASONS = ['騷擾或霸凌', '垃圾訊息或詐騙', '不當或色情內容', '仇恨言論', '暴力或危險行為', '冒充他人', '其他'];
function notifyAdmins() {
  const open = q("SELECT COUNT(*) AS n FROM reports WHERE status = 'open'").get().n;
  for (const a of q("SELECT id FROM users WHERE role = 'admin'").all()) sendToUser(a.id, { type: 'admin_reports', open });
}
route('POST', '/api/reports', ({ user, body }) => {
  const reason = String(body.reason || '');
  if (!REPORT_REASONS.includes(reason)) fail(400, '請選擇檢舉原因');
  const detail = String(body.detail || '').trim().slice(0, 1000);
  const recent = q('SELECT COUNT(*) AS n FROM reports WHERE reporter_id = ? AND created_at > ?').get(user.id, now() - 86400e3).n;
  if (recent >= 30) fail(429, '今天的檢舉次數已達上限，請稍後再試');
  let targetId = null, messageId = null, chatId = null, snapshot = null;
  if (body.messageId) {
    const m = q('SELECT * FROM messages WHERE id = ?').get(Number(body.messageId));
    if (!m || !isMember(user.id, m.chat_id) || !m.sender_id) fail(404, '找不到這則訊息');
    if (m.sender_id === user.id) fail(400, '不能檢舉自己的訊息');
    messageId = m.id; chatId = m.chat_id; targetId = m.sender_id;
    // 留下證據快照：被檢舉訊息與前面幾則上下文（即使之後被收回也看得到）
    const ctx = q('SELECT * FROM messages WHERE chat_id = ? AND id <= ? ORDER BY id DESC LIMIT 6').all(m.chat_id, m.id).reverse();
    const chat = q('SELECT type, name FROM chats WHERE id = ?').get(m.chat_id);
    snapshot = {
      chat: chat.type === 'group' ? chat.name : '一對一聊天',
      messages: ctx.map((x) => ({
        id: x.id, senderId: x.sender_id, sender: x.sender_id ? getUser(x.sender_id)?.display_name || '已刪除' : '系統',
        type: x.type, text: x.text, attachment: x.attachment ? JSON.parse(x.attachment) : null, at: x.created_at, target: x.id === m.id,
      })),
    };
  } else {
    const t = getUser(body.userId);
    if (!t || t.id === user.id) fail(400, '無效的使用者');
    targetId = t.id;
    snapshot = { profile: { displayName: t.display_name, username: t.username, statusMsg: t.status_msg, avatar: t.avatar } };
  }
  q(`INSERT INTO reports (reporter_id, target_user_id, message_id, chat_id, reason, detail, snapshot, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(user.id, targetId, messageId, chatId, reason, detail, JSON.stringify(snapshot), now());
  if (body.block && targetId) {
    q('INSERT OR IGNORE INTO blocks (user_id, blocked_id, created_at) VALUES (?, ?, ?)').run(user.id, targetId, now());
    q('DELETE FROM friends WHERE user_id = ? AND friend_id = ?').run(user.id, targetId);
  }
  notifyAdmins();
  return { ok: true };
});

// ── 刪除檔案：只有在沒有其他地方引用時才真的刪
function unlinkUploads(urls) {
  for (const url of new Set(urls)) {
    if (!url || !UPLOAD_RE.test(url)) continue;
    const used = q(`SELECT 1 FROM messages WHERE attachment LIKE ? AND deleted = 0
                    UNION SELECT 1 FROM users WHERE avatar = ? UNION SELECT 1 FROM chats WHERE avatar = ?
                    UNION SELECT 1 FROM stickers WHERE url = ? LIMIT 1`).get(`%"${url}"%`, url, url, url);
    if (used) continue;
    fs.rm(path.join(UPLOAD_DIR, path.basename(url)), { force: true }, () => {});
  }
}
function attachmentUrls(rows) {
  return rows.map((r) => { try { return JSON.parse(r.attachment).url; } catch { return null; } });
}
function kick(uid, code, reason) {
  for (const ws of online.get(uid) || []) ws.close(code, reason);
}

// ── 刪除帳號（App Store / Google Play 必要功能）
route('DELETE', '/api/me', ({ user, body }) => {
  if (!verifyPw(String(body.password || ''), user.salt, user.pw_hash)) fail(400, '密碼錯誤');
  if (isAdmin(user) && q("SELECT COUNT(*) AS n FROM users WHERE role = 'admin'").get().n === 1
      && q('SELECT COUNT(*) AS n FROM users').get().n > 1) fail(400, '你是唯一的管理員，請先在管理後台指派另一位管理員');
  const uid = user.id;
  const related = relatedUsers(uid);
  const chats = q('SELECT c.* FROM chat_members m JOIN chats c ON c.id = m.chat_id WHERE m.user_id = ?').all(uid);
  const files = [user.avatar, ...attachmentUrls(q('SELECT attachment FROM messages WHERE sender_id = ? AND attachment IS NOT NULL').all(uid)),
    ...q('SELECT url FROM stickers WHERE user_id = ?').all(uid).map((r) => r.url)];
  db.exec('BEGIN');
  try {
    q('UPDATE chats SET pinned_message_id = NULL WHERE pinned_message_id IN (SELECT id FROM messages WHERE sender_id = ?)').run(uid);
    q('DELETE FROM messages WHERE sender_id = ?').run(uid);
    q('DELETE FROM reactions WHERE user_id = ?').run(uid);
    for (const c of chats) {
      if (c.type === 'note') q('DELETE FROM chats WHERE id = ?').run(c.id);
    }
    q('DELETE FROM users WHERE id = ?').run(uid); // sessions、好友、圈子、聯絡人筆記、推播、封鎖都會連帶刪除
    for (const c of chats) {
      if (c.type === 'note') continue;
      if (!memberIds(c.id).length) q('DELETE FROM chats WHERE id = ?').run(c.id);
    }
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  kick(uid, 4001, 'deleted');
  unlinkUploads(files);
  for (const c of chats) {
    if (c.type === 'note' || !q('SELECT 1 FROM chats WHERE id = ?').get(c.id)) continue;
    if (c.type === 'group') postMessage(c.id, null, 'system', `${user.display_name} 已刪除帳號並離開群組`);
    for (const m of memberIds(c.id)) sendToUser(m, { type: 'chat_reload', chatId: c.id });
    pushChatToMembers(c.id);
  }
  for (const id of related) sendToUser(id, { type: 'user_deleted', userId: uid });
  return { ok: true };
});

// ── 管理後台
function adminUserOut(u) {
  return {
    ...publicUser(u), role: u.role, banned: !!u.banned, createdAt: u.created_at,
    messages: q('SELECT COUNT(*) AS n FROM messages WHERE sender_id = ?').get(u.id).n,
    reports: q('SELECT COUNT(*) AS n FROM reports WHERE target_user_id = ?').get(u.id).n,
  };
}
function dirBytes(dir) {
  let total = 0;
  try { for (const f of fs.readdirSync(dir)) { try { total += fs.statSync(path.join(dir, f)).size; } catch { /* ignore */ } } } catch { /* ignore */ }
  return total;
}
route('GET', '/api/admin/overview', async ({ user }) => {
  requireAdmin(user);
  const n = (sql, ...a) => q(sql).get(...a).n;
  const dbFile = path.join(DATA_DIR, 'linkup.db');
  return {
    users: n('SELECT COUNT(*) AS n FROM users'),
    banned: n('SELECT COUNT(*) AS n FROM users WHERE banned = 1'),
    online: online.size,
    active7d: n('SELECT COUNT(*) AS n FROM users WHERE last_seen > ?', now() - 7 * 86400e3),
    messages: n('SELECT COUNT(*) AS n FROM messages WHERE sender_id IS NOT NULL'),
    messages24h: n('SELECT COUNT(*) AS n FROM messages WHERE sender_id IS NOT NULL AND created_at > ?', now() - 86400e3),
    groups: n("SELECT COUNT(*) AS n FROM chats WHERE type = 'group'"),
    openReports: n("SELECT COUNT(*) AS n FROM reports WHERE status = 'open'"),
    uploadBytes: dirBytes(UPLOAD_DIR),
    dbBytes: (() => { try { return fs.statSync(dbFile).size + (fs.existsSync(dbFile + '-wal') ? fs.statSync(dbFile + '-wal').size : 0); } catch { return 0; } })(),
    turn: await turnStatus(),
  };
});
route('GET', '/api/admin/reports', ({ user, query }) => {
  requireAdmin(user);
  const status = ['open', 'resolved', 'dismissed'].includes(query.get('status')) ? query.get('status') : 'open';
  const rows = q('SELECT * FROM reports WHERE status = ? ORDER BY id DESC LIMIT 200').all(status);
  return {
    reports: rows.map((r) => {
      const msg = r.message_id ? q('SELECT id, deleted FROM messages WHERE id = ?').get(r.message_id) : null;
      const target = r.target_user_id ? getUser(r.target_user_id) : null;
      return {
        id: r.id, reason: r.reason, detail: r.detail, status: r.status, createdAt: r.created_at, resolvedAt: r.resolved_at,
        reporter: r.reporter_id ? publicUser(getUser(r.reporter_id)) : null,
        target: target ? { ...publicUser(target), banned: !!target.banned, role: target.role } : null,
        targetId: r.target_user_id,
        messageId: r.message_id,
        messageState: !r.message_id ? null : !msg ? 'gone' : msg.deleted === 2 ? 'removed' : msg.deleted ? 'unsent' : 'live',
        snapshot: r.snapshot ? JSON.parse(r.snapshot) : null,
        resolvedBy: r.resolved_by ? getUser(r.resolved_by)?.display_name || null : null,
      };
    }),
  };
});
route('PATCH', '/api/admin/reports/:id', ({ user, params, body }) => {
  requireAdmin(user);
  const status = String(body.status || '');
  if (!['open', 'resolved', 'dismissed'].includes(status)) fail(400, '無效的狀態');
  const r = q('SELECT id FROM reports WHERE id = ?').get(Number(params.id));
  if (!r) fail(404, '找不到檢舉');
  q('UPDATE reports SET status = ?, resolved_by = ?, resolved_at = ? WHERE id = ?')
    .run(status, status === 'open' ? null : user.id, status === 'open' ? null : now(), r.id);
  notifyAdmins();
  return { ok: true };
});
route('GET', '/api/admin/users', ({ user, query }) => {
  requireAdmin(user);
  const s = String(query.get('q') || '').trim().replace(/[%_\\]/g, (c) => '\\' + c);
  const rows = s
    ? q(`SELECT * FROM users WHERE username LIKE ? ESCAPE '\\' OR display_name LIKE ? ESCAPE '\\' ORDER BY id LIMIT 200`).all('%' + s + '%', '%' + s + '%')
    : q('SELECT * FROM users ORDER BY banned DESC, id DESC LIMIT 200').all();
  return { users: rows.map(adminUserOut) };
});
route('PATCH', '/api/admin/users/:id', ({ user, params, body }) => {
  requireAdmin(user);
  const target = getUser(params.id);
  if (!target) fail(404, '找不到使用者');
  if (body.banned !== undefined) {
    if (target.id === user.id) fail(400, '不能停權自己');
    if (body.banned && target.role === 'admin') fail(400, '請先取消對方的管理員身分');
    q('UPDATE users SET banned = ? WHERE id = ?').run(body.banned ? 1 : 0, target.id);
    if (body.banned) {
      q('DELETE FROM sessions WHERE user_id = ?').run(target.id);
      q('DELETE FROM push_subs WHERE user_id = ?').run(target.id);
      q('DELETE FROM apns_tokens WHERE user_id = ?').run(target.id);
      q('DELETE FROM fcm_tokens WHERE user_id = ?').run(target.id);
      kick(target.id, 4003, 'banned');
    }
  }
  if (body.role !== undefined) {
    const role = body.role === 'admin' ? 'admin' : 'user';
    if (role === 'user' && target.role === 'admin' && q("SELECT COUNT(*) AS n FROM users WHERE role = 'admin'").get().n <= 1) fail(400, '至少要保留一位管理員');
    if (role === 'admin' && target.banned) fail(400, '已停權的帳號不能成為管理員');
    q('UPDATE users SET role = ? WHERE id = ?').run(role, target.id);
    sendToUser(target.id, { type: 'me', user: selfUser(getUser(target.id)) });
  }
  return { user: adminUserOut(getUser(target.id)) };
});
route('DELETE', '/api/admin/messages/:id', ({ user, params }) => {
  requireAdmin(user);
  const m = q('SELECT * FROM messages WHERE id = ?').get(Number(params.id));
  if (!m) fail(404, '找不到訊息（可能已被刪除）');
  const files = attachmentUrls(m.attachment ? [m] : []);
  q("UPDATE messages SET deleted = 2, text = '', attachment = NULL WHERE id = ?").run(m.id);
  q('DELETE FROM reactions WHERE message_id = ?').run(m.id);
  unlinkUploads(files);
  broadcastChat(m.chat_id, { type: 'message_update', message: getMsg(m.id) });
  const c = q('SELECT pinned_message_id FROM chats WHERE id = ?').get(m.chat_id);
  if (c?.pinned_message_id === m.id) { q('UPDATE chats SET pinned_message_id = NULL WHERE id = ?').run(m.chat_id); pushChatToMembers(m.chat_id); }
  return { ok: true };
});
route('GET', '/api/admin/settings', ({ user }) => {
  requireAdmin(user);
  return {
    allowRegister: cfg.allowRegister(), inviteCode: cfg.inviteCode(), operatorName: cfg.operatorName(),
    contactEmail: cfg.contactEmail(), blockedWords: getSetting('blockedWords') || '',
    aiBaseUrl: cfg.aiBaseUrl(), aiModel: cfg.aiModel(), aiImageModel: cfg.aiImageModel(),
  };
});
route('PATCH', '/api/admin/settings', ({ user, body }) => {
  requireAdmin(user);
  if (body.allowRegister !== undefined) setSetting('allowRegister', body.allowRegister ? '1' : '0');
  if (body.inviteCode !== undefined) setSetting('inviteCode', String(body.inviteCode).trim().slice(0, 100));
  if (body.operatorName !== undefined) setSetting('operatorName', String(body.operatorName).trim().slice(0, 100));
  if (body.contactEmail !== undefined) {
    const e = String(body.contactEmail).trim().slice(0, 200);
    if (e && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) fail(400, '聯絡信箱格式錯誤');
    setSetting('contactEmail', e);
  }
  if (body.blockedWords !== undefined) setSetting('blockedWords', String(body.blockedWords).slice(0, 20000));
  if (body.aiBaseUrl !== undefined) {
    const u = String(body.aiBaseUrl).trim().slice(0, 300);
    if (u && !/^https?:\/\/[^\s/]+/i.test(u)) fail(400, 'AI 伺服器網址要以 http:// 或 https:// 開頭');
    setSetting('aiBaseUrl', u);
  }
  if (body.aiModel !== undefined) setSetting('aiModel', String(body.aiModel).trim().slice(0, 200));
  if (body.aiImageModel !== undefined) setSetting('aiImageModel', String(body.aiImageModel).trim().slice(0, 200));
  return { ok: true };
});

// ── Web Push 推播（關掉網頁也收得到）
function pushHostAllowed(endpoint) {
  let u;
  try { u = new URL(endpoint); } catch { return false; }
  const host = u.hostname.toLowerCase();
  if (u.protocol !== 'https:') return false;
  return PUSH_EXTRA_HOSTS.includes(host) || PUSH_HOSTS.some((h) => host === h || host.endsWith('.' + h));
}
function unreadTotal(uid) {
  return q(`SELECT COUNT(*) AS n FROM messages msg JOIN chat_members m ON m.chat_id = msg.chat_id AND m.user_id = ?
            WHERE msg.id > m.last_read_id AND msg.sender_id IS NOT NULL AND msg.sender_id != ? AND msg.deleted = 0 AND m.muted = 0`).get(uid, uid).n;
}
// 推播文字依收件人的語言（使用者在 App 設定裡選的，會同步到伺服器）
const isEn = (uid) => q('SELECT lang FROM users WHERE id = ?').get(uid)?.lang === 'en';
function msgPreviewText(m, en = false) {
  if (en) return { image: 'Sent a photo 📷', video: 'Sent a video 🎬', audio: 'Sent a voice message 🎤', sticker: m.attachment ? 'Sent a sticker' : `Sent a sticker ${m.text}`, file: `Sent a file: ${m.attachment?.name || ''}`, location: `Shared a location 📍 ${locationLabel(m.text)}`.trim(), call: callPreview(m.text, true) }[m.type] || m.text;
  return { image: '傳送了一張圖片 📷', video: '傳送了一段影片 🎬', audio: '傳送了語音訊息 🎤', sticker: m.attachment ? '傳送了貼圖' : `傳送了貼圖 ${m.text}`, file: `傳送了檔案：${m.attachment?.name || ''}`, location: `分享了位置 📍 ${locationLabel(m.text)}`.trim(), call: callPreview(m.text) }[m.type] || m.text;
}
function sendPush(sub, payload) {
  return webpush.sendNotification({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, JSON.stringify(payload), { TTL: 24 * 3600, urgency: 'high' })
    .catch((err) => {
      if (err.statusCode === 404 || err.statusCode === 410) q('DELETE FROM push_subs WHERE endpoint = ?').run(sub.endpoint);
      else console.warn('推播失敗', err.statusCode || '', err.body || err.message);
      throw err;
    });
}
// 送到 iOS App（APNs）；token 失效就刪掉，第一次成功時記下是正式或測試環境
function sendApns(dev, payload) {
  return apns.send(dev.token, dev.env, apns.toApns({ ...payload, threadId: payload.tag }), payload.tag).then((r) => {
    if (r.ok && r.env !== dev.env) q('UPDATE apns_tokens SET env = ? WHERE token = ?').run(r.env, dev.token);
    if (r.gone) q('DELETE FROM apns_tokens WHERE token = ?').run(dev.token);
    if (!r.ok) throw new Error(r.reason || 'APNs 失敗');
    return r;
  });
}
// 送到 Android App（FCM）；token 失效就刪掉
function sendFcm(dev, payload) {
  return fcm.send(dev.token, fcm.toFcm(payload)).then((r) => {
    if (r.gone) q('DELETE FROM fcm_tokens WHERE token = ?').run(dev.token);
    if (!r.ok) throw new Error(r.reason || 'FCM 失敗');
    return r;
  });
}
const RECIPIENTS = (table) => `SELECT s.* FROM ${table} s JOIN chat_members m ON m.user_id = s.user_id
  WHERE m.chat_id = ? AND m.user_id != ? AND m.muted = 0
  AND NOT EXISTS (SELECT 1 FROM blocks b WHERE b.user_id = m.user_id AND b.blocked_id = ?)`;
function pushMessage(chatId, msg) {
  try {
    const subs = q(RECIPIENTS('push_subs')).all(chatId, msg.senderId, msg.senderId);
    const devs = apns.enabled ? q(RECIPIENTS('apns_tokens')).all(chatId, msg.senderId, msg.senderId) : [];
    const droids = fcm.enabled ? q(RECIPIENTS('fcm_tokens')).all(chatId, msg.senderId, msg.senderId) : [];
    if (!subs.length && !devs.length && !droids.length) return;
    const chat = q('SELECT * FROM chats WHERE id = ?').get(chatId);
    const sender = getUser(msg.senderId);
    const badges = new Map();
    const payloadFor = (uid, preview) => {
      if (!badges.has(uid)) badges.set(uid, unreadTotal(uid));
      // 對方幫寄件人設定的暱稱優先
      const nick = q('SELECT nickname FROM contacts WHERE owner_id = ? AND contact_id = ?').get(uid, sender.id)?.nickname;
      const name = nick || sender.display_name;
      const en = isEn(uid);
      const payload = preview
        ? { title: chat.type === 'group' ? chat.name : name, body: (chat.type === 'group' ? `${name}${en ? ': ' : '：'}` : '') + msgPreviewText(msg, en).slice(0, 200), icon: sender.avatar || '/icon-192.png' }
        : { title: SERVER_NAME, body: en ? 'You have a new message' : '你有一則新訊息', icon: '/icon-192.png' };
      return Object.assign(payload, { chatId, tag: 'chat-' + chatId, badge: badges.get(uid) });
    };
    for (const sub of subs) sendPush(sub, payloadFor(sub.user_id, sub.preview)).catch(() => {});
    for (const dev of devs) sendApns(dev, payloadFor(dev.user_id, dev.preview)).catch(() => {});
    for (const dev of droids) sendFcm(dev, payloadFor(dev.user_id, dev.preview)).catch(() => {});
  } catch (e) { console.error(e); }
}

route('GET', '/api/push/key', () => ({ publicKey: vapid.publicKey }), { auth: false });
route('POST', '/api/push/subscribe', ({ user, body }) => {
  const sub = body.subscription || {};
  const endpoint = String(sub.endpoint || '');
  const p256dh = String(sub.keys?.p256dh || ''), auth = String(sub.keys?.auth || '');
  if (endpoint.length > 1000 || !pushHostAllowed(endpoint)) fail(400, '不支援的推播服務');
  if (!/^[A-Za-z0-9_-]{40,200}$/.test(p256dh) || !/^[A-Za-z0-9_-]{10,100}$/.test(auth)) fail(400, '推播金鑰格式錯誤');
  q(`INSERT INTO push_subs (endpoint, user_id, p256dh, auth, preview, created_at) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT (endpoint) DO UPDATE SET user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth, preview = excluded.preview`)
    .run(endpoint, user.id, p256dh, auth, body.preview === false ? 0 : 1, now());
  return { ok: true };
});
route('POST', '/api/push/unsubscribe', ({ user, body }) => {
  q('DELETE FROM push_subs WHERE endpoint = ? AND user_id = ?').run(String(body.endpoint || ''), user.id);
  return { ok: true };
});
// ── iOS App 的 APNs 裝置 token
route('POST', '/api/push/apns', ({ user, body }) => {
  if (!apns.enabled) fail(400, '伺服器尚未設定 Apple 推播（APNs），請管理員參考 mobile/README.md');
  const token = String(body.token || '').toLowerCase();
  if (!/^[0-9a-f]{64,200}$/.test(token)) fail(400, '推播 token 格式錯誤');
  q(`INSERT INTO apns_tokens (token, user_id, preview, created_at) VALUES (?, ?, ?, ?)
     ON CONFLICT (token) DO UPDATE SET user_id = excluded.user_id, preview = excluded.preview`)
    .run(token, user.id, body.preview === false ? 0 : 1, now());
  return { ok: true };
});
route('POST', '/api/push/apns/unregister', ({ user, body }) => {
  q('DELETE FROM apns_tokens WHERE token = ? AND user_id = ?').run(String(body.token || '').toLowerCase(), user.id);
  return { ok: true };
});
// ── Android App 的 FCM 註冊 token
route('POST', '/api/push/fcm', ({ user, body }) => {
  if (!fcm.enabled) fail(400, '伺服器尚未設定 Android 推播（FCM），請管理員參考 mobile/README.md');
  const token = String(body.token || '');
  if (!/^[A-Za-z0-9_:\-]{20,4096}$/.test(token)) fail(400, '推播 token 格式錯誤');
  q(`INSERT INTO fcm_tokens (token, user_id, preview, created_at) VALUES (?, ?, ?, ?)
     ON CONFLICT (token) DO UPDATE SET user_id = excluded.user_id, preview = excluded.preview`)
    .run(token, user.id, body.preview === false ? 0 : 1, now());
  return { ok: true };
});
route('POST', '/api/push/fcm/unregister', ({ user, body }) => {
  q('DELETE FROM fcm_tokens WHERE token = ? AND user_id = ?').run(String(body.token || ''), user.id);
  return { ok: true };
});

route('POST', '/api/push/test', async ({ user }) => {
  const subs = q('SELECT * FROM push_subs WHERE user_id = ?').all(user.id);
  const devs = apns.enabled ? q('SELECT * FROM apns_tokens WHERE user_id = ?').all(user.id) : [];
  const droids = fcm.enabled ? q('SELECT * FROM fcm_tokens WHERE user_id = ?').all(user.id) : [];
  if (!subs.length && !devs.length && !droids.length) fail(400, '這個帳號還沒有開啟推播的裝置');
  const payload = isEn(user.id)
    ? { title: `${SERVER_NAME} test notification`, body: 'It works! You\'ll get new message notifications even when the app is closed.', tag: 'test', icon: '/icon-192.png', test: true }
    : { title: `${SERVER_NAME} 推播測試`, body: '成功了！App 關掉時也會收到新訊息通知。', tag: 'test', icon: '/icon-192.png', test: true };
  const targets = [...subs.map((s) => ({ kind: new URL(s.endpoint).hostname, run: () => sendPush(s, payload) })),
    ...devs.map((d) => ({ kind: 'Apple App', run: () => sendApns(d, payload) })),
    ...droids.map((d) => ({ kind: 'Android App', run: () => sendFcm(d, payload) }))];
  const results = await Promise.allSettled(targets.map((t) => t.run()));
  // 失敗的裝置回報推播服務與原因，方便判斷是哪一台、哪個環節出問題
  const failed = results.map((r, i) => r.status === 'rejected' ? `${targets[i].kind}（${r.reason?.statusCode || ''} ${String(r.reason?.body || r.reason?.message || '').slice(0, 80)}）` : null).filter(Boolean);
  return { sent: results.length - failed.length, total: targets.length, failed };
});

// ── 自製貼圖（每個人自己的貼圖包）
const STICKER_EXT = /\.(png|webp|jpe?g|gif)$/;
const MAX_STICKERS = 300;
const stickerOut = (r) => ({ id: r.id, url: r.url, w: r.w, h: r.h });
route('GET', '/api/stickers', ({ user }) => ({
  stickers: q('SELECT * FROM stickers WHERE user_id = ? ORDER BY id DESC').all(user.id).map(stickerOut),
}));
route('POST', '/api/stickers', ({ user, body }) => {
  const url = String(body.url || '');
  if (!UPLOAD_RE.test(url) || !STICKER_EXT.test(url)) fail(400, '貼圖必須是圖片');
  if (!fs.existsSync(path.join(UPLOAD_DIR, path.basename(url)))) fail(404, '找不到這張圖片');
  const dup = q('SELECT * FROM stickers WHERE user_id = ? AND url = ?').get(user.id, url);
  if (dup) return { sticker: stickerOut(dup), existed: true };
  if (q('SELECT COUNT(*) AS n FROM stickers WHERE user_id = ?').get(user.id).n >= MAX_STICKERS) fail(400, `貼圖最多 ${MAX_STICKERS} 張，請先刪掉一些`);
  const w = Math.min(4096, Math.max(0, Number(body.w) || 0)), hh = Math.min(4096, Math.max(0, Number(body.h) || 0));
  const id = Number(q('INSERT INTO stickers (user_id, url, w, h, created_at) VALUES (?, ?, ?, ?, ?)').run(user.id, url, w, hh, Date.now()).lastInsertRowid);
  return { sticker: stickerOut(q('SELECT * FROM stickers WHERE id = ?').get(id)) };
});
route('DELETE', '/api/stickers/:id', ({ user, params }) => {
  const r = q('SELECT * FROM stickers WHERE id = ? AND user_id = ?').get(Number(params.id), user.id);
  if (!r) fail(404, '找不到這張貼圖');
  q('DELETE FROM stickers WHERE id = ?').run(r.id);
  unlinkUploads([r.url]);
  return { ok: true };
});

// ── 上傳
route('POST', '/api/upload', ({ req }) => new Promise((resolve, reject) => {
  const len = Number(req.headers['content-length'] || 0);
  if (len > MAX_UPLOAD) return reject(new HttpError(413, `檔案超過 ${MAX_UPLOAD / 1048576}MB 上限`));
  let name = 'file';
  try { name = decodeURIComponent(String(req.headers['x-filename'] || 'file')); } catch { /* keep default */ }
  name = name.replace(/[\\/\0\r\n]/g, '_').slice(0, 200) || 'file';
  const extMatch = path.extname(name).toLowerCase().match(/^\.[a-z0-9]{1,8}$/);
  const stored = crypto.randomBytes(16).toString('hex') + (extMatch ? extMatch[0] : '');
  const fp = path.join(UPLOAD_DIR, stored);
  const out = fs.createWriteStream(fp);
  let size = 0; let aborted = false;
  const abort = (err) => {
    if (aborted) return;
    aborted = true; req.unpipe(out); out.destroy(); fs.unlink(fp, () => {}); req.resume(); reject(err);
  };
  req.on('data', (c) => { size += c.length; if (size > MAX_UPLOAD) abort(new HttpError(413, '檔案過大')); });
  req.on('aborted', () => abort(new HttpError(400, '上傳中斷')));
  out.on('error', (e) => abort(e));
  out.on('finish', () => {
    if (aborted) return;
    resolve({ url: '/uploads/' + stored, name, size, mime: String(req.headers['content-type'] || 'application/octet-stream').slice(0, 100) });
  });
  req.pipe(out);
}), { raw: true });

// ───────────────────────── 靜態檔案 ─────────────────────────
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.mjs': 'text/javascript; charset=utf-8', '.wasm': 'application/wasm', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp',
  '.avif': 'image/avif', '.ico': 'image/x-icon', '.mp4': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime',
  '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav', '.m4a': 'audio/mp4', '.oga': 'audio/ogg',
};
// 上傳檔案中可以內嵌顯示的類型（刻意排除 svg / html 以避免 XSS）
const INLINE_EXT = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.avif', '.mp4', '.webm', '.mov', '.mp3', '.ogg', '.oga', '.wav', '.m4a']);

function serveUpload(req, res, pathname) {
  const name = path.basename(pathname);
  if (!/^[a-f0-9]{32}(\.[a-z0-9]{1,8})?$/.test(name)) fail(404, 'Not found');
  const fp = path.join(UPLOAD_DIR, name);
  let stat;
  try { stat = fs.statSync(fp); } catch { fail(404, 'Not found'); }
  const ext = path.extname(name);
  const inline = INLINE_EXT.has(ext);
  const headers = {
    'Content-Type': inline ? MIME[ext] : 'application/octet-stream',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'; sandbox",
    'Cache-Control': 'private, max-age=31536000, immutable',
    'Accept-Ranges': 'bytes',
  };
  if (!inline) headers['Content-Disposition'] = 'attachment';
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
  if (range && (range[1] || range[2])) {
    let start = range[1] ? Number(range[1]) : stat.size - Number(range[2]);
    let end = range[1] && range[2] ? Number(range[2]) : stat.size - 1;
    start = Math.max(0, start); end = Math.min(end, stat.size - 1);
    if (start > end) { res.writeHead(416, { 'Content-Range': `bytes */${stat.size}` }); return res.end(); }
    res.writeHead(206, { ...headers, 'Content-Range': `bytes ${start}-${end}/${stat.size}`, 'Content-Length': end - start + 1 });
    return fs.createReadStream(fp, { start, end }).pipe(res);
  }
  res.writeHead(200, { ...headers, 'Content-Length': stat.size });
  fs.createReadStream(fp).pipe(res);
}

function serveStatic(res, pathname) {
  let rel;
  try { rel = decodeURIComponent(pathname); } catch { fail(400, 'Bad path'); }
  let fp = path.normalize(path.join(PUBLIC_DIR, rel === '/' ? '/index.html' : rel));
  if (!fp.startsWith(PUBLIC_DIR + path.sep)) fail(404, 'Not found');
  if (!fs.existsSync(fp) || fs.statSync(fp).isDirectory()) fp = path.join(PUBLIC_DIR, 'index.html');
  const ext = path.extname(fp);
  // /vendor/ 底下是固定版本的第三方檔案（資料夾名稱含版本號），可以長期快取
  const cache = rel.startsWith('/vendor/') ? 'public, max-age=31536000, immutable' : 'no-cache';
  const headers = { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': cache, 'X-Content-Type-Options': 'nosniff' };
  if (ext === '.html') {
    headers['Content-Security-Policy'] = "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; img-src 'self' data: blob:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; connect-src 'self' ws: wss:; frame-ancestors 'none'";
    headers['Referrer-Policy'] = 'no-referrer';
  }
  res.writeHead(200, headers);
  fs.createReadStream(fp).pipe(res);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  try {
    if (url.pathname.startsWith('/api/')) {
      for (const r of routes) {
        if (r.method !== req.method) continue;
        const m = url.pathname.match(r.re);
        if (!m) continue;
        const params = {};
        for (const [k, v] of Object.entries(m.groups || {})) params[k] = decodeURIComponent(v);
        const ctx = { req, res, params, query: url.searchParams };
        if (r.auth) { ctx.user = authUser(req); if (!ctx.user) fail(401, '請先登入'); }
        if (!r.raw && req.method !== 'GET') ctx.body = await readJson(req);
        const out = await r.handler(ctx);
        if (!res.headersSent) sendJson(res, 200, out ?? { ok: true });
        return;
      }
      fail(404, '找不到此 API');
    }
    if (url.pathname.startsWith('/uploads/')) return serveUpload(req, res, url.pathname);
    return serveStatic(res, url.pathname);
  } catch (e) {
    if (res.headersSent) return res.end();
    if (e instanceof HttpError) sendJson(res, e.status, { error: e.message });
    else { console.error(e); sendJson(res, 500, { error: '伺服器錯誤' }); }
  }
});

// ───────────────────────── WebSocket ─────────────────────────
const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 256 * 1024 });

function setPresence(uid, isOnline) {
  q('UPDATE users SET last_seen = ? WHERE id = ?').run(now(), uid);
  const u = getUser(uid);
  for (const id of relatedUsers(uid)) sendToUser(id, { type: 'presence', userId: uid, online: isOnline, lastSeen: u.last_seen });
}

const wsHandlers = {
  send(uid, d) {
    const chatId = Number(d.chatId);
    if (!isMember(uid, chatId)) return;
    const allowed = ['text', 'sticker', 'image', 'video', 'audio', 'file', 'location'];
    const type = allowed.includes(d.msgType) ? d.msgType : 'text';
    let text = String(d.text || '').slice(0, 5000);
    let att = null;
    if (['image', 'video', 'audio', 'file'].includes(type)) {
      att = cleanAttachment(d.attachment);
      if (!att) return;
    } else if (type === 'sticker' && d.attachment) {
      // 自製貼圖：只接受上傳區裡的圖片
      att = cleanAttachment(d.attachment);
      if (!att || !STICKER_EXT.test(att.url)) return;
      text = '';
    } else if (type === 'location') {
      text = cleanLocation(text);
      if (!text) return;
    } else if (!text.trim()) return;
    if (type === 'sticker') text = text.slice(0, 32);
    else if (type !== 'location') text = filterText(text);
    const chat = q('SELECT type FROM chats WHERE id = ?').get(chatId);
    if (chat.type === 'direct') {
      const peer = memberIds(chatId).find((id) => id !== uid);
      if (!peer) return sendToUser(uid, { type: 'error', message: '對方已刪除帳號，無法傳送訊息' });
      if (hasBlocked(uid, peer)) return sendToUser(uid, { type: 'error', message: '你已封鎖對方，解除封鎖後才能傳送訊息' });
      if (hasBlocked(peer, uid)) return sendToUser(uid, { type: 'error', message: '目前無法傳送訊息給對方' });
    }
    let replyTo = null;
    if (d.replyTo && q('SELECT 1 FROM messages WHERE id = ? AND chat_id = ?').get(Number(d.replyTo), chatId)) replyTo = Number(d.replyTo);
    postMessage(chatId, uid, type, text, att, replyTo);
  },
  typing(uid, d) {
    const chatId = Number(d.chatId);
    if (isMember(uid, chatId)) broadcastChat(chatId, { type: 'typing', chatId, userId: uid }, uid);
  },
  read(uid, d) {
    const chatId = Number(d.chatId);
    if (!isMember(uid, chatId)) return;
    const max = q('SELECT MAX(id) AS id FROM messages WHERE chat_id = ?').get(chatId).id || 0;
    const target = Math.min(Number(d.messageId) || max, max);
    const cur = q('SELECT last_read_id FROM chat_members WHERE chat_id = ? AND user_id = ?').get(chatId, uid).last_read_id;
    if (target <= cur) return;
    q('UPDATE chat_members SET last_read_id = ? WHERE chat_id = ? AND user_id = ?').run(target, chatId, uid);
    broadcastChat(chatId, { type: 'read', chatId, userId: uid, lastReadId: target });
  },
  react(uid, d) {
    const m = q('SELECT * FROM messages WHERE id = ?').get(Number(d.messageId));
    if (!m || m.deleted || !isMember(uid, m.chat_id)) return;
    const emoji = String(d.emoji || '').slice(0, 16);
    if (!emoji) return;
    const cur = q('SELECT emoji FROM reactions WHERE message_id = ? AND user_id = ?').get(m.id, uid);
    if (cur && cur.emoji === emoji) q('DELETE FROM reactions WHERE message_id = ? AND user_id = ?').run(m.id, uid);
    else q('INSERT OR REPLACE INTO reactions (message_id, user_id, emoji) VALUES (?, ?, ?)').run(m.id, uid, emoji);
    broadcastChat(m.chat_id, { type: 'message_update', message: getMsg(m.id) });
  },
  unsend(uid, d) {
    const m = q('SELECT * FROM messages WHERE id = ?').get(Number(d.messageId));
    if (!m || m.sender_id !== uid || m.deleted) return;
    q('UPDATE messages SET deleted = 1, text = \'\', attachment = NULL WHERE id = ?').run(m.id);
    q('DELETE FROM reactions WHERE message_id = ?').run(m.id);
    const c = q('SELECT pinned_message_id FROM chats WHERE id = ?').get(m.chat_id);
    broadcastChat(m.chat_id, { type: 'message_update', message: getMsg(m.id) });
    if (c.pinned_message_id === m.id) { q('UPDATE chats SET pinned_message_id = NULL WHERE id = ?').run(m.chat_id); pushChatToMembers(m.chat_id); }
  },
  edit(uid, d) {
    const m = q('SELECT * FROM messages WHERE id = ?').get(Number(d.messageId));
    const text = String(d.text || '').slice(0, 5000);
    if (!m || m.sender_id !== uid || m.deleted || m.type !== 'text' || !text.trim()) return;
    q('UPDATE messages SET text = ?, edited_at = ? WHERE id = ?').run(filterText(text), now(), m.id);
    broadcastChat(m.chat_id, { type: 'message_update', message: getMsg(m.id) });
  },
};

// ───────────────────────── 語音／視訊通話 ─────────────────────────
// 聲音和畫面由兩台裝置用 WebRTC 直接傳送；伺服器只轉送連線訊號、管理響鈴與通話紀錄。
// 直連不通時（約一兩成的網路）要靠 TURN 轉接，這裡向 Cloudflare 申請短期憑證。
const TURN_KEY_ID = process.env.CF_TURN_KEY_ID || '';
const TURN_TOKEN = process.env.CF_TURN_KEY_API_TOKEN || '';
const STUN_ONLY = [{ urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302'] }];
let iceCache = null;
async function iceServers() {
  if (!TURN_KEY_ID || !TURN_TOKEN) return STUN_ONLY;
  if (iceCache && iceCache.exp > Date.now()) return iceCache.servers;
  const base = `https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(TURN_KEY_ID)}/credentials/`;
  const req = (path) => fetch(base + path, {
    method: 'POST', signal: AbortSignal.timeout(6000),
    headers: { Authorization: 'Bearer ' + TURN_TOKEN, 'Content-Type': 'application/json' },
    body: JSON.stringify({ ttl: 6 * 3600 }),
  });
  try {
    let r = await req('generate-ice-servers');
    if (r.status === 404) r = await req('generate');
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const d = await r.json();
    const list = [].concat(d.iceServers || [])
      // 瀏覽器會擋 53 埠，拿掉避免拖慢連線
      .map((x) => ({ ...x, urls: [].concat(x.urls || []).filter((u) => !/:53(\?|$)/.test(u)) }))
      .filter((x) => x.urls.length);
    if (!list.length) throw new Error('回傳內容沒有可用的伺服器');
    iceCache = { servers: list, exp: Date.now() + 3 * 3600e3 };
    return list;
  } catch (e) {
    console.warn('取得 Cloudflare TURN 憑證失敗：', e.message);
    turnError = e.message;
    return STUN_ONLY;
  }
}
let turnError = '';
// 管理後台顯示：通話轉接有沒有設定、能不能用
async function turnStatus() {
  if (!TURN_KEY_ID || !TURN_TOKEN) return { state: 'off' };
  const list = await iceServers();
  return list === STUN_ONLY ? { state: 'error', error: turnError } : { state: 'ok' };
}
route('GET', '/api/ice', async () => ({ iceServers: await iceServers(), turn: !!(TURN_KEY_ID && TURN_TOKEN) }));


// ── AI 貼圖：把文字描述交給管理員設定的 AI 伺服器（LM Studio、Ollama 等 OpenAI 相容 API）
// 有設定「圖片模型」就請它直接產生圖片；否則請語言模型（例如 Gemma）畫一張 SVG 貼圖。
// 產生需要一段時間（Cloudflare 的請求最多等 100 秒），所以用「建立工作 → 前端輪詢結果」的方式。
const aiJobs = new Map();           // jobId → { userId, status, svg?, image?, error?, at }
const aiUsage = new Map();          // userId → 最近一小時的產生時間
const AI_PER_HOUR = 30, AI_TIMEOUT = 240e3;
const AI_STYLES = {
  cute: 'cute kawaii cartoon character, chunky rounded shapes, big expressive eyes',
  flat: 'clean flat icon style, simple geometric shapes, minimal details',
  doodle: 'playful hand-drawn doodle style, slightly wobbly thick lines',
};
const AI_SVG_SYSTEM = `You are an illustrator who draws chat stickers (like LINE stickers) as SVG code.
Rules:
- Reply with exactly one complete SVG document and nothing else: no explanation, no markdown fences.
- Start with <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">.
- Transparent background (no full-size background rectangle). One centered subject filling about 80% of the canvas.
- Bold dark outlines (stroke-width 8-14), flat bright colors, simple shapes (circle, ellipse, rect, path, polygon). No gradients, filters or <defs>.
- Show emotion clearly through the face and pose.
- Only add text if the user explicitly asks for words; then use <text> with font-family="sans-serif", large bold letters with a white stroke.
- Never use <image>, <script>, <foreignObject>, external links, fonts or CSS imports.
- Be compact so it draws fast: at most 40 elements, integer coordinates, short paths, no comments, no ids, no <g> unless needed.
- Draw back to front: body first, then face details, then text last.
- Do not think out loud. Start your reply immediately with <svg.`;

// 串流讀取語言模型的回覆：一邊收一邊記錄進度，讓前端看到 AI 畫到哪裡
async function aiStreamChat(body, onProgress) {
  const base = cfg.aiBaseUrl();
  if (!base) throw new Error('管理員還沒設定 AI 伺服器');
  let r;
  try {
    r = await fetch(base + '/chat/completions', { method: 'POST', headers: aiAuthHeaders(), body: JSON.stringify({ ...body, stream: true }), signal: AbortSignal.timeout(AI_TIMEOUT) });
  } catch (e) {
    if (e.name === 'TimeoutError') throw new Error('AI 伺服器太久沒有回應，請稍後再試');
    throw new Error('連不上 AI 伺服器，請確認 LM Studio 有開啟伺服器並允許區域網路連線');
  }
  if (!r.ok) {
    const text = await r.text().catch(() => '');
    let data = null; try { data = JSON.parse(text); } catch { /* ignore */ }
    throw new Error(`AI 伺服器回應錯誤（${r.status}）：${String(data?.error?.message || data?.error || text).slice(0, 200)}`);
  }
  // 伺服器不支援串流時，會直接回一整包 JSON
  if (!/event-stream/.test(r.headers.get('content-type') || '')) {
    const data = await r.json().catch(() => null);
    const msg = data?.choices?.[0]?.message || {};
    return { content: msg.content || '', reasoning: msg.reasoning_content || msg.reasoning || '' };
  }
  const out = { content: '', reasoning: '' };
  const dec = new TextDecoder();
  let buf = '';
  try {
    for await (const chunk of r.body) {
      buf += dec.decode(chunk, { stream: true });
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
        if (!line.startsWith('data:')) continue;
        const payload = line.slice(5).trim();
        if (payload === '[DONE]') continue;
        let d; try { d = JSON.parse(payload); } catch { continue; }
        const delta = d.choices?.[0]?.delta || {};
        if (delta.content) out.content += delta.content;
        if (delta.reasoning_content || delta.reasoning) out.reasoning += delta.reasoning_content || delta.reasoning;
      }
      onProgress(out);
    }
  } catch (e) {
    if (e.name === 'TimeoutError' || e.name === 'AbortError') throw new Error('AI 伺服器太久沒有回應，請稍後再試');
    throw e;
  }
  return out;
}

// 還沒寫完的 SVG：切到最後一個完整的標籤，補上還沒關閉的標籤，才能先畫出已完成的部分
function partialSvg(text) {
  const start = text.search(/<svg[\s>]/i);
  if (start < 0) return null;
  let s = text.slice(start);
  const lastGt = s.lastIndexOf('>');
  if (lastGt < 0) return null;
  s = s.slice(0, lastGt + 1);
  const stack = [];
  for (const m of s.matchAll(/<(\/?)([a-zA-Z][\w:-]*)[^>]*?(\/?)>/g)) {
    if (m[3]) continue;
    if (m[1]) { const k = stack.lastIndexOf(m[2]); if (k >= 0) stack.length = k; } else stack.push(m[2]);
  }
  if (!stack.length) return s;
  if (stack[stack.length - 1] === 'text') s = s.replace(/<text[^>]*>[^<]*$/, ''), stack.pop();
  return s + stack.reverse().map((t) => `</${t}>`).join('');
}

function aiAuthHeaders() {
  const key = process.env.AI_API_KEY;
  return { 'content-type': 'application/json', ...(key ? { authorization: 'Bearer ' + key } : {}) };
}
async function aiFetch(pathname, body, timeout = AI_TIMEOUT) {
  const base = cfg.aiBaseUrl();
  if (!base) throw new Error('管理員還沒設定 AI 伺服器');
  let r;
  try {
    r = await fetch(base + pathname, body === undefined ? { headers: aiAuthHeaders(), signal: AbortSignal.timeout(timeout) }
      : { method: 'POST', headers: aiAuthHeaders(), body: JSON.stringify(body), signal: AbortSignal.timeout(timeout) });
  } catch (e) {
    if (e.name === 'TimeoutError') throw new Error('AI 伺服器太久沒有回應，請稍後再試');
    throw new Error('連不上 AI 伺服器，請確認 LM Studio 有開啟伺服器並允許區域網路連線');
  }
  const text = await r.text();
  let data = null;
  try { data = JSON.parse(text); } catch { /* 不是 JSON */ }
  if (!r.ok) throw new Error(`AI 伺服器回應錯誤（${r.status}）：${String(data?.error?.message || data?.error || text).slice(0, 200)}`);
  return data;
}

// 只留下第一個 <svg>…</svg>，並移除任何可能執行或對外連線的東西
function cleanSvg(raw) {
  let s = String(raw || '').replace(/<think>[\s\S]*?<\/think>/gi, '');
  const m = /<svg[\s\S]*?<\/svg>/i.exec(s);
  if (!m) return null;
  s = m[0]
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|foreignObject|iframe|object|embed|audio|video|image|use|style)\b[\s\S]*?(<\/\1\s*>|\/>)/gi, '')
    .replace(/<(script|foreignObject|iframe|object|embed|audio|video|image|use|style)\b[^>]*>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/\s(?:xlink:)?href\s*=\s*("(?!#)[^"]*"|'(?!#)[^']*')/gi, '')
    .replace(/url\(\s*(['"]?)(?!#)[^)]*\)/gi, 'none')
    .replace(/@import[^;]*;?/gi, '');
  if (!/xmlns=/.test(s.slice(0, 300))) s = s.replace(/<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  if (!/viewBox=/i.test(s.slice(0, 400))) s = s.replace(/<svg/i, '<svg viewBox="0 0 512 512"');
  s = s.replace(/<svg([^>]*)>/i, (all, attrs) => '<svg' + attrs.replace(/\s(width|height)\s*=\s*("[^"]*"|'[^']*'|\S+)/gi, '') + ' width="512" height="512">');
  return s.length > 200000 ? null : s;
}

async function runAiJob(job, prompt, style) {
  try {
    const desc = `${prompt}\nStyle: ${AI_STYLES[style] || AI_STYLES.cute}.`;
    if (cfg.aiImageModel()) {
      // 圖片模型：伺服器不支援出圖（例如 LM Studio）或沒回傳圖片時，改用語言模型畫 SVG
      try {
        const data = await aiFetch('/images/generations', {
          model: cfg.aiImageModel(), n: 1, size: '512x512', response_format: 'b64_json',
          prompt: `A single chat sticker on a plain white background: ${desc} Bold outlines, flat colors, centered, no text unless asked.`,
        });
        const b64 = data?.data?.[0]?.b64_json;
        if (b64 && b64.length < 15e6 && /^[A-Za-z0-9+/=\s]+$/.test(b64)) {
          job.image = 'data:image/png;base64,' + b64;
          job.status = 'done';
          return;
        }
      } catch (e) { console.warn('AI 圖片模型失敗，改用語言模型：', e.message); }
    }
    const model = cfg.aiModel() || cfg.aiImageModel();
    if (!model) throw new Error('管理員還沒設定 AI 模型');
    let svg = null;
    // 語言模型偶爾會畫壞，最多試兩次
    for (let i = 0; i < 2 && !svg; i++) {
      let lastPreview = 0;
      const out = await aiStreamChat({
        model, temperature: 0.7, max_tokens: 6000,
        messages: [{ role: 'system', content: AI_SVG_SYSTEM }, { role: 'user', content: `Draw this sticker: ${desc}` }],
      }, (o) => {
        job.thinking = o.reasoning.length; job.chars = o.content.length;
        // 每秒更新一次預覽
        if (Date.now() - lastPreview > 1000) { lastPreview = Date.now(); const p = cleanSvg(partialSvg(o.content) || ''); if (p) job.partial = p; }
      });
      svg = cleanSvg(out.content) || cleanSvg(out.reasoning);
    }
    job.partial = null;
    if (!svg) throw new Error('AI 這次沒有畫出圖，換個描述再試一次');
    job.svg = svg;
    job.status = 'done';
  } catch (e) {
    job.status = 'error'; job.error = e.message;
  }
}

route('POST', '/api/ai/sticker', ({ user, body }) => {
  const prompt = String(body.prompt || '').replace(/\s+/g, ' ').trim().slice(0, 300);
  if (!prompt) fail(400, '請輸入貼圖描述');
  if (!cfg.aiBaseUrl() || !(cfg.aiModel() || cfg.aiImageModel())) fail(400, '管理員還沒設定 AI 伺服器');
  for (const j of aiJobs.values()) if (j.userId === user.id && j.status === 'running') fail(429, '上一張還在產生中，請稍候');
  const hour = (aiUsage.get(user.id) || []).filter((t) => Date.now() - t < 3600e3);
  if (hour.length >= AI_PER_HOUR) fail(429, '這一小時產生太多次了，請稍後再試');
  hour.push(Date.now()); aiUsage.set(user.id, hour);
  for (const [id, j] of aiJobs) if (Date.now() - j.at > 30 * 60e3) aiJobs.delete(id);
  const id = crypto.randomBytes(12).toString('hex');
  const job = { userId: user.id, status: 'running', at: Date.now() };
  aiJobs.set(id, job);
  runAiJob(job, prompt, String(body.style || 'cute'));
  return { id };
});
route('GET', '/api/ai/sticker/:id', ({ user, params }) => {
  const job = aiJobs.get(params.id);
  if (!job || job.userId !== user.id) fail(404, '找不到這個工作');
  return { status: job.status, svg: job.svg, image: job.image, error: job.error, partial: job.status === 'running' ? job.partial : undefined, chars: job.chars || 0, thinking: job.thinking || 0 };
});
// 管理後台：測試 AI 伺服器並列出可用的模型
route('POST', '/api/admin/ai/test', async ({ user }) => {
  requireAdmin(user);
  const data = await aiFetch('/models', undefined, 10000).catch((e) => fail(400, e.message));
  const models = (data?.data || []).map((m) => m.id).filter(Boolean).slice(0, 100);
  // LM Studio 沒開「即時載入」時 /v1/models 只列已載入的模型；改問它自己的 API 有哪些已下載的
  let downloaded = [];
  if (!models.length) {
    try {
      const r = await fetch(cfg.aiBaseUrl().replace(/\/v1$/, '') + '/api/v0/models', { headers: aiAuthHeaders(), signal: AbortSignal.timeout(10000) });
      const d = await r.json();
      downloaded = (d?.data || []).filter((m) => m.type !== 'embeddings').map((m) => m.id).filter(Boolean).slice(0, 100);
    } catch { /* 不是 LM Studio，或版本太舊 */ }
  }
  return { models, downloaded };
});

const calls = new Map();      // callId → 通話狀態
const userCall = new Map();   // userId → 正在進行／響鈴中的 callId
const RING_MS = 45000;        // 響鈴多久沒接就算未接
const REJOIN_MS = 20000;      // 通話中網路斷線，等多久重新連上
const CALL_STATUS = { ended: 1, missed: 1, rejected: 1, cancelled: 1, busy: 1, failed: 1 };

function callPreview(text, en = false) {
  let d = {};
  try { d = JSON.parse(text); } catch { /* ignore */ }
  const dur = `${Math.floor((d.duration || 0) / 60)}:${String((d.duration || 0) % 60).padStart(2, '0')}`;
  if (en) return d.status === 'ended' ? `${d.video ? '🎥 Video' : '📞 Voice'} call ${dur}` : `${d.video ? '🎥 Missed video' : '📞 Missed voice'} call`;
  const kind = d.video ? '視訊' : '語音';
  if (d.status === 'ended') return `${d.video ? '🎥' : '📞'} ${kind}通話 ${Math.floor((d.duration || 0) / 60)}:${String((d.duration || 0) % 60).padStart(2, '0')}`;
  return `${d.video ? '🎥' : '📞'} 未接${kind}來電`;
}
function sendToWs(ws, obj) { if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(obj)); }
function callOf(uid, d) {
  const c = calls.get(String(d.callId || ''));
  return c && (c.caller === uid || c.callee === uid) ? c : null;
}
function boundWs(c, uid) { return uid === c.caller ? c.callerWs : c.calleeWs; }

function finishCall(c, status) {
  if (!calls.has(c.id)) return;
  calls.delete(c.id);
  clearTimeout(c.ringTimer); clearTimeout(c.graceTimer);
  if (userCall.get(c.caller) === c.id) userCall.delete(c.caller);
  if (userCall.get(c.callee) === c.id) userCall.delete(c.callee);
  // 接了但一直沒連上（網路擋住）記成「通話失敗」，不要顯示成 0:00 的通話
  const final = c.connectedAt ? 'ended' : c.answeredAt ? 'failed' : status;
  const ev = { type: 'call_end', callId: c.id, status: final };
  sendToUser(c.caller, ev); sendToUser(c.callee, ev);
  const duration = c.connectedAt ? Math.round((Date.now() - c.connectedAt) / 1000) : 0;
  // 方便從 NAS 的容器日誌判斷通話卡在哪一步：有沒有響鈴、有沒有接、有沒有連上
  console.log(`通話紀錄：${c.video ? '視訊' : '語音'} ${status} → ${final}｜接聽 ${c.answeredAt ? '是' : '否'}｜連上 ${c.connectedAt ? '是' : '否'}｜通話 ${duration} 秒｜轉送 SDP ${c.sig?.sdp || 0}、候選 ${c.sig?.ice || 0}${c.sig?.dropped.length ? '｜丟棄：' + c.sig.dropped.join('、') : ''}${c.stats ? '｜品質 ' + Object.entries(c.stats).map(([k, v]) => k + ' ' + v).join('；') : ''}`);
  const missed = final === 'missed' || final === 'cancelled' || final === 'busy';
  // 聊天室留一筆通話紀錄；未接來電才推播通知，其他情況直接標為已讀
  const msg = postMessage(c.chatId, c.caller, 'call', JSON.stringify({ video: c.video, status: final, duration }), null, null, { push: missed });
  if (!missed) {
    q('UPDATE chat_members SET last_read_id = ? WHERE chat_id = ? AND user_id = ? AND last_read_id < ?').run(msg.id, c.chatId, c.callee, msg.id);
    broadcastChat(c.chatId, { type: 'read', chatId: c.chatId, userId: c.callee, lastReadId: msg.id });
  }
}

function pushCall(c) {
  try {
    const caller = getUser(c.caller);
    const nick = q('SELECT nickname FROM contacts WHERE owner_id = ? AND contact_id = ?').get(c.callee, c.caller)?.nickname;
    const payload = {
      title: nick || caller.display_name,
      body: isEn(c.callee) ? (c.video ? '🎥 Incoming video call — tap to answer' : '📞 Incoming voice call — tap to answer') : (c.video ? '🎥 視訊來電，點一下接聽' : '📞 語音來電，點一下接聽'),
      icon: caller.avatar || '/icon-192.png', chatId: c.chatId, tag: 'call-' + c.id, call: true,
    };
    for (const sub of q('SELECT * FROM push_subs WHERE user_id = ?').all(c.callee)) sendPush(sub, payload).catch(() => {});
    if (apns.enabled) for (const dev of q('SELECT * FROM apns_tokens WHERE user_id = ?').all(c.callee)) sendApns(dev, payload).catch(() => {});
    if (fcm.enabled) for (const dev of q('SELECT * FROM fcm_tokens WHERE user_id = ?').all(c.callee)) sendFcm(dev, payload).catch(() => {});
  } catch (e) { console.error(e); }
}
const inviteEvent = (c) => ({ type: 'call_invite', callId: c.id, chatId: c.chatId, from: c.caller, video: c.video });

Object.assign(wsHandlers, {
  call_invite(uid, d, ws) {
    const chatId = Number(d.chatId);
    const fail2 = (message) => sendToWs(ws, { type: 'call_error', ref: d.ref, message });
    if (!isMember(uid, chatId)) return fail2('找不到聊天室');
    if (q('SELECT type FROM chats WHERE id = ?').get(chatId)?.type !== 'direct') return fail2('目前只支援一對一通話');
    const peer = memberIds(chatId).find((id) => id !== uid);
    if (!peer) return fail2('對方已刪除帳號，無法通話');
    if (hasBlocked(uid, peer) || hasBlocked(peer, uid)) return fail2('目前無法撥打給對方');
    if (userCall.has(uid)) return fail2('你已經在通話中');
    const c = { id: crypto.randomBytes(9).toString('hex'), chatId, caller: uid, callee: peer, video: !!d.video, callerWs: ws, calleeWs: null, createdAt: Date.now() };
    calls.set(c.id, c); userCall.set(uid, c.id);
    sendToWs(ws, { type: 'call_created', callId: c.id, ref: d.ref });
    if (userCall.has(peer)) return finishCall(c, 'busy');
    userCall.set(peer, c.id);
    sendToUser(peer, inviteEvent(c));
    c.ringTimer = setTimeout(() => finishCall(c, 'missed'), RING_MS);
    setImmediate(() => pushCall(c));
  },
  call_accept(uid, d, ws) {
    const c = callOf(uid, d);
    if (!c || uid !== c.callee || c.answeredAt) return;
    c.answeredAt = Date.now(); c.calleeWs = ws;
    clearTimeout(c.ringTimer);
    sendToWs(c.callerWs, { type: 'call_accepted', callId: c.id });
    // 同一個帳號的其他裝置停止響鈴
    for (const other of online.get(uid) || []) if (other !== ws) sendToWs(other, { type: 'call_taken', callId: c.id });
  },
  call_reject(uid, d) {
    const c = callOf(uid, d);
    if (c && uid === c.callee && !c.answeredAt) finishCall(c, 'rejected');
  },
  call_hangup(uid, d) {
    const c = callOf(uid, d);
    if (!c) return;
    finishCall(c, c.answeredAt ? 'ended' : uid === c.caller ? 'cancelled' : 'rejected');
  },
  call_failed(uid, d) {
    const c = callOf(uid, d);
    if (d.diag) console.log('通話失敗診斷：' + String(d.diag).replace(/[\r\n]/g, ' ').slice(0, 300));
    if (c) finishCall(c, 'failed');
  },
  // 通話品質（前端每 15 秒回報一次），只留最新一筆，寫進通話紀錄的日誌
  call_stats(uid, d) {
    const c = callOf(uid, d);
    const x = d.stats;
    if (!c || !x || typeof x !== 'object') return;
    const num = (v) => (Number.isFinite(Number(v)) ? Math.round(Number(v) * 10) / 10 : '?');
    const pathName = String(x.path || '?').replace(/[^a-z?-]/gi, '').slice(0, 20);
    (c.stats ||= {})[uid === c.caller ? '撥出方' : '接聽方'] = `${pathName} 延遲${num(x.rtt)}ms 掉包${num(x.loss)}% 抖動${num(x.jitter)}ms 緩衝${num(x.buffer)}ms`;
  },
  call_connected(uid, d) {
    const c = callOf(uid, d);
    if (c && c.answeredAt && !c.connectedAt) c.connectedAt = Date.now();
  },
  call_signal(uid, d, ws) {
    const c = callOf(uid, d);
    if (!c) return;
    const sig = (c.sig ||= { sdp: 0, ice: 0, dropped: [] });
    const drop = (why) => { if (sig.dropped.length < 5) sig.dropped.push(why); };
    if (!c.answeredAt) return drop('未接聽');
    if (boundWs(c, uid) !== ws) return drop(uid === c.caller ? '撥出方連線不符' : '接聽方連線不符');
    const data = d.data;
    if (!data || typeof data !== 'object') return drop('格式');
    const size = JSON.stringify(data).length;
    if (size > 60000) return drop('太大 ' + size);
    const peer = uid === c.caller ? c.callee : c.caller;
    const target = boundWs(c, peer);
    if (!target || target.readyState !== WebSocket.OPEN) return drop('對方連線已斷');
    if (data.sdp) sig.sdp++; else sig.ice++;
    sendToWs(target, { type: 'call_signal', callId: c.id, data });
  },
  // 通話中網路斷線又連上：把新的連線綁回這通電話
  call_rejoin(uid, d, ws) {
    const c = callOf(uid, d);
    if (!c) return sendToWs(ws, { type: 'call_end', callId: String(d.callId || ''), status: 'ended' });
    if (uid === c.caller) c.callerWs = ws; else if (c.answeredAt) c.calleeWs = ws; else return;
    clearTimeout(c.graceTimer); c.graceTimer = null;
    const peer = uid === c.caller ? c.callee : c.caller;
    sendToWs(boundWs(c, peer), { type: 'call_peer_back', callId: c.id });
  },
});
function callOnConnect(uid, ws) {
  const c = calls.get(userCall.get(uid));
  if (c && c.callee === uid && !c.answeredAt) sendToWs(ws, inviteEvent(c));
}
function callOnSocketClose(uid, ws) {
  const c = calls.get(userCall.get(uid));
  if (!c || boundWs(c, uid) !== ws) return;
  if (uid === c.caller) c.callerWs = null; else c.calleeWs = null;
  const peer = uid === c.caller ? c.callee : c.caller;
  sendToWs(boundWs(c, peer), { type: 'call_peer_away', callId: c.id });
  clearTimeout(c.graceTimer);
  c.graceTimer = setTimeout(() => finishCall(c, c.answeredAt ? 'ended' : 'cancelled'), REJOIN_MS);
}

wss.on('connection', (ws, req) => {
  const token = new URL(req.url, 'http://localhost').searchParams.get('token') || '';
  const s = q('SELECT user_id FROM sessions WHERE token = ?').get(token);
  if (!s) return ws.close(4001, 'unauthorized');
  const uid = s.user_id;
  if (getUser(uid)?.banned) return ws.close(4003, 'banned');
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });
  const first = !online.has(uid);
  if (first) online.set(uid, new Set());
  online.get(uid).add(ws);
  if (first) setPresence(uid, true);
  callOnConnect(uid, ws);

  ws.on('message', (raw) => {
    let d;
    try { d = JSON.parse(raw); } catch { return; }
    const fn = wsHandlers[d && d.type];
    if (!fn) return;
    try { fn(uid, d, ws); } catch (e) { console.error(e); ws.send(JSON.stringify({ type: 'error', message: '操作失敗' })); }
  });
  ws.on('close', () => {
    const set = online.get(uid);
    if (!set) return;
    set.delete(ws);
    if (set.size === 0) { online.delete(uid); setPresence(uid, false); }
    callOnSocketClose(uid, ws);
  });
});

const heartbeat = setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.isAlive) { ws.terminate(); continue; }
    ws.isAlive = false; ws.ping();
  }
}, 30000);
wss.on('close', () => clearInterval(heartbeat));

server.listen(PORT, () => {
  console.log(`✅ ${SERVER_NAME} 已啟動：http://localhost:${PORT}`);
  console.log(`   資料目錄：${DATA_DIR}`);
  if (INVITE_CODE) console.log('   註冊需要邀請碼');
  if (!ALLOW_REGISTER) console.log('   已關閉公開註冊');
  console.log(apns.enabled ? `   Apple 推播（APNs）已啟用：${apns.bundleId}` : '   Apple 推播（APNs）未設定，iOS App 收不到推播');
  console.log(fcm.enabled ? `   Android 推播（FCM）已啟用：${fcm.projectId}` : '   Android 推播（FCM）未設定，Android App 收不到推播');
  console.log(TURN_KEY_ID && TURN_TOKEN ? '   通話轉接（Cloudflare TURN）已啟用' : '   通話轉接（TURN）未設定：多數網路可以通話，部分行動網路可能連不上');
});
