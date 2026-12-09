'use strict';
/**
 * LinkUp — 自架即時通訊伺服器
 * 依賴：Node.js >= 22.5（內建 node:sqlite）+ ws
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { WebSocketServer, WebSocket } = require('ws');
const { DatabaseSync } = require('node:sqlite');
const webpush = require('web-push');

// ───────────────────────── 設定 ─────────────────────────
const PORT = Number(process.env.PORT) || 3000;
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(__dirname, 'data'));
const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
const PUBLIC_DIR = path.join(__dirname, 'public');
const MAX_UPLOAD = (Number(process.env.MAX_UPLOAD_MB) || 50) * 1024 * 1024;
const ALLOW_REGISTER = process.env.ALLOW_REGISTER !== 'false';
const INVITE_CODE = process.env.INVITE_CODE || '';
const SERVER_NAME = process.env.SERVER_NAME || 'LinkUp';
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
`);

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
    replyTo, editedAt: m.edited_at || null, deleted: !!m.deleted, createdAt: m.created_at,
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

function postMessage(chatId, senderId, type, text, attachment = null, replyTo = null) {
  const t = now();
  const id = Number(q(`INSERT INTO messages (chat_id, sender_id, type, text, attachment, reply_to, created_at)
                       VALUES (?, ?, ?, ?, ?, ?, ?)`)
    .run(chatId, senderId, type, text, attachment ? JSON.stringify(attachment) : null, replyTo, t).lastInsertRowid);
  const msg = getMsg(id);
  broadcastChat(chatId, { type: 'message', message: msg });
  if (senderId) setImmediate(() => pushMessage(chatId, msg));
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
  return s ? getUser(s.user_id) : null;
}
function issueSession(uid) {
  const token = crypto.randomBytes(32).toString('hex');
  q('INSERT INTO sessions (token, user_id, created_at) VALUES (?, ?, ?)').run(token, uid, now());
  return { token, user: publicUser(getUser(uid)) };
}

// ── 帳號
route('GET', '/api/config', () => ({
  name: SERVER_NAME, allowRegister: ALLOW_REGISTER, requireInvite: !!INVITE_CODE, maxUploadMB: MAX_UPLOAD / 1048576,
}), { auth: false });

route('POST', '/api/register', ({ body }) => {
  if (!ALLOW_REGISTER) fail(403, '此伺服器已關閉註冊');
  if (INVITE_CODE && body.inviteCode !== INVITE_CODE) fail(403, '邀請碼錯誤');
  const username = String(body.username || '').trim();
  if (!/^[a-zA-Z0-9_.]{3,20}$/.test(username)) fail(400, 'ID 需為 3–20 個英數字、底線或點');
  const password = String(body.password || '');
  if (password.length < 6) fail(400, '密碼至少需要 6 個字元');
  const displayName = String(body.displayName || '').trim().slice(0, 30) || username;
  if (q('SELECT 1 FROM users WHERE username = ?').get(username)) fail(409, '此 ID 已被使用');
  const { salt, hash } = hashPw(password);
  const t = now();
  const uid = Number(q(`INSERT INTO users (username, display_name, pw_hash, salt, created_at, last_seen)
                        VALUES (?, ?, ?, ?, ?, ?)`).run(username, displayName, hash, salt, t, t).lastInsertRowid);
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
  return issueSession(u.id);
}, { auth: false });

route('POST', '/api/logout', ({ req }) => {
  const m = /^Bearer (\w+)$/.exec(req.headers.authorization || '');
  if (m) q('DELETE FROM sessions WHERE token = ?').run(m[1]);
  return { ok: true };
});

route('GET', '/api/me', ({ user }) => ({ user: publicUser(user) }));

route('PATCH', '/api/me', ({ user, body }) => {
  if (body.displayName !== undefined) {
    const v = String(body.displayName).trim().slice(0, 30);
    if (!v) fail(400, '名稱不可空白');
    q('UPDATE users SET display_name = ? WHERE id = ?').run(v, user.id);
  }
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
  return { user: publicUser(getUser(user.id)) };
});

// ── 使用者與好友
route('GET', '/api/users/search', ({ user, query }) => {
  const s = String(query.get('q') || '').trim().replace(/[%_\\]/g, (c) => '\\' + c);
  if (!s) return { users: [] };
  const rows = q(`SELECT * FROM users WHERE id != ? AND (username LIKE ? ESCAPE '\\' OR display_name LIKE ? ESCAPE '\\')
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
  ['家人', 'relation', '#f97316', '🏠'],
  ['同事', 'relation', '#0ea5e9', '💼'],
  ['好朋友', 'social', '#ec4899', '🍻'],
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
  const name = `${c.emoji ? c.emoji + ' ' : ''}${c.name}`.slice(0, 40);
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
function msgPreviewText(m) {
  return { image: '傳送了一張圖片 📷', video: '傳送了一段影片 🎬', audio: '傳送了語音訊息 🎤', sticker: `傳送了貼圖 ${m.text}`, file: `傳送了檔案：${m.attachment?.name || ''}` }[m.type] || m.text;
}
function sendPush(sub, payload) {
  return webpush.sendNotification({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, JSON.stringify(payload), { TTL: 24 * 3600, urgency: 'high' })
    .catch((err) => {
      if (err.statusCode === 404 || err.statusCode === 410) q('DELETE FROM push_subs WHERE endpoint = ?').run(sub.endpoint);
      else console.warn('推播失敗', err.statusCode || '', err.body || err.message);
      throw err;
    });
}
function pushMessage(chatId, msg) {
  try {
    const subs = q(`SELECT s.* FROM push_subs s JOIN chat_members m ON m.user_id = s.user_id
                    WHERE m.chat_id = ? AND m.user_id != ? AND m.muted = 0`).all(chatId, msg.senderId);
    if (!subs.length) return;
    const chat = q('SELECT * FROM chats WHERE id = ?').get(chatId);
    const sender = getUser(msg.senderId);
    const badges = new Map();
    for (const sub of subs) {
      const uid = sub.user_id;
      if (!badges.has(uid)) badges.set(uid, unreadTotal(uid));
      // 對方幫寄件人設定的暱稱優先
      const nick = q('SELECT nickname FROM contacts WHERE owner_id = ? AND contact_id = ?').get(uid, sender.id)?.nickname;
      const name = nick || sender.display_name;
      const payload = sub.preview
        ? { title: chat.type === 'group' ? chat.name : name, body: (chat.type === 'group' ? `${name}：` : '') + msgPreviewText(msg).slice(0, 200), icon: sender.avatar || '/icon.svg' }
        : { title: SERVER_NAME, body: '你有一則新訊息', icon: '/icon.svg' };
      Object.assign(payload, { chatId, tag: 'chat-' + chatId, badge: badges.get(uid) });
      sendPush(sub, payload).catch(() => {});
    }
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
route('POST', '/api/push/test', async ({ user }) => {
  const subs = q('SELECT * FROM push_subs WHERE user_id = ?').all(user.id);
  if (!subs.length) fail(400, '這個帳號還沒有開啟推播的裝置');
  const results = await Promise.allSettled(subs.map((s) => sendPush(s, {
    title: `${SERVER_NAME} 推播測試 🔔`, body: '成功了！關掉網頁也會收到新訊息通知。', tag: 'test', icon: '/icon.svg', test: true,
  })));
  return { sent: results.filter((r) => r.status === 'fulfilled').length, total: subs.length };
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
  '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml',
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
  const headers = { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' };
  if (ext === '.html') {
    headers['Content-Security-Policy'] = "default-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; connect-src 'self' ws: wss:; frame-ancestors 'none'";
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
    const allowed = ['text', 'sticker', 'image', 'video', 'audio', 'file'];
    const type = allowed.includes(d.msgType) ? d.msgType : 'text';
    let text = String(d.text || '').slice(0, 5000);
    let att = null;
    if (['image', 'video', 'audio', 'file'].includes(type)) {
      att = cleanAttachment(d.attachment);
      if (!att) return;
    } else if (!text.trim()) return;
    if (type === 'sticker') text = text.slice(0, 32);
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
    q('UPDATE messages SET text = ?, edited_at = ? WHERE id = ?').run(text, now(), m.id);
    broadcastChat(m.chat_id, { type: 'message_update', message: getMsg(m.id) });
  },
};

wss.on('connection', (ws, req) => {
  const token = new URL(req.url, 'http://localhost').searchParams.get('token') || '';
  const s = q('SELECT user_id FROM sessions WHERE token = ?').get(token);
  if (!s) return ws.close(4001, 'unauthorized');
  const uid = s.user_id;
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });
  const first = !online.has(uid);
  if (first) online.set(uid, new Set());
  online.get(uid).add(ws);
  if (first) setPresence(uid, true);

  ws.on('message', (raw) => {
    let d;
    try { d = JSON.parse(raw); } catch { return; }
    const fn = wsHandlers[d && d.type];
    if (!fn) return;
    try { fn(uid, d); } catch (e) { console.error(e); ws.send(JSON.stringify({ type: 'error', message: '操作失敗' })); }
  });
  ws.on('close', () => {
    const set = online.get(uid);
    if (!set) return;
    set.delete(ws);
    if (set.size === 0) { online.delete(uid); setPresence(uid, false); }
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
});
