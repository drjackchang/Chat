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
const linkPreview = require('./linkpreview');
const createEvents = require('./events');
const createStorage = require('./storage');

// ───────────────────────── 設定 ─────────────────────────
const PORT = Number(process.env.PORT) || 3000;
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(__dirname, 'data'));
const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
const PUBLIC_DIR = path.join(__dirname, 'public');
const MAX_UPLOAD = (Number(process.env.MAX_UPLOAD_MB) || 50) * 1024 * 1024;
const MAX_VIDEO = Math.max(MAX_UPLOAD, (Number(process.env.MAX_VIDEO_MB) || 500) * 1024 * 1024); // 相簿影片（分段上傳）
const MAX_REGISTER = Number(process.env.MAX_REGISTER_PER_HOUR) || 20; // 同一個網路每小時最多註冊幾個帳號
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
-- iOS 來電（PushKit VoIP 推播 + CallKit 來電畫面）專用的 token，和一般 APNs token 不同。
-- apns_token 是同一台 iPhone 的一般推播 token：這台改跳系統來電畫面，就不再送「點一下接聽」的通知
CREATE TABLE IF NOT EXISTS voip_tokens (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  apns_token TEXT,
  env TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_voip_user ON voip_tokens(user_id);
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
-- 相簿：每個聊天室可以有多本相簿；項目存一份附件資料，聊天裡的訊息收回後相簿裡的照片還在
CREATE TABLE IF NOT EXISTS albums (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  chat_id INTEGER NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  created_by INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_albums_chat ON albums(chat_id);
CREATE TABLE IF NOT EXISTS album_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  album_id INTEGER NOT NULL REFERENCES albums(id) ON DELETE CASCADE,
  type TEXT NOT NULL,            -- image | video
  attachment TEXT NOT NULL,
  url TEXT NOT NULL,
  message_id INTEGER,
  added_by INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_album_items ON album_items(album_id, id);
-- @ 提及：user_id 0 代表「所有人」（只限這個群組的成員）
CREATE TABLE IF NOT EXISTS message_mentions (
  message_id INTEGER NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  chat_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  PRIMARY KEY (message_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_mentions_user ON message_mentions(chat_id, user_id, message_id);
-- # 標籤：訊息裡打的 #標籤（inline = 1），或之後由聊天室成員幫訊息加上的標籤
CREATE TABLE IF NOT EXISTS message_tags (
  message_id INTEGER NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  chat_id INTEGER NOT NULL,
  tag TEXT NOT NULL,
  added_by INTEGER,
  inline INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (message_id, tag)
);
CREATE INDEX IF NOT EXISTS idx_tags_chat ON message_tags(chat_id, tag);
CREATE INDEX IF NOT EXISTS idx_tags_tag ON message_tags(tag);
CREATE TABLE IF NOT EXISTS link_previews (url TEXT PRIMARY KEY, data TEXT, fetched_at INTEGER NOT NULL);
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
  // 「我的 QR code」：掃了就直接成為好友，所以 token 要夠長、可以重設（重設後舊的 QR code 失效）
  if (!cols.has('qr_token')) db.exec('ALTER TABLE users ADD COLUMN qr_token TEXT');
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_users_qr_token ON users(qr_token)');
  // 密碼鎖：每個帳號一組 6 位數解鎖密碼（只存雜湊）；locked 是「我把這個聊天室上鎖」，只影響自己
  if (!cols.has('lock_hash')) db.exec('ALTER TABLE users ADD COLUMN lock_hash TEXT');
  if (!cols.has('lock_salt')) db.exec('ALTER TABLE users ADD COLUMN lock_salt TEXT');
  const cmCols = new Set(db.prepare('PRAGMA table_info(chat_members)').all().map((c) => c.name));
  if (!cmCols.has('locked')) db.exec('ALTER TABLE chat_members ADD COLUMN locked INTEGER NOT NULL DEFAULT 0');
  // Android App 有原生來電畫面（全螢幕、響鈴、接聽／拒接）的版本：來電改送 data 推播給它自己顯示
  const fcmCols = new Set(db.prepare('PRAGMA table_info(fcm_tokens)').all().map((c) => c.name));
  if (!fcmCols.has('call_ui')) db.exec('ALTER TABLE fcm_tokens ADD COLUMN call_ui INTEGER NOT NULL DEFAULT 0');
  const voipCols = new Set(db.prepare('PRAGMA table_info(voip_tokens)').all().map((c) => c.name));
  if (!voipCols.has('apns_token')) db.exec('ALTER TABLE voip_tokens ADD COLUMN apns_token TEXT');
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
// ── 好友改成雙向、要對方同意：friends 一律成對存（A→B 和 B→A），邀請放在 friend_requests。
//    第一次升級時，互相加過的保留為好友；只有一方加的改成「等對方同意」的邀請。
if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'friend_requests'").get()) {
  db.exec(`CREATE TABLE friend_requests (
    from_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    to_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (from_id, to_id)
  );
  CREATE INDEX idx_friend_requests_to ON friend_requests(to_id);
  INSERT INTO friend_requests (from_id, to_id, created_at)
    SELECT f.user_id, f.friend_id, f.created_at FROM friends f
    WHERE NOT EXISTS (SELECT 1 FROM friends r WHERE r.user_id = f.friend_id AND r.friend_id = f.user_id);
  DELETE FROM friends WHERE NOT EXISTS (SELECT 1 FROM friends r WHERE r.user_id = friends.friend_id AND r.friend_id = friends.user_id);`);
  const n = db.prepare('SELECT COUNT(*) AS n FROM friend_requests').get().n;
  if (n) console.log(`好友改為需要對方同意：${n} 筆單方面的好友已轉成好友邀請`);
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
const selfUser = (u) => u && { ...publicUser(u), role: u.role || 'user', lang: u.lang || 'zh', hasPasscode: !!u.lock_hash };
const isAdmin = (u) => u?.role === 'admin';
function requireAdmin(u) { if (!isAdmin(u)) fail(403, '需要管理員權限'); }

// ── 封鎖
const hasBlocked = (a, b) => !!q('SELECT 1 FROM blocks WHERE user_id = ? AND blocked_id = ?').get(a, b);
const blockedEither = (a, b) => hasBlocked(a, b) || hasBlocked(b, a);
const areFriends = (a, b) => !!db.prepare('SELECT 1 FROM friends WHERE user_id = ? AND friend_id = ?').get(a, b);
// 解除好友關係與雙方之間的邀請（刪除好友、封鎖時用）
function unfriend(a, b) {
  db.prepare('DELETE FROM friends WHERE (user_id = ? AND friend_id = ?) OR (user_id = ? AND friend_id = ?)').run(a, b, b, a);
  db.prepare('DELETE FROM friend_requests WHERE (from_id = ? AND to_id = ?) OR (from_id = ? AND to_id = ?)').run(a, b, b, a);
}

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
    ...msgExtras(m),
  };
}
// 訊息上的 @ 提及與 # 標籤
function msgExtras(m) {
  if (m.deleted || m.type === 'system') return {};
  const out = {};
  const men = q('SELECT user_id FROM message_mentions WHERE message_id = ?').all(m.id).map((r) => r.user_id);
  if (men.length) { out.mentions = men.filter((x) => x); if (men.includes(0)) out.mentionAll = true; }
  const tags = q('SELECT tag, added_by, inline FROM message_tags WHERE message_id = ? ORDER BY created_at, tag').all(m.id);
  if (tags.length) out.tags = tags.map((t) => ({ tag: t.tag, by: t.added_by, inline: !!t.inline }));
  return out;
}
// #標籤：字母、數字、底線（中文也可以），最多 30 字；網址裡的 # 不算
const TAG_RE = /(^|[^\p{L}\p{N}_&#/])#([\p{L}\p{N}_]{1,30})/gu;
function cleanTag(raw) {
  const t = String(raw || '').trim().replace(/^#+/, '').toLowerCase();
  return /^[\p{L}\p{N}_]{1,30}$/u.test(t) ? t : null;
}
function inlineTags(text) {
  const out = new Set();
  for (const m of String(text || '').matchAll(TAG_RE)) { const t = cleanTag(m[2]); if (t) out.add(t); if (out.size >= 10) break; }
  return [...out];
}
function setInlineTags(messageId, chatId, uid, text) {
  q('DELETE FROM message_tags WHERE message_id = ? AND inline = 1').run(messageId);
  const ins = q('INSERT OR IGNORE INTO message_tags (message_id, chat_id, tag, added_by, inline, created_at) VALUES (?, ?, ?, ?, 1, ?)');
  for (const t of inlineTags(text)) ins.run(messageId, chatId, t, uid, now());
}
function clearMsgMarks(messageId) {
  q('DELETE FROM message_tags WHERE message_id = ?').run(messageId);
  q('DELETE FROM message_mentions WHERE message_id = ?').run(messageId);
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
    pinned: !!me.pinned, muted: !!me.muted, locked: !!me.locked, unread,
    mentionId: q(`SELECT MIN(mm.message_id) AS id FROM message_mentions mm JOIN messages msg ON msg.id = mm.message_id
                  WHERE mm.chat_id = ? AND mm.message_id > ? AND mm.user_id IN (0, ?) AND msg.sender_id != ? AND msg.deleted = 0`)
      .get(chatId, me.last_read_id, userId, userId).id || null,
    peerGone: c.type === 'direct' && members.length < 2,
    lastMessage: last ? formatMsg(last) : null,
    pinnedMessage: c.pinned_message_id ? getMsg(c.pinned_message_id) : null,
    event: c.type === 'group' ? events.summary(c.id, userId) : undefined,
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
  if (senderId && (opts.mentions?.length || opts.mentionAll)) {
    const ins = q('INSERT OR IGNORE INTO message_mentions (message_id, chat_id, user_id) VALUES (?, ?, ?)');
    if (opts.mentionAll) ins.run(id, chatId, 0);
    for (const u of opts.mentions || []) ins.run(id, chatId, u);
  }
  if (senderId && type === 'text') setInlineTags(id, chatId, senderId, text);
  const msg = getMsg(id);
  broadcastChat(chatId, opts.cid ? { type: 'message', message: msg, cid: opts.cid } : { type: 'message', message: msg });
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
  name: SERVER_NAME, allowRegister: cfg.allowRegister(), requireInvite: !!cfg.inviteCode(), maxUploadMB: MAX_UPLOAD / 1048576, maxVideoMB: MAX_VIDEO / 1048576,
  operatorName: cfg.operatorName(), contactEmail: cfg.contactEmail(), apns: apns.enabled, fcm: fcm.enabled,
  version: getAppVersion(),
}), { auth: false });

route('POST', '/api/register', ({ req, body }) => {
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
  // 空間上限是每個帳號算的，所以也要擋大量註冊
  const from = 'register:' + clientIp(req), made = tries.get(from);
  if (made && made.until > now() && made.n >= MAX_REGISTER) fail(429, '這個網路註冊了太多帳號，請晚點再試');
  countTry(from, 3600e3);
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

// 登入次數限制：同一個網路對同一個帳號錯 8 次、或總共錯 40 次，就要等 15 分鐘。
// 不會單看帳號就鎖，不然別人可以故意輸錯讓你登不進去。次數只放在記憶體，不寫進資料庫
const tries = new Map(); // key → { n, until }
const TRY_MS = 15 * 60e3;
setInterval(() => { for (const [k, v] of tries) if (v.until < now()) tries.delete(k); }, 60e3).unref();
// 從 Cloudflare Tunnel 進來時，連線位址都是 tunnel 自己，真正的來源在這個標頭
const clientIp = (req) => String(req.headers['cf-connecting-ip'] || req.socket.remoteAddress || '').slice(0, 64);
function countTry(key, ms = TRY_MS) {
  const v = tries.get(key);
  if (v && v.until > now()) v.n++; else tries.set(key, { n: 1, until: now() + ms });
}
function limitTry(key, max) {
  const v = tries.get(key);
  if (v && v.until > now() && v.n >= max) fail(429, `錯誤次數太多，請 ${Math.ceil((v.until - now()) / 60e3)} 分鐘後再試`);
}
function checkLogin(req, body) {
  const name = String(body.username || '').trim().slice(0, 50), ip = clientIp(req), one = `login:${ip}:${name.toLowerCase()}`;
  limitTry(one, 8); limitTry('login:' + ip, 40);
  const u = q('SELECT * FROM users WHERE username = ?').get(name);
  if (!u || !verifyPw(String(body.password || ''), u.salt, u.pw_hash)) { countTry(one); countTry('login:' + ip); fail(401, '帳號或密碼錯誤'); }
  tries.delete(one);
  return u;
}
route('POST', '/api/login', ({ req, body }) => {
  const u = checkLogin(req, body);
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
  const outSet = new Set(q('SELECT to_id FROM friend_requests WHERE from_id = ?').all(user.id).map((r) => r.to_id));
  const inSet = new Set(q('SELECT from_id FROM friend_requests WHERE to_id = ?').all(user.id).map((r) => r.from_id));
  return { users: rows.map((u) => ({ ...publicUser(u), isFriend: friendSet.has(u.id),
    friendStatus: friendSet.has(u.id) ? 'friends' : outSet.has(u.id) ? 'outgoing' : inSet.has(u.id) ? 'incoming' : null })) };
});

route('GET', '/api/friends', ({ user }) => ({
  friends: q(`SELECT u.* FROM friends f JOIN users u ON u.id = f.friend_id WHERE f.user_id = ?
              ORDER BY u.display_name COLLATE NOCASE`).all(user.id).map(publicUser),
}));

// 好友邀請：對方同意才成為好友。對方也邀請過我的話，直接成為好友。
function makeFriends(a, b) {
  const t = now();
  q('INSERT OR IGNORE INTO friends (user_id, friend_id, created_at) VALUES (?, ?, ?)').run(a, b, t);
  q('INSERT OR IGNORE INTO friends (user_id, friend_id, created_at) VALUES (?, ?, ?)').run(b, a, t);
  q('DELETE FROM friend_requests WHERE (from_id = ? AND to_id = ?) OR (from_id = ? AND to_id = ?)').run(a, b, b, a);
  for (const id of [a, b]) sendToUser(id, { type: 'friends' });
}
// 送一則通知到這個人的所有裝置（網頁、iPhone、Android）
// hidden：設定「隱藏內容」的裝置改送這一份
function pushToUser(uid, payload, hidden = payload) {
  const of = (dev) => dev.preview ? payload : hidden;
  for (const sub of q('SELECT * FROM push_subs WHERE user_id = ?').all(uid)) sendPush(sub, of(sub)).catch(() => {});
  if (apns.enabled) for (const dev of q('SELECT * FROM apns_tokens WHERE user_id = ?').all(uid)) sendApns(dev, of(dev)).catch(() => {});
  if (fcm.enabled) for (const dev of q('SELECT * FROM fcm_tokens WHERE user_id = ?').all(uid)) sendFcm(dev, of(dev)).catch(() => {});
}
// 好友通知：request 有人想加你、accepted 對方同意了你的邀請、qr 有人掃描你的 QR code。點通知會打開「人脈」頁
const FRIEND_PUSH = {
  request: ['想加你為好友', 'sent you a friend request'],
  accepted: ['同意了你的好友邀請，現在可以聊天了', 'accepted your friend request. You can chat now.'],
  qr: ['掃描你的 QR code，和你成為好友了', 'added you as a friend with your QR code'],
};
function pushFriend(kind, from, toId) {
  try {
    const nick = q('SELECT nickname FROM contacts WHERE owner_id = ? AND contact_id = ?').get(toId, from.id)?.nickname;
    pushToUser(toId, { title: nick || from.display_name, body: FRIEND_PUSH[kind][isEn(toId) ? 1 : 0], icon: from.avatar || '/icon-192.png', tag: 'friend-' + from.id, badge: unreadTotal(toId), open: 'friends' });
  } catch (e) { console.error(e); }
}
// user 同意了 from 的邀請：通知當初送出邀請的人
function friendAccepted(user, from) {
  sendToUser(from.id, { type: 'friends', accepted: publicUser(user) });
  pushFriend('accepted', user, from.id);
}
const requestUsers = (sql, uid) => q(sql).all(uid).map((u) => ({ ...publicUser(u), requestedAt: u.requested_at }));
route('GET', '/api/friends/requests', ({ user }) => ({
  incoming: requestUsers(`SELECT u.*, r.created_at AS requested_at FROM friend_requests r JOIN users u ON u.id = r.from_id
    WHERE r.to_id = ? AND u.banned = 0 ORDER BY r.created_at DESC`, user.id),
  outgoing: requestUsers(`SELECT u.*, r.created_at AS requested_at FROM friend_requests r JOIN users u ON u.id = r.to_id
    WHERE r.from_id = ? ORDER BY r.created_at DESC`, user.id),
}));
route('POST', '/api/friends', ({ user, body }) => {
  const target = getUser(body.userId);
  if (!target || target.id === user.id || target.banned) fail(400, '無效的使用者');
  if (areFriends(user.id, target.id)) return { status: 'friends', friend: publicUser(target) };
  if (blockedEither(user.id, target.id)) fail(403, '無法加這位使用者為好友');
  if (q('SELECT 1 FROM friend_requests WHERE from_id = ? AND to_id = ?').get(target.id, user.id)) {
    makeFriends(user.id, target.id);
    friendAccepted(user, target);
    return { status: 'friends', friend: publicUser(target) };
  }
  const recent = q('SELECT COUNT(*) AS n FROM friend_requests WHERE from_id = ? AND created_at > ?').get(user.id, now() - 86400e3).n;
  if (recent >= 50) fail(429, '今天送出的好友邀請太多了，請明天再試');
  const fresh = q('INSERT OR IGNORE INTO friend_requests (from_id, to_id, created_at) VALUES (?, ?, ?)').run(user.id, target.id, now()).changes;
  if (fresh) {
    sendToUser(target.id, { type: 'friends', request: publicUser(user) });
    pushFriend('request', user, target.id);
  }
  sendToUser(user.id, { type: 'friends' });
  return { status: 'outgoing', friend: publicUser(target) };
});
// ── QR code 加好友：掃描對方「我的 QR code」就直接成為好友，不必等對方同意
// （對方當面出示 QR code 就等於同意了；用 ID 搜尋加好友仍然要對方按同意）
const newQrToken = () => crypto.randomBytes(18).toString('base64url');
function qrTokenOf(user) {
  if (user.qr_token) return user.qr_token;
  const token = newQrToken();
  q('UPDATE users SET qr_token = ? WHERE id = ?').run(token, user.id);
  return token;
}
route('GET', '/api/me/qr', ({ user }) => ({ token: qrTokenOf(user) }));
route('POST', '/api/me/qr/reset', ({ user }) => {
  const token = newQrToken();
  q('UPDATE users SET qr_token = ? WHERE id = ?').run(token, user.id);
  return { token };
});
const qrTries = new Map(); // uid → 最近 10 分鐘的掃描時間，防止亂猜 token
route('POST', '/api/friends/qr', ({ user, body }) => {
  const token = String(body.token || '').trim();
  const t = now(), tries = (qrTries.get(user.id) || []).filter((x) => x > t - 600e3);
  if (tries.length >= 30) fail(429, '掃描太多次了，請稍後再試');
  tries.push(t); qrTries.set(user.id, tries);
  const target = /^[\w-]{16,64}$/.test(token) ? q('SELECT * FROM users WHERE qr_token = ?').get(token) : null;
  if (!target || target.banned) fail(404, '這個 QR code 已失效，請對方重新出示');
  if (target.id === user.id) fail(400, '這是你自己的 QR code');
  if (areFriends(user.id, target.id)) return { status: 'already', friend: publicUser(target) };
  if (blockedEither(user.id, target.id)) fail(403, '無法加這位使用者為好友');
  makeFriends(user.id, target.id);
  sendToUser(target.id, { type: 'friends', qrAdded: publicUser(user) });
  pushFriend('qr', user, target.id);
  return { status: 'friends', friend: publicUser(target) };
});
route('POST', '/api/friends/requests/:id/accept', ({ user, params }) => {
  const from = getUser(params.id);
  if (!from || !q('SELECT 1 FROM friend_requests WHERE from_id = ? AND to_id = ?').get(from.id, user.id)) fail(404, '這個好友邀請已經不存在');
  makeFriends(user.id, from.id);
  friendAccepted(user, from);
  return { friend: publicUser(from) };
});
route('POST', '/api/friends/requests/:id/decline', ({ user, params }) => {
  q('DELETE FROM friend_requests WHERE from_id = ? AND to_id = ?').run(Number(params.id), user.id);
  sendToUser(user.id, { type: 'friends' });
  return { ok: true };
});
route('DELETE', '/api/friends/requests/:id', ({ user, params }) => {
  const id = Number(params.id);
  q('DELETE FROM friend_requests WHERE from_id = ? AND to_id = ?').run(user.id, id);
  for (const uid of [user.id, id]) sendToUser(uid, { type: 'friends' });
  return { ok: true };
});
route('DELETE', '/api/friends/:id', ({ user, params }) => {
  const id = Number(params.id);
  unfriend(user.id, id);
  for (const uid of [user.id, id]) sendToUser(uid, { type: 'friends' });
  return { ok: true };
});

// ── 聊天室
// ── 密碼鎖：打開 App 或上鎖的聊天室時要輸入的 6 位數密碼
// 連續輸入錯誤 5 次後要等一下才能再試，越錯等越久（最多 15 分鐘）
const lockFails = new Map(); // userId → { n, until }
function lockGuard(uid) {
  const wait = Math.ceil(((lockFails.get(uid)?.until || 0) - now()) / 1000);
  if (wait > 0) fail(429, `錯誤次數太多，請 ${wait} 秒後再試`);
}
function lockFailed(uid, msg) {
  const f = lockFails.get(uid) || { n: 0, until: 0 };
  f.n++;
  if (f.n >= 5) f.until = now() + Math.min(30e3 * 2 ** (f.n - 5), 15 * 60e3);
  lockFails.set(uid, f);
  fail(400, msg);
}
function checkPasscode(user, code) {
  if (!user.lock_hash) return;
  lockGuard(user.id);
  if (!verifyPw(String(code || ''), user.lock_salt, user.lock_hash)) lockFailed(user.id, '解鎖密碼錯誤');
  lockFails.delete(user.id);
}
// 忘記解鎖密碼時，改用帳號的登入密碼證明是本人
function checkLockOwner(user, body) {
  if (!user.lock_hash) return;
  if (body.password === undefined) return checkPasscode(user, body.code);
  lockGuard(user.id);
  if (!verifyPw(String(body.password), user.salt, user.pw_hash)) lockFailed(user.id, '登入密碼錯誤');
  lockFails.delete(user.id);
}
route('POST', '/api/me/passcode/verify', ({ user, body }) => { checkPasscode(user, body.code); return { ok: true }; });
route('POST', '/api/me/passcode/owner', ({ user, body }) => { checkLockOwner(user, { password: String(body.password || '') }); return { ok: true }; });
route('POST', '/api/me/passcode', ({ user, body }) => {
  checkLockOwner(user, body);
  if (!/^\d{6}$/.test(String(body.newCode || ''))) fail(400, '密碼要是 6 個數字');
  const { salt, hash } = hashPw(String(body.newCode));
  q('UPDATE users SET lock_hash = ?, lock_salt = ? WHERE id = ?').run(hash, salt, user.id);
  const me = selfUser(getUser(user.id));
  sendToUser(user.id, { type: 'me', user: me });
  return { user: me };
});
route('POST', '/api/me/passcode/remove', ({ user, body }) => {
  checkLockOwner(user, body);
  q('UPDATE users SET lock_hash = NULL, lock_salt = NULL WHERE id = ?').run(user.id);
  const ids = q('SELECT chat_id FROM chat_members WHERE user_id = ? AND locked = 1').all(user.id).map((r) => r.chat_id);
  q('UPDATE chat_members SET locked = 0 WHERE user_id = ?').run(user.id);
  const me = selfUser(getUser(user.id));
  sendToUser(user.id, { type: 'me', user: me });
  for (const id of ids) sendToUser(user.id, { type: 'chat', chat: chatSummary(id, user.id) });
  return { user: me };
});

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
    if (!areFriends(user.id, other.id)) fail(403, '要先成為好友才能聊天');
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
    if (ids.some((id) => !areFriends(user.id, id))) fail(403, '只能把好友加進群組');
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
  if (body.locked !== undefined) {
    if (body.locked && !user.lock_hash) fail(400, '請先設定解鎖密碼');
    if (!body.locked && q('SELECT locked FROM chat_members WHERE chat_id = ? AND user_id = ?').get(chatId, user.id).locked) checkPasscode(user, body.code);
    q('UPDATE chat_members SET locked = ? WHERE chat_id = ? AND user_id = ?').run(body.locked ? 1 : 0, chatId, user.id);
    sendToUser(user.id, { type: 'tags', chatId });
  }
  if (body.pinned !== undefined) q('UPDATE chat_members SET pinned = ? WHERE chat_id = ? AND user_id = ?').run(body.pinned ? 1 : 0, chatId, user.id);
  if (body.muted !== undefined) q('UPDATE chat_members SET muted = ? WHERE chat_id = ? AND user_id = ?').run(body.muted ? 1 : 0, chatId, user.id);
  let shared = false;
  if (body.name !== undefined && chat.type === 'group') {
    const name = String(body.name).trim().slice(0, 40);
    if (!name) fail(400, '名稱不可空白');
    if (events.isEvent(chatId)) fail(400, '請在活動與專案的資訊裡按「編輯」修改名稱');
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
  const ids = [...new Set((body.userIds || []).map(Number))];
  const isEvent = events.isEvent(chatId);
  if (ids.some((id) => !isMember(id, chatId) && getUser(id) && !(isEvent ? events.canInvite(user.id, id) : areFriends(user.id, id)))) fail(403, isEvent ? '只能邀請好友或同群組的人' : '只能把好友加進群組');
  const added = [], addedIds = [];
  for (const id of [...new Set((body.userIds || []).map(Number))]) {
    const u = getUser(id);
    if (!u || isMember(id, chatId)) continue;
    q('INSERT INTO chat_members (chat_id, user_id, joined_at) VALUES (?, ?, ?)').run(chatId, id, now());
    added.push(u.display_name); addedIds.push(id);
  }
  if (added.length) {
    postMessage(chatId, null, 'system', `${user.display_name} 邀請了 ${added.join('、')} 加入${isEvent ? events.label(chatId) : '群組'}`);
    pushChatToMembers(chatId);
    if (isEvent) events.notifyInvited(chatId, user, addedIds);
  }
  return { chat: chatSummary(chatId, user.id) };
});

route('DELETE', '/api/chats/:id/members/me', ({ user, params }) => {
  const chatId = requireMember(user.id, params.id);
  const chat = q('SELECT * FROM chats WHERE id = ?').get(chatId);
  if (chat.type !== 'group') fail(400, '只能退出群組');
  const isEvent = events.isEvent(chatId);
  events.beforeLeave(chatId);
  q('DELETE FROM chat_members WHERE chat_id = ? AND user_id = ?').run(chatId, user.id);
  sendToUser(user.id, { type: 'chat_removed', chatId });
  if (memberIds(chatId).length === 0) {
    q('DELETE FROM chats WHERE id = ?').run(chatId);
  } else {
    postMessage(chatId, null, 'system', `${user.display_name} 已退出${isEvent ? events.label(chatId) : '群組'}`);
    events.afterLeave(chatId, user.id);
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
                  AND type IN ('image', 'video', 'file', 'audio') AND json_extract(attachment, '$.expired') IS NULL ORDER BY id DESC LIMIT 300`).all(chatId);
  return { messages: rows.map(formatMsg) };
});

// ── # 標籤：標記訊息重點，大家點標籤就能找到；「標籤」頁列出所有聊天室用過的標籤
function tagsChanged(chatId) { broadcastChat(chatId, { type: 'tags', chatId }); }
route('GET', '/api/tags', ({ user, query }) => {
  const chatId = query.get('chatId') ? requireMember(user.id, query.get('chatId')) : null;
  const rows = q(`SELECT t.tag, t.chat_id, COUNT(*) AS n, MAX(t.created_at) AS last FROM message_tags t
                  JOIN chat_members cm ON cm.chat_id = t.chat_id AND cm.user_id = ?
                  JOIN messages m ON m.id = t.message_id AND m.deleted = 0
                  ${chatId ? 'WHERE t.chat_id = ?' : 'WHERE cm.locked = 0'} GROUP BY t.tag, t.chat_id`).all(...(chatId ? [user.id, chatId] : [user.id]));
  const byTag = new Map();
  for (const r of rows) {
    if (!byTag.has(r.tag)) byTag.set(r.tag, { tag: r.tag, count: 0, last: 0, chats: [] });
    const g = byTag.get(r.tag);
    g.count += r.n; g.last = Math.max(g.last, r.last); g.chats.push({ chatId: r.chat_id, count: r.n, last: r.last });
  }
  const tags = [...byTag.values()].sort((a, b) => b.last - a.last);
  for (const g of tags) g.chats.sort((a, b) => b.last - a.last);
  return { tags };
});
route('GET', '/api/tags/messages', ({ user, query }) => {
  const tag = cleanTag(query.get('tag'));
  if (!tag) return { messages: [] };
  const chatId = query.get('chatId') ? requireMember(user.id, query.get('chatId')) : null;
  const rows = q(`SELECT m.* FROM message_tags t JOIN messages m ON m.id = t.message_id AND m.deleted = 0
                  JOIN chat_members cm ON cm.chat_id = t.chat_id AND cm.user_id = ?
                  WHERE t.tag = ? ${chatId ? 'AND t.chat_id = ?' : 'AND cm.locked = 0'} ORDER BY m.id DESC LIMIT 300`).all(...(chatId ? [user.id, tag, chatId] : [user.id, tag]));
  return { messages: rows.map(formatMsg) };
});
route('POST', '/api/messages/:id/tags', ({ user, params, body }) => {
  const m = q('SELECT * FROM messages WHERE id = ?').get(Number(params.id));
  if (!m || m.deleted || m.type === 'system' || !isMember(user.id, m.chat_id)) fail(404, '找不到訊息');
  const tag = cleanTag(body.tag);
  if (!tag) fail(400, '標籤只能用文字、數字或底線，最多 30 字');
  if (q('SELECT COUNT(*) AS n FROM message_tags WHERE message_id = ?').get(m.id).n >= 10) fail(400, '一則訊息最多 10 個標籤');
  q('INSERT OR IGNORE INTO message_tags (message_id, chat_id, tag, added_by, inline, created_at) VALUES (?, ?, ?, ?, 0, ?)').run(m.id, m.chat_id, tag, user.id, now());
  broadcastChat(m.chat_id, { type: 'message_update', message: getMsg(m.id) });
  tagsChanged(m.chat_id);
  return { message: getMsg(m.id) };
});
route('DELETE', '/api/messages/:id/tags/:tag', ({ user, params }) => {
  const m = q('SELECT * FROM messages WHERE id = ?').get(Number(params.id));
  if (!m || !isMember(user.id, m.chat_id)) fail(404, '找不到訊息');
  const tag = cleanTag(decodeURIComponent(params.tag));
  const row = tag && q('SELECT * FROM message_tags WHERE message_id = ? AND tag = ?').get(m.id, tag);
  if (!row) fail(404, '找不到標籤');
  // 訊息裡直接打的 #標籤 要改訊息內容才會拿掉；別人加的標籤，加的人、發訊息的人或群組建立者可以拿掉
  if (row.inline) fail(400, '這個標籤寫在訊息裡，編輯訊息才能拿掉');
  const chat = q('SELECT created_by FROM chats WHERE id = ?').get(m.chat_id);
  if (![row.added_by, m.sender_id, chat.created_by].includes(user.id) && !isAdmin(user)) fail(403, '只有加標籤的人、發訊息的人或群組建立者可以拿掉');
  q('DELETE FROM message_tags WHERE message_id = ? AND tag = ?').run(m.id, tag);
  broadcastChat(m.chat_id, { type: 'message_update', message: getMsg(m.id) });
  tagsChanged(m.chat_id);
  return { message: getMsg(m.id) };
});

// ── 相簿（像 LINE：每個聊天室的成員一起看、一起加照片；聊天室外面的「相簿」頁列出所有聊天室的相簿）
const ALBUM_MAX_ITEMS = 1000;
function albumOut(a) {
  const n = q('SELECT COUNT(*) AS n FROM album_items WHERE album_id = ?').get(a.id).n;
  const cover = q('SELECT type, attachment FROM album_items WHERE album_id = ? ORDER BY id DESC LIMIT 1').get(a.id);
  return { id: a.id, chatId: a.chat_id, name: a.name, createdBy: a.created_by, createdAt: a.created_at, updatedAt: a.updated_at,
    count: n, cover: cover ? { type: cover.type, ...JSON.parse(cover.attachment) } : null };
}
const albumItemOut = (r) => ({ id: r.id, albumId: r.album_id, type: r.type, attachment: JSON.parse(r.attachment), messageId: r.message_id, addedBy: r.added_by, createdAt: r.created_at });
function getAlbum(user, id) {
  const a = q('SELECT * FROM albums WHERE id = ?').get(Number(id));
  if (!a || !isMember(user.id, a.chat_id)) fail(404, '找不到相簿');
  return a;
}
const albumName = (v) => {
  const name = filterText(String(v || '').replace(/[\r\n]+/g, ' ').trim()).slice(0, 40);
  if (!name) fail(400, '請輸入相簿名稱');
  return name;
};
// 要加進相簿的東西：聊天室裡的照片／影片訊息，或剛上傳的檔案
function albumEntries(chatId, body) {
  const out = [];
  for (const mid of (Array.isArray(body.messageIds) ? body.messageIds : []).slice(0, 100)) {
    const m = q("SELECT * FROM messages WHERE id = ? AND chat_id = ? AND deleted = 0 AND type IN ('image', 'video')").get(Number(mid), chatId);
    const att = m?.attachment ? JSON.parse(m.attachment) : null;
    if (att && !att.expired) out.push({ type: m.type, att, messageId: m.id });
  }
  for (const raw of (Array.isArray(body.attachments) ? body.attachments : []).slice(0, 100)) {
    const att = cleanAttachment(raw);
    if (!att || storage.isGone(att.url)) continue;
    const type = raw.type === 'video' || /^video\//.test(att.mime) ? 'video' : 'image';
    if (type === 'image' && att.mime && !/^image\//.test(att.mime)) continue;
    out.push({ type, att, messageId: null });
  }
  return out;
}
function addAlbumItems(a, uid, entries) {
  const have = new Set(q('SELECT url FROM album_items WHERE album_id = ?').all(a.id).map((r) => r.url));
  const room = ALBUM_MAX_ITEMS - have.size;
  const add = entries.filter((e) => !have.has(e.att.url) && have.add(e.att.url)).slice(0, Math.max(0, room));
  const t = now();
  const st = q('INSERT INTO album_items (album_id, type, attachment, url, message_id, added_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)');
  for (const e of add) st.run(a.id, e.type, JSON.stringify(e.att), e.att.url, e.messageId, uid, t);
  if (add.length) q('UPDATE albums SET updated_at = ? WHERE id = ?').run(t, a.id);
  return add.length;
}
function albumChanged(chatId, albumId) { broadcastChat(chatId, { type: 'albums', chatId, albumId }); }
function albumNote(chatId, user, text) { postMessage(chatId, null, 'system', `${user.display_name} ${text}`); }
const albumCount = (n, items) => {
  const v = items.filter((e) => e.type === 'video').length;
  return v === n ? `${n} 部影片` : v ? `${n} 張照片和影片` : `${n} 張照片`;
};

route('GET', '/api/albums', ({ user }) => {
  const rows = q(`SELECT a.* FROM albums a JOIN chat_members m ON m.chat_id = a.chat_id AND m.user_id = ? AND m.locked = 0
                  ORDER BY a.updated_at DESC`).all(user.id);
  return { albums: rows.map(albumOut) };
});
route('GET', '/api/chats/:id/albums', ({ user, params }) => {
  const chatId = requireMember(user.id, params.id);
  return { albums: q('SELECT * FROM albums WHERE chat_id = ? ORDER BY updated_at DESC').all(chatId).map(albumOut) };
});
route('POST', '/api/chats/:id/albums', ({ user, params, body }) => {
  const chatId = requireMember(user.id, params.id);
  const name = albumName(body.name);
  if (q('SELECT COUNT(*) AS n FROM albums WHERE chat_id = ?').get(chatId).n >= 200) fail(400, '這個聊天室的相簿已達 200 本上限');
  const t = now();
  const id = Number(q('INSERT INTO albums (chat_id, name, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?)').run(chatId, name, user.id, t, t).lastInsertRowid);
  const a = q('SELECT * FROM albums WHERE id = ?').get(id);
  const entries = albumEntries(chatId, body);
  const n = addAlbumItems(a, user.id, entries);
  albumNote(chatId, user, n ? `建立了相簿「${name}」，加入 ${albumCount(n, entries)}` : `建立了相簿「${name}」`);
  albumChanged(chatId, id);
  return { album: albumOut(q('SELECT * FROM albums WHERE id = ?').get(id)) };
});
route('GET', '/api/albums/:id', ({ user, params }) => {
  const a = getAlbum(user, params.id);
  return { album: albumOut(a), items: q('SELECT * FROM album_items WHERE album_id = ? ORDER BY id DESC').all(a.id).map(albumItemOut) };
});
route('PATCH', '/api/albums/:id', ({ user, params, body }) => {
  const a = getAlbum(user, params.id);
  const name = albumName(body.name);
  q('UPDATE albums SET name = ?, updated_at = ? WHERE id = ?').run(name, now(), a.id);
  albumChanged(a.chat_id, a.id);
  return { album: albumOut(q('SELECT * FROM albums WHERE id = ?').get(a.id)) };
});
route('DELETE', '/api/albums/:id', ({ user, params }) => {
  const a = getAlbum(user, params.id);
  if (a.created_by !== user.id && !isAdmin(user)) fail(403, '只有建立相簿的人可以刪除相簿');
  const urls = q('SELECT url FROM album_items WHERE album_id = ?').all(a.id).map((r) => r.url);
  q('DELETE FROM albums WHERE id = ?').run(a.id);
  unlinkUploads(urls);
  albumNote(a.chat_id, user, `刪除了相簿「${a.name}」`);
  albumChanged(a.chat_id, a.id);
  return { ok: true };
});
route('POST', '/api/albums/:id/items', ({ user, params, body }) => {
  const a = getAlbum(user, params.id);
  const entries = albumEntries(a.chat_id, body);
  if (!entries.length) fail(400, '沒有可以加入的照片或影片');
  const n = addAlbumItems(a, user.id, entries);
  if (!n) fail(400, q('SELECT COUNT(*) AS n FROM album_items WHERE album_id = ?').get(a.id).n >= ALBUM_MAX_ITEMS ? `相簿最多 ${ALBUM_MAX_ITEMS} 張` : '這些都已經在相簿裡了');
  albumNote(a.chat_id, user, `在相簿「${a.name}」新增了 ${albumCount(n, entries)}`);
  albumChanged(a.chat_id, a.id);
  return { added: n, album: albumOut(q('SELECT * FROM albums WHERE id = ?').get(a.id)) };
});
route('DELETE', '/api/albums/:id/items/:itemId', ({ user, params }) => {
  const a = getAlbum(user, params.id);
  const it = q('SELECT * FROM album_items WHERE id = ? AND album_id = ?').get(Number(params.itemId), a.id);
  if (!it) fail(404, '找不到這張照片');
  if (it.added_by !== user.id && a.created_by !== user.id && !isAdmin(user)) fail(403, '只有加入的人或相簿建立者可以移除');
  q('DELETE FROM album_items WHERE id = ?').run(it.id);
  q('UPDATE albums SET updated_at = ? WHERE id = ?').run(now(), a.id);
  unlinkUploads([it.url]);
  albumChanged(a.chat_id, a.id);
  return { ok: true };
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
         WHERE cm.locked = 0 AND m.deleted = 0 AND m.type = 'text' AND m.text LIKE ? ESCAPE '\\' ORDER BY m.id DESC LIMIT 50`).all(user.id, like);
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
  const strangers = circleOut(c).memberIds.filter((id) => !areFriends(user.id, id)).map((id) => getUser(id)?.display_name).filter(Boolean);
  if (strangers.length) fail(403, `圈子裡還有不是好友的人：${strangers.join('、')}。等對方同意好友邀請，或先把他們移出圈子`);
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
  unfriend(user.id, target.id);
  for (const uid of [user.id, target.id]) sendToUser(uid, { type: 'friends' });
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
    unfriend(user.id, targetId);
    for (const uid of [user.id, targetId]) sendToUser(uid, { type: 'friends' });
  }
  notifyAdmins();
  return { ok: true };
});

// ── 刪除檔案：只有在沒有其他地方引用時才真的刪
function unlinkUploads(urls) {
  const evidence = new Set(storage.evidenceUrls()); // 還沒處理完的檢舉要留著證據
  for (const url of new Set(urls)) {
    if (!url || !UPLOAD_RE.test(url) || evidence.has(url)) continue;
    const used = q(`SELECT 1 FROM messages WHERE attachment IS NOT NULL AND json_extract(attachment, '$.url') = ? AND deleted = 0
                    UNION SELECT 1 FROM users WHERE avatar = ? UNION SELECT 1 FROM chats WHERE avatar = ?
                    UNION SELECT 1 FROM stickers WHERE url = ? UNION SELECT 1 FROM album_items WHERE url = ? LIMIT 1`).get(url, url, url, url, url);
    if (used) continue;
    storage.removed(url);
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
  return deleteAccount(user);
});
// 刪除帳號網頁（/delete-account.html）：沒有安裝 App 也能刪除，Google Play 要求
route('POST', '/api/delete-account', ({ req, body }) => deleteAccount(checkLogin(req, body)), { auth: false });
function deleteAccount(user) {
  if (isAdmin(user) && q("SELECT COUNT(*) AS n FROM users WHERE role = 'admin'").get().n === 1
      && q('SELECT COUNT(*) AS n FROM users').get().n > 1) fail(400, '你是唯一的管理員，請先在管理後台指派另一位管理員');
  const uid = user.id;
  const related = relatedUsers(uid);
  const chats = q('SELECT c.* FROM chat_members m JOIN chats c ON c.id = m.chat_id WHERE m.user_id = ?').all(uid);
  const files = [user.avatar, ...attachmentUrls(q('SELECT attachment FROM messages WHERE sender_id = ? AND attachment IS NOT NULL').all(uid)),
    ...q('SELECT url FROM stickers WHERE user_id = ?').all(uid).map((r) => r.url), ...q('SELECT url FROM uploads WHERE user_id = ?').all(uid).map((r) => r.url)];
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
    if (c.type === 'group') postMessage(c.id, null, 'system', `${user.display_name} 已刪除帳號並離開${events.isEvent(c.id) ? events.label(c.id) : '群組'}`);
    events.ensureHost(c.id);
    for (const m of memberIds(c.id)) sendToUser(m, { type: 'chat_reload', chatId: c.id });
    pushChatToMembers(c.id);
  }
  for (const id of related) sendToUser(id, { type: 'user_deleted', userId: uid });
  return { ok: true };
}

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
      q('DELETE FROM voip_tokens WHERE user_id = ?').run(target.id);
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
  clearMsgMarks(m.id); tagsChanged(m.chat_id);
  // 管理員移除的照片也要從相簿拿掉
  const inAlbums = q('SELECT DISTINCT album_id FROM album_items WHERE message_id = ?').all(m.id);
  q('DELETE FROM album_items WHERE message_id = ?').run(m.id);
  unlinkUploads(files);
  for (const r of inAlbums) albumChanged(m.chat_id, r.album_id);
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
// 手機關機、沒網路時，推播服務最多幫忙保留 7 天
const PUSH_TTL = 7 * 24 * 3600;
// 推播服務暫時連不上（網路中斷、逾時、429、5xx）就隔一下再送，不然那則通知會直接消失。來電過了響鈴時間就不再送
const PUSH_RETRY = [1000, 5000, 20000, 60000, 300000];
async function pushRetry(run, maxMs = Infinity, still = null) {
  const t0 = Date.now();
  for (let i = 0; ; i++) {
    const r = await run();
    if (r.ok || r.gone || !r.retry || i >= PUSH_RETRY.length || Date.now() - t0 + PUSH_RETRY[i] > maxMs) return r;
    await new Promise((res) => setTimeout(res, PUSH_RETRY[i]).unref());
    if (still && !still()) return { ok: true, skipped: true }; // 等待期間已經讀過、收回或有更新的通知：不用再送
  }
}
// 截短文字，不把表情符號切成一半（切一半的字元會讓 Apple／Firebase 整則退回）
const ringing = (id) => { const c = calls.get(id); return !!c && !c.answeredAt && !c.answering; };
const pushWindow = (p) => p.test ? 0 : p.call ? RING_MS - 10000 : Infinity; // 測試通知不重送，馬上回報結果
const clip = (x, n) => [...String(x ?? '')].slice(0, n).join('').toWellFormed();
function webPushOnce(sub, payload) {
  return webpush.sendNotification({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, JSON.stringify(payload), { TTL: payload.call ? 60 : PUSH_TTL, urgency: 'high', timeout: 15000 })
    .then(() => ({ ok: true }), (err) => ({ ok: false, err, retry: !err.statusCode || err.statusCode === 429 || err.statusCode >= 500 }));
}
function sendPush(sub, payload, still) {
  return pushRetry(() => webPushOnce(sub, payload), pushWindow(payload), still).then((r) => { if (!r.ok) throw r.err; })
    .catch((err) => {
      if (err.statusCode === 404 || err.statusCode === 410) q('DELETE FROM push_subs WHERE endpoint = ?').run(sub.endpoint);
      else console.warn('推播失敗', err.statusCode || '', err.body || err.message);
      throw err;
    });
}
// 送到 iOS App（APNs）；token 失效就刪掉，第一次成功時記下是正式或測試環境
function sendApns(dev, payload, still) {
  return pushRetry(() => apns.send(dev.token, dev.env, apns.toApns({ ...payload, threadId: payload.tag }), payload.tag, { ttl: payload.call ? 60 : PUSH_TTL }), pushWindow(payload), still).then((r) => {
    if (r.ok && r.env !== dev.env) q('UPDATE apns_tokens SET env = ? WHERE token = ?').run(r.env, dev.token);
    if (r.gone) q('DELETE FROM apns_tokens WHERE token = ?').run(dev.token);
    if (!r.ok) throw new Error(r.reason || 'APNs 失敗');
    return r;
  });
}
// Android 原生來電：只有 data、最高優先權（App 被關掉也會叫醒它自己顯示畫面）
function sendFcmData(dev, data, ttlMs) {
  return pushRetry(() => fcm.send(dev.token, { data, android: { priority: 'high', ttl: Math.round(ttlMs / 1000) + 's' } }), Math.min(ttlMs, RING_MS) - 10000, data.type === 'call' ? () => ringing(data.callId) : null).then((r) => {
    if (r.gone) q('DELETE FROM fcm_tokens WHERE token = ?').run(dev.token);
    if (!r.ok) throw new Error(r.reason || 'FCM 失敗');
    return r;
  });
}
// iOS 來電：PushKit VoIP 推播（App 收到後一定要回報 CallKit，規格見 docs/NATIVE-CALLS.md）
function sendVoip(dev, data) {
  return pushRetry(() => apns.send(dev.token, dev.env, data, null, { pushType: 'voip', topic: apns.bundleId + '.voip', ttl: 45 }), RING_MS - 10000, () => ringing(data.callId)).then((r) => {
    if (r.ok && r.env !== dev.env) q('UPDATE voip_tokens SET env = ? WHERE token = ?').run(r.env, dev.token);
    if (r.gone) q('DELETE FROM voip_tokens WHERE token = ?').run(dev.token);
    if (!r.ok) throw new Error(r.reason || 'VoIP 推播失敗');
    return r;
  });
}
// 送到 Android App（FCM）；token 失效就刪掉
function sendFcm(dev, payload, still) {
  return pushRetry(() => fcm.send(dev.token, fcm.toFcm(payload)), pushWindow(payload), still).then((r) => {
    if (r.gone) q('DELETE FROM fcm_tokens WHERE token = ?').run(dev.token);
    if (!r.ok) throw new Error(r.reason || 'FCM 失敗');
    return r;
  });
}
// 訊息的收件人：沒關通知的成員，加上被 @ 提及的成員（就算關了通知也會收到）
const MSG_RECIPIENTS = (table) => `SELECT s.* FROM ${table} s JOIN chat_members m ON m.user_id = s.user_id
  WHERE m.chat_id = ? AND m.user_id != ?
  AND (m.muted = 0 OR EXISTS (SELECT 1 FROM message_mentions mm WHERE mm.message_id = ? AND mm.user_id IN (0, m.user_id)))
  AND NOT EXISTS (SELECT 1 FROM blocks b WHERE b.user_id = m.user_id AND b.blocked_id = ?)`;
const lastPushed = new Map(); // chatId → 最後推播的訊息：同一個聊天室的通知會互相取代，舊的不重送
function pushMessage(chatId, msg) {
  try {
    const args = [chatId, msg.senderId, msg.id, msg.senderId];
    const subs = q(MSG_RECIPIENTS('push_subs')).all(...args);
    const devs = apns.enabled ? q(MSG_RECIPIENTS('apns_tokens')).all(...args) : [];
    const droids = fcm.enabled ? q(MSG_RECIPIENTS('fcm_tokens')).all(...args) : [];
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
      const mentioned = msg.mentionAll || (msg.mentions || []).includes(uid);
      const who = mentioned ? (en ? `${name} mentioned you: ` : `${name} 提到了你：`) : `${name}${en ? ': ' : '：'}`;
      // 上鎖的聊天室：通知不顯示名字和內容
      const locked = !!q('SELECT locked FROM chat_members WHERE chat_id = ? AND user_id = ?').get(chatId, uid)?.locked;
      const payload = preview && !locked
        ? { title: chat.type === 'group' ? chat.name : name, body: (chat.type === 'group' ? who : '') + clip(msgPreviewText(msg, en), 200), icon: sender.avatar || '/icon-192.png' }
        : { title: SERVER_NAME, body: en ? 'You have a new message' : '你有一則新訊息', icon: '/icon-192.png' };
      return Object.assign(payload, { chatId, tag: 'chat-' + chatId, badge: badges.get(uid) });
    };
    lastPushed.set(chatId, msg.id);
    const still = (uid) => () => lastPushed.get(chatId) === msg.id
      && !!q(`SELECT 1 FROM messages x JOIN chat_members m ON m.chat_id = x.chat_id AND m.user_id = ? WHERE x.id = ? AND x.deleted = 0 AND x.id > m.last_read_id`).get(uid, msg.id);
    for (const sub of subs) sendPush(sub, payloadFor(sub.user_id, sub.preview), still(sub.user_id)).catch(() => {});
    for (const dev of devs) sendApns(dev, payloadFor(dev.user_id, dev.preview), still(dev.user_id)).catch(() => {});
    for (const dev of droids) sendFcm(dev, payloadFor(dev.user_id, dev.preview), still(dev.user_id)).catch(() => {});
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
// ── iOS App 的 PushKit（VoIP）token：來電用，規格見 docs/NATIVE-CALLS.md「來電畫面」
route('POST', '/api/push/voip', ({ user, body }) => {
  if (!apns.enabled) fail(400, '伺服器尚未設定 Apple 推播（APNs），請管理員參考 mobile/README.md');
  const token = String(body.token || '').toLowerCase();
  const pair = String(body.apns || '').toLowerCase();
  if (!/^[0-9a-f]{64,200}$/.test(token) || (pair && !/^[0-9a-f]{64,200}$/.test(pair))) fail(400, '推播 token 格式錯誤');
  q(`INSERT INTO voip_tokens (token, user_id, apns_token, created_at) VALUES (?, ?, ?, ?)
     ON CONFLICT (token) DO UPDATE SET user_id = excluded.user_id, apns_token = excluded.apns_token`).run(token, user.id, pair || null, now());
  return { ok: true };
});
route('POST', '/api/push/voip/unregister', ({ user, body }) => {
  q('DELETE FROM voip_tokens WHERE token = ? AND user_id = ?').run(String(body.token || '').toLowerCase(), user.id);
  return { ok: true };
});
// ── 原生來電畫面（App 不用打開）。驗證方式二選一：
//   Android：登入 token（Authorization: Bearer）；iOS：推播裡這通電話的一次性 key（{ k } 或 ?k=）
function nativeCall(req, params, key) {
  const c = calls.get(String(params.id || ''));
  if (!c) return null;
  const k = String(key || '');
  if (k.length === 32 && crypto.timingSafeEqual(Buffer.from(k), Buffer.from(c.key))) return c;
  return authUser(req)?.id === c.callee ? c : null;
}
// 拒接（還沒接通時才有效）
route('POST', '/api/calls/:id/decline', ({ req, params, body }) => {
  const c = nativeCall(req, params, body.k);
  if (c && !c.answeredAt) finishCall(c, 'rejected');
  return { ok: true };
}, { auth: false });
// 狀態：ringing 響鈴中、answering 在原生畫面按了接聽、answered 已接通或在別的裝置接了、ended 已結束（或驗證不過）
route('GET', '/api/calls/:id/state', ({ req, params, query }) => {
  const c = nativeCall(req, params, query.get('k'));
  if (!c) return { state: 'ended' };
  return { state: c.answeredAt ? 'answered' : c.answering ? 'answering' : 'ringing' };
}, { auth: false });
// 在原生畫面按了接聽：停止響鈴計時、其他裝置停止響鈴，多給一點時間讓 App 開啟並連上
route('POST', '/api/calls/:id/answering', ({ req, params, body }) => {
  const c = nativeCall(req, params, body.k);
  if (!c || c.answeredAt || c.answering) return { ok: !!c };
  c.answering = true;
  clearTimeout(c.ringTimer);
  // 一直沒開啟 App 連上：記成未接，讓對方之後看得到、可以回撥
  c.ringTimer = setTimeout(() => finishCall(c, 'missed'), ANSWERING_MS);
  sendToWs(c.callerWs, { type: 'call_answering', callId: c.id });
  // 目前開著的網頁（同一帳號的其他裝置）停止響鈴；這支手機的網頁連上後會重新收到邀請並自動接聽
  for (const other of online.get(c.callee) || []) sendToWs(other, { type: 'call_taken', callId: c.id });
  return { ok: true };
}, { auth: false });
// ── Android App 的 FCM 註冊 token
route('POST', '/api/push/fcm', ({ user, body }) => {
  if (!fcm.enabled) fail(400, '伺服器尚未設定 Android 推播（FCM），請管理員參考 mobile/README.md');
  const token = String(body.token || '');
  if (!/^[A-Za-z0-9_:\-]{20,4096}$/.test(token)) fail(400, '推播 token 格式錯誤');
  // Firebase 換了 token、App 沒打開時由原生程式直接來登記：沿用舊 token 的「顯示內容」設定，並移除舊的
  const old = body.replaces && q('SELECT * FROM fcm_tokens WHERE token = ? AND user_id = ?').get(String(body.replaces), user.id);
  if (body.preview === undefined) body.preview = !!(old || q('SELECT preview FROM fcm_tokens WHERE user_id = ? ORDER BY created_at DESC').get(user.id) || { preview: 1 }).preview;
  if (old && old.token !== token) q('DELETE FROM fcm_tokens WHERE token = ?').run(old.token);
  q(`INSERT INTO fcm_tokens (token, user_id, preview, created_at, call_ui) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (token) DO UPDATE SET user_id = excluded.user_id, preview = excluded.preview, call_ui = excluded.call_ui`)
    .run(token, user.id, body.preview === false ? 0 : 1, now(), body.callUi === true ? 1 : 0);
  return { ok: true };
});
route('POST', '/api/push/fcm/unregister', ({ user, body }) => {
  q('DELETE FROM fcm_tokens WHERE token = ? AND user_id = ?').run(String(body.token || ''), user.id);
  return { ok: true };
});

// 設定頁的「檢查通知」：這台裝置有沒有登記在這個帳號底下
route('POST', '/api/push/check', ({ user, body }) => {
  const has = (sql, v) => !!v && !!q(sql).get(String(v), user.id);
  return { registered: has('SELECT 1 FROM fcm_tokens WHERE token = ? AND user_id = ?', body.fcm)
    || has('SELECT 1 FROM apns_tokens WHERE token = ? AND user_id = ?', String(body.apns || '').toLowerCase())
    || has('SELECT 1 FROM push_subs WHERE endpoint = ? AND user_id = ?', body.endpoint) };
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

// ── 網址預覽（linkpreview.js）：結果存 24 小時（抓不到的存 1 小時），同一個網址同時只抓一次
const LINK_KEY = crypto.randomBytes(32);
const linkSig = (u) => crypto.createHmac('sha256', LINK_KEY).update(u).digest('base64url').slice(0, 32);
const linkInflight = new Map();
const linkRate = new Map();
setInterval(() => {
  linkRate.clear();
  q('DELETE FROM link_previews WHERE fetched_at < ?').run(now() - 7 * 86400e3);
}, 60e3).unref();
function previewOut(d) {
  if (!d) return { preview: null };
  const image = d.image ? `/link-image?u=${encodeURIComponent(d.image)}&s=${linkSig(d.image)}` : null;
  return { preview: { url: d.url, title: d.title, description: d.description, siteName: d.siteName, image } };
}
route('GET', '/api/link-preview', async ({ user, query }) => {
  const u = linkPreview.checkUrl(String(query.get('url') || '').slice(0, 2000));
  if (!u) return { preview: null };
  const key = u.href;
  const row = q('SELECT data, fetched_at FROM link_previews WHERE url = ?').get(key);
  if (row) {
    const d = row.data ? JSON.parse(row.data) : null;
    if (now() - row.fetched_at < (d ? 86400e3 : 3600e3)) return previewOut(d);
  }
  const n = (linkRate.get(user.id) || 0) + 1;
  linkRate.set(user.id, n);
  if (n > 40) return { preview: null };
  let job = linkInflight.get(key);
  if (!job) {
    job = linkPreview.fetchPreview(key)
      .then((d) => (d.title || d.image || d.description ? d : null), () => null)
      .then((d) => { q('INSERT OR REPLACE INTO link_previews (url, data, fetched_at) VALUES (?, ?, ?)').run(key, d ? JSON.stringify(d) : null, now()); return d; })
      .finally(() => linkInflight.delete(key));
    linkInflight.set(key, job);
  }
  return previewOut(await job);
});
// 預覽圖轉送：只有伺服器簽過名的網址才轉（<img> 帶不了登入 token，所以改用簽名）
const linkImgCache = new Map();
async function serveLinkImage(res, url) {
  const u = String(url.searchParams.get('u') || '');
  const sig = String(url.searchParams.get('s') || '');
  const want = linkSig(u);
  if (sig.length !== want.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(want))) fail(404, 'Not found');
  let img = linkImgCache.get(u);
  if (!img) {
    try { img = await linkPreview.fetchImage(u); } catch { fail(404, 'Not found'); }
    linkImgCache.set(u, img);
    if (linkImgCache.size > 60) linkImgCache.delete(linkImgCache.keys().next().value);
  }
  res.writeHead(200, {
    'Content-Type': img.type, 'Content-Length': img.body.length, 'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'; sandbox", 'Cache-Control': 'public, max-age=86400',
  });
  res.end(img.body);
}

// 從其他 App 分享進來但 Service Worker 還沒裝好時，直接打開 App
route('POST', '/share-target', ({ req, res }) => { req.resume(); res.writeHead(303, { Location: '/' }); res.end(); }, { auth: false, raw: true });

// ── 上傳
route('POST', '/api/upload', ({ req, user }) => new Promise((resolve, reject) => {
  const len = Number(req.headers['content-length'] || 0);
  if (len > MAX_UPLOAD) return reject(new HttpError(413, `檔案超過 ${MAX_UPLOAD / 1048576}MB 上限`));
  try { storage.check(user.id, len); } catch (e) { req.resume(); return reject(e); } // 先把內容讀掉，對方才收得到錯誤訊息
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
    try { storage.add(user.id, '/uploads/' + stored, size); } catch (e) { fs.unlink(fp, () => {}); return reject(e); }
    resolve({ url: '/uploads/' + stored, name, size, mime: String(req.headers['content-type'] || 'application/octet-stream').slice(0, 100) });
  });
  req.pipe(out);
}), { raw: true });

// ── 大影片分段上傳（相簿用）：start → 依序傳 part → finish
// Cloudflare 單次請求有大小上限，所以切成小段；某一段斷線時從同一個位置重傳
const PART_MAX = 8 * 1024 * 1024;
const PART_IDLE = 60 * 60e3;               // 一小時沒動靜就當作放棄
const VIDEO_EXT = new Set(['.mp4', '.mov', '.m4v', '.webm', '.3gp', '.mkv']);
const bigUploads = new Map();              // id → { uid, fp, stored, name, mime, size, got, busy, at }
for (const f of fs.readdirSync(UPLOAD_DIR)) if (f.endsWith('.part')) fs.rm(path.join(UPLOAD_DIR, f), { force: true }, () => {});
function dropBigUpload(id) {
  const u = bigUploads.get(id);
  if (!u) return;
  bigUploads.delete(id);
  fs.rm(u.fp, { force: true }, () => {});
}
setInterval(() => { for (const [id, u] of bigUploads) if (!u.busy && Date.now() - u.at > PART_IDLE) dropBigUpload(id); }, 10 * 60e3).unref();
function bigUploadOf(user, id) {
  const u = bigUploads.get(id);
  if (!u || u.uid !== user.id) fail(404, '上傳已失效，請重新上傳');
  return u;
}
route('POST', '/api/upload/start', ({ user, body }) => {
  const name = String(body.name || 'video').replace(/[\\/\0\r\n]/g, '_').slice(0, 200) || 'video';
  const ext = path.extname(name).toLowerCase();
  const mime = String(body.mime || '').slice(0, 100);
  const size = Number(body.size);
  if (!VIDEO_EXT.has(ext) || (mime && !/^video\//.test(mime))) fail(400, '不支援這種影片格式');
  if (!Number.isSafeInteger(size) || size <= 0) fail(400, '檔案大小不正確');
  if (size > MAX_VIDEO) fail(413, `檔案超過 ${MAX_VIDEO / 1048576}MB 上限`);
  // App 中途被關掉會留下沒傳完的檔案：超過 3 分鐘沒動靜的先清掉，才不會卡住新的上傳
  for (const [k, u] of bigUploads) if (u.uid === user.id && !u.busy && Date.now() - u.at > 3 * 60e3) dropBigUpload(k);
  if ([...bigUploads.values()].filter((u) => u.uid === user.id).length >= 3) fail(429, '同時上傳的影片太多，請稍後再試');
  storage.check(user.id, size + [...bigUploads.values()].reduce((n, u) => n + (u.uid === user.id ? u.size : 0), 0));
  const id = crypto.randomBytes(16).toString('hex');
  const stored = crypto.randomBytes(16).toString('hex') + ext;
  const fp = path.join(UPLOAD_DIR, stored + '.part');
  fs.writeFileSync(fp, '');
  bigUploads.set(id, { uid: user.id, fp, stored, name, mime, size, got: 0, busy: false, at: Date.now() });
  return { id, partSize: PART_MAX };
});
route('POST', '/api/upload/:id/part', ({ req, user, params, query }) => {
  req.on('error', () => {});
  const refuse = (code, msg) => { req.resume(); fail(code, msg); }; // 先把內容讀掉，對方才收得到錯誤訊息
  const u = bigUploads.get(params.id);
  if (!u || u.uid !== user.id) refuse(404, '上傳已失效，請重新上傳');
  const at = Number(query.get('at'));
  if (u.busy) refuse(409, '上一段還在處理');
  if (!Number.isSafeInteger(at) || at < 0 || at > u.got) refuse(409, '上傳順序不正確');
  const room = Math.min(PART_MAX, u.size - at);
  if (Number(req.headers['content-length'] || 0) > room) refuse(413, '檔案過大');
  u.busy = true;
  return new Promise((resolve, reject) => {
    const out = fs.createWriteStream(u.fp, { flags: 'r+', start: at });
    let n = 0, over = false;
    const end = (err) => {
      if (over) return;
      over = true; u.busy = false; u.at = Date.now();
      if (err) { req.unpipe(out); out.destroy(); req.resume(); return reject(err); }
      u.got = Math.max(u.got, at + n);
      resolve({ got: u.got });
    };
    req.on('data', (c) => { n += c.length; if (n > room) end(new HttpError(413, '檔案過大')); });
    req.on('aborted', () => end(new HttpError(400, '上傳中斷')));
    out.on('error', (e) => end(e));
    out.on('finish', () => end());
    req.pipe(out);
  });
}, { raw: true });
route('POST', '/api/upload/:id/finish', ({ user, params }) => {
  const u = bigUploadOf(user, params.id);
  if (u.busy || u.got !== u.size) fail(409, '影片還沒傳完');
  fs.renameSync(u.fp, path.join(UPLOAD_DIR, u.stored));
  bigUploads.delete(params.id);
  storage.add(user.id, '/uploads/' + u.stored, u.size);
  return { url: '/uploads/' + u.stored, name: u.name, size: u.size, mime: u.mime || 'video/mp4' };
});
route('DELETE', '/api/upload/:id', ({ user, params }) => { bigUploadOf(user, params.id); dropBigUpload(params.id); });

// ───────────────────────── 每人空間、打包下載（storage.js） ─────────────────────────
const storage = createStorage({ db, q, now, fail, route, UPLOAD_DIR, UPLOAD_RE, isMember, memberIds, requireMember,
  sendToUser, broadcastChat, pushToUser, isEn, unreadTotal, getMsg, SERVER_NAME });

// ───────────────────────── 活動（events.js） ─────────────────────────
const events = createEvents({ db, q, now, fail, route, getUser, isMember, requireMember, memberIds, areFriends, blockedEither, chatSummary,
  sendToUser, broadcastChat, pushChatToMembers, postMessage, getMsg, pushToUser, isEn, unreadTotal, unlinkUploads, storage,
  filterText, clip, UPLOAD_DIR, SERVER_NAME });

// ───────────────────────── 靜態檔案 ─────────────────────────
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.mjs': 'text/javascript; charset=utf-8', '.wasm': 'application/wasm', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp',
  '.avif': 'image/avif', '.ico': 'image/x-icon', '.mp4': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime', '.m4v': 'video/mp4', '.3gp': 'video/3gpp',
  '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav', '.m4a': 'audio/mp4', '.oga': 'audio/ogg',
};
// 上傳檔案中可以內嵌顯示的類型（刻意排除 svg / html 以避免 XSS）
const INLINE_EXT = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.avif', '.mp4', '.webm', '.mov', '.m4v', '.3gp', '.mp3', '.ogg', '.oga', '.wav', '.m4a']);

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
    if (url.pathname.startsWith('/uploads/pack-')) return await storage.servePack(req, res, url.pathname);
    if (url.pathname.startsWith('/uploads/')) return serveUpload(req, res, url.pathname);
    if (url.pathname === '/link-image' && req.method === 'GET') return await serveLinkImage(res, url);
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

// 最近送出的 cid → 訊息 id（保留 30 分鐘），用來擋掉重連後的重複送出
const sentCids = new Map();
setInterval(() => { const old = Date.now() - 30 * 60e3; for (const [k, v] of sentCids) if (v.t < old) sentCids.delete(k); }, 5 * 60e3).unref();
const wsHandlers = {
  // App 用來確認連線還活著（手機從背景回來時，舊連線可能已經斷了卻沒通知）
  ping(uid, d, ws) { if (ws.readyState === 1) ws.send(JSON.stringify({ type: 'pong' })); },
  send(uid, d) {
    // cid：App 產生的訊息編號。斷線時訊息會排隊、重連後重送，同一個 cid 只會存一次
    const cid = typeof d.cid === 'string' && /^[\w-]{8,40}$/.test(d.cid) ? d.cid : null;
    const fail = (message) => { if (cid) sendToUser(uid, { type: 'sendFail', cid, message: message || null }); else if (message) sendToUser(uid, { type: 'error', message }); };
    if (cid) {
      const seen = sentCids.get(uid + ':' + cid);
      if (seen) {
        const m = getMsg(seen.id);
        if (m) sendToUser(uid, { type: 'message', message: m, cid });
        return;
      }
    }
    const chatId = Number(d.chatId);
    if (!isMember(uid, chatId)) return fail('你已不在這個聊天室');
    const allowed = ['text', 'sticker', 'image', 'video', 'audio', 'file', 'location'];
    const type = allowed.includes(d.msgType) ? d.msgType : 'text';
    let text = String(d.text || '').slice(0, 5000);
    let att = null;
    if (['image', 'video', 'audio', 'file'].includes(type)) {
      att = cleanAttachment(d.attachment);
      if (!att) return fail();
      if (storage.isGone(att.url)) return fail('這個檔案已過期，不能再傳送');
    } else if (type === 'sticker' && d.attachment) {
      // 自製貼圖：只接受上傳區裡的圖片
      att = cleanAttachment(d.attachment);
      if (!att || !STICKER_EXT.test(att.url)) return fail();
      text = '';
    } else if (type === 'location') {
      text = cleanLocation(text);
      if (!text) return fail();
    } else if (!text.trim()) return fail();
    if (type === 'sticker') text = text.slice(0, 32);
    else if (type !== 'location') text = filterText(text);
    const chat = q('SELECT type FROM chats WHERE id = ?').get(chatId);
    if (chat.type === 'direct') {
      const peer = memberIds(chatId).find((id) => id !== uid);
      if (!peer) return fail('對方已刪除帳號，無法傳送訊息');
      if (hasBlocked(uid, peer)) return fail('你已封鎖對方，解除封鎖後才能傳送訊息');
      if (hasBlocked(peer, uid)) return fail('目前無法傳送訊息給對方');
    }
    let replyTo = null;
    if (d.replyTo && q('SELECT 1 FROM messages WHERE id = ? AND chat_id = ?').get(Number(d.replyTo), chatId)) replyTo = Number(d.replyTo);
    // @ 提及只在群組有效，而且只能提及這個群組的成員；@所有人 也只通知這個群組
    let mentions = [], mentionAll = false;
    if (chat.type === 'group' && type === 'text') {
      const members = new Set(memberIds(chatId));
      mentions = [...new Set([].concat(d.mentions || []).map(Number))].filter((x) => x !== uid && members.has(x)).slice(0, 50);
      mentionAll = !!d.mentionAll;
    }
    const msg = postMessage(chatId, uid, type, text, att, replyTo, { cid, mentions, mentionAll });
    if (cid) sentCids.set(uid + ':' + cid, { id: msg.id, t: Date.now() });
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
    clearMsgMarks(m.id); tagsChanged(m.chat_id);
    if (m.attachment) unlinkUploads(attachmentUrls([m]));
    const c = q('SELECT pinned_message_id FROM chats WHERE id = ?').get(m.chat_id);
    broadcastChat(m.chat_id, { type: 'message_update', message: getMsg(m.id) });
    if (c.pinned_message_id === m.id) { q('UPDATE chats SET pinned_message_id = NULL WHERE id = ?').run(m.chat_id); pushChatToMembers(m.chat_id); }
  },
  edit(uid, d) {
    const m = q('SELECT * FROM messages WHERE id = ?').get(Number(d.messageId));
    const text = String(d.text || '').slice(0, 5000);
    if (!m || m.sender_id !== uid || m.deleted || m.type !== 'text' || !text.trim()) return;
    const clean = filterText(text);
    q('UPDATE messages SET text = ?, edited_at = ? WHERE id = ?').run(clean, now(), m.id);
    setInlineTags(m.id, m.chat_id, uid, clean);
    broadcastChat(m.chat_id, { type: 'message_update', message: getMsg(m.id) });
    tagsChanged(m.chat_id);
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


const calls = new Map();      // callId → 通話狀態
const userCall = new Map();   // userId → 正在進行／響鈴中的 callId
const RING_MS = 45000;        // 響鈴多久沒接就算未接
const ANSWERING_MS = 60000;   // 在原生來電畫面按了接聽後，等 App 開啟並連上多久
const diagAt = new Map();     // userId → 上次送通話步驟的時間（避免洗日誌）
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
  if (!c.answeredAt) pushCallEnd(c);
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
    for (const sub of q('SELECT * FROM push_subs WHERE user_id = ?').all(c.callee)) sendPush(sub, payload, () => ringing(c.id)).catch(() => {});
    // 原生來電畫面：Android（新版 App）收 data 推播自己顯示全螢幕來電；iOS 收 VoIP 推播交給 CallKit
    // key：這通電話的一次性驗證碼（iOS 的來電畫面用它拒接、查詢狀態，不需要登入 token）；handle：系統通話紀錄用
    const ring = { type: 'call', callId: c.id, chatId: String(c.chatId), name: payload.title, video: c.video ? '1' : '0', en: isEn(c.callee) ? '1' : '0', key: c.key, handle: caller.username || String(c.caller) };
    const voips = apns.enabled ? q('SELECT * FROM voip_tokens WHERE user_id = ?').all(c.callee) : [];
    for (const dev of voips) sendVoip(dev, ring).catch(() => {});
    // 有 CallKit 的那台 iPhone 不再另外送一般通知（避免同一通電話跳兩次）；同帳號的其他舊版裝置照舊
    const paired = new Set(voips.map((v) => v.apns_token).filter(Boolean));
    const unpaired = voips.some((v) => !v.apns_token);
    if (apns.enabled && !unpaired) for (const dev of q('SELECT * FROM apns_tokens WHERE user_id = ?').all(c.callee)) if (!paired.has(dev.token)) sendApns(dev, payload, () => ringing(c.id)).catch(() => {});
    if (fcm.enabled) {
      for (const dev of q('SELECT * FROM fcm_tokens WHERE user_id = ?').all(c.callee)) {
        if (dev.call_ui) sendFcmData(dev, ring, RING_MS).catch(() => {}); else sendFcm(dev, payload, () => ringing(c.id)).catch(() => {});
      }
    }
  } catch (e) { console.error(e); }
}
// 來電結束（被接走、對方取消、未接、拒接）：叫原生來電畫面停止響鈴
function pushCallEnd(c) {
  try {
    const data = { type: 'call_end', callId: c.id };
    if (fcm.enabled) for (const dev of q('SELECT * FROM fcm_tokens WHERE user_id = ? AND call_ui = 1').all(c.callee)) sendFcmData(dev, data, 60000).catch(() => {});
    // iOS 不送：iOS 規定每則 VoIP 推播都要回報一通新來電，結束通知會讓畫面閃一下。iOS App 響鈴時自己每 2 秒查 /state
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
    // key：給原生來電畫面用（App 還沒載入網頁時拒接、查狀態），只透過推播送給接聽方
    const c = { id: crypto.randomBytes(9).toString('hex'), key: crypto.randomBytes(16).toString('hex'), chatId, caller: uid, callee: peer, video: !!d.video, callerWs: ws, calleeWs: null, createdAt: Date.now() };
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
    pushCallEnd(c);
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
  // 接了卻沒連上：前端送來每一步的紀錄（收到 offer、送出 answer、錯誤訊息…），寫進日誌方便查原因
  call_diag(uid, d) {
    const now = Date.now();
    if (now - (diagAt.get(uid) || 0) < 3000) return;
    diagAt.set(uid, now);
    const steps = Array.isArray(d.steps) ? d.steps.slice(0, 40).map((x) => String(x).replace(/[\r\n]/g, ' ').slice(0, 120)) : [];
    const role = d.role === 'caller' ? '撥出方' : '接聽方';
    console.log(`通話步驟（${role}，使用者 ${uid}，通話 ${String(d.callId || '').slice(0, 24)}）：${steps.join(' → ') || '無'}`);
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
