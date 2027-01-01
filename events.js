'use strict';
/**
 * 活動：有日期、會自動收尾的群組聊天
 * - 聊天、檔案、相簿、通知都沿用群組聊天室（chats.type = 'group'），這裡只多存活動資料（events、event_rsvp）。
 * - 結束 30 天後（取消的活動是 7 天後）把對話和檔案打包成 ZIP，存進主揪的「我的筆記」，確認存好才刪除活動。
 * - 打包失敗、空間不足、打包途中又有新內容：都不刪，之後再試。
 */
const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const crypto = require('crypto');
const { ZipWriter } = require('./zip');

const MIN = 60e3, HOUR = 3600e3, DAY = 86400e3;
const KEEP_DAYS = 30, CANCEL_DAYS = 7, EXTEND_DAYS = 30, MAX_EXTRA_DAYS = 365;
const EXPORT_TTL = DAY;            // 自行下載的 ZIP 保留一天
const SPARE_BYTES = 1024 ** 3;     // 打包後至少要留 1GB 空間
const ANSWERS = ['yes', 'maybe', 'no'];

module.exports = function createEvents(ctx) {
  const { db, q, now, fail, route, getUser, isMember, requireMember, memberIds, areFriends, blockedEither, chatSummary,
    sendToUser, broadcastChat, pushChatToMembers, postMessage, getMsg, pushToUser, isEn, unreadTotal, unlinkUploads,
    filterText, clip, UPLOAD_DIR, SERVER_NAME } = ctx;

  db.exec(`
  CREATE TABLE IF NOT EXISTS events (
    chat_id INTEGER PRIMARY KEY REFERENCES chats(id) ON DELETE CASCADE,
    host_id INTEGER NOT NULL,                -- 主揪（離開時自動轉交）
    starts_at INTEGER NOT NULL,
    ends_at INTEGER NOT NULL,
    tz TEXT NOT NULL DEFAULT 'Asia/Taipei',  -- 通知和封存檔裡的時間用這個時區
    place TEXT NOT NULL DEFAULT '',
    detail TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'active',   -- active | canceled
    archive_at INTEGER NOT NULL,             -- 封存並刪除的時間
    extra_days INTEGER NOT NULL DEFAULT 0,
    sent TEXT NOT NULL DEFAULT '',           -- 已經送過的提醒：d1 前一天、h1 前一小時、w7 w1 封存前 7 天／1 天
    retry_at INTEGER NOT NULL DEFAULT 0,     -- 封存失敗後，下次再試的時間
    fails INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_events_archive ON events(archive_at);
  CREATE TABLE IF NOT EXISTS event_rsvp (
    chat_id INTEGER NOT NULL REFERENCES events(chat_id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    answer TEXT NOT NULL,                    -- yes | maybe | no
    at INTEGER NOT NULL,
    PRIMARY KEY (chat_id, user_id)
  );
  CREATE TABLE IF NOT EXISTS event_exports (url TEXT PRIMARY KEY, created_at INTEGER NOT NULL);`);

  const getEvent = (chatId) => q('SELECT * FROM events WHERE chat_id = ?').get(Number(chatId));
  const chatName = (chatId) => q('SELECT name FROM chats WHERE id = ?').get(chatId)?.name || '';
  const dropPart = (fp) => fsp.rm(fp, { force: true }).catch(() => {});

  /** 放進聊天室資料的活動欄位；一般群組是 undefined */
  function summary(chatId) {
    const e = getEvent(chatId);
    if (!e) return undefined;
    return {
      hostId: e.host_id, startsAt: e.starts_at, endsAt: e.ends_at, tz: e.tz, place: e.place, detail: e.detail,
      canceled: e.status === 'canceled', archiveAt: e.archive_at, canExtend: e.extra_days + EXTEND_DAYS <= MAX_EXTRA_DAYS,
      rsvp: Object.fromEntries(q('SELECT user_id, answer FROM event_rsvp WHERE chat_id = ?').all(chatId).map((r) => [r.user_id, r.answer])),
    };
  }

  // ── 時間文字
  function parts(ms, tz) {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' })
      .formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
    return { ...p, key: `${p.year}-${p.month}-${p.day}`, hm: `${p.hour}:${p.minute}` };
  }
  const dateText = (ms, tz, en) => new Date(ms).toLocaleDateString(en ? 'en-US' : 'zh-TW', { timeZone: tz, year: 'numeric', month: en ? 'short' : 'long', day: 'numeric', weekday: 'short' });
  const shortTime = (ms, tz, en) => `${new Date(ms).toLocaleDateString(en ? 'en-US' : 'zh-TW', { timeZone: tz, month: en ? 'short' : 'numeric', day: 'numeric', weekday: 'short' })} ${parts(ms, tz).hm}`;
  const rangeText = (e, en) => parts(e.starts_at, e.tz).key === parts(e.ends_at, e.tz).key
    ? `${dateText(e.starts_at, e.tz, en)} ${parts(e.starts_at, e.tz).hm} – ${parts(e.ends_at, e.tz).hm}`
    : `${dateText(e.starts_at, e.tz, en)} ${parts(e.starts_at, e.tz).hm} – ${dateText(e.ends_at, e.tz, en)} ${parts(e.ends_at, e.tz).hm}`;
  function dosTime(ms, tz) {
    const p = parts(ms, tz);
    return { time: (p.hour << 11) | (p.minute << 5) | (p.second >> 1), date: ((Math.max(1980, p.year) - 1980) << 9) | (p.month << 5) | Number(p.day) };
  }

  // ── 通知：上鎖的聊天室、設定隱藏內容的裝置不顯示活動名稱
  function notify(uid, chatId, zh, en) {
    try {
      const e = isEn(uid), base = { icon: '/icon-192.png', chatId, tag: 'event-' + chatId, badge: unreadTotal(uid) };
      const hidden = { ...base, title: SERVER_NAME, body: e ? 'You have an event update' : '你有一則活動通知' };
      const locked = !!q('SELECT locked FROM chat_members WHERE chat_id = ? AND user_id = ?').get(chatId, uid)?.locked;
      pushToUser(uid, locked ? hidden : { ...base, title: clip(chatName(chatId), 60), body: clip(e ? en : zh, 200) }, hidden);
    } catch (err) { console.error(err); }
  }
  const notifyInvited = (e, from, ids) => {
    for (const uid of ids) notify(uid, e.chat_id, `${from.display_name} 邀請你參加活動・${shortTime(e.starts_at, e.tz)}`, `${from.display_name} invited you · ${shortTime(e.starts_at, e.tz, true)}`);
  };

  // ── 欄位檢查
  const text = (v, max) => filterText(String(v ?? '').trim().slice(0, max));
  function eventName(v) { const n = text(String(v ?? '').replace(/[\r\n]+/g, ' '), 40); if (!n) fail(400, '請輸入活動名稱'); return n; }
  function times(body) {
    const s = Number(body.startsAt), e = Number(body.endsAt);
    if (!Number.isSafeInteger(s) || !Number.isSafeInteger(e) || s <= 0) fail(400, '請選擇活動日期和時間');
    if (e <= s) fail(400, '結束時間要晚於開始時間');
    if (e <= now()) fail(400, '結束時間已經過了，請選擇之後的時間');
    if (e - s > 366 * DAY || s > now() + 5 * 366 * DAY) fail(400, '活動日期太長或太遠');
    return { s, e };
  }
  function timezone(v) {
    try { new Intl.DateTimeFormat('en', { timeZone: String(v) }); return String(v).slice(0, 60); } catch { return 'Asia/Taipei'; }
  }
  /** 時間已經過了的提醒直接當作送過，才不會一建立就跳「明天的活動」 */
  function sentFor(starts, archive) {
    const t = now(), out = [];
    if (t >= starts - DAY) out.push('d1');
    if (t >= starts - HOUR) out.push('h1');
    if (t >= archive - 7 * DAY) out.push('w7');
    return out.join(',');
  }
  /** 能不能邀請：好友，或在同一個「一般群組」裡（活動不算，避免一個拉一個變成陌生人） */
  function canInvite(uid, other) {
    if (blockedEither(uid, other)) return false;
    return areFriends(uid, other) || !!q(`SELECT 1 FROM chat_members a JOIN chat_members b ON b.chat_id = a.chat_id AND b.user_id = ?
      JOIN chats c ON c.id = a.chat_id AND c.type = 'group' WHERE a.user_id = ? AND NOT EXISTS (SELECT 1 FROM events e WHERE e.chat_id = c.id) LIMIT 1`).get(other, uid);
  }
  function hostOnly(user, chatId) {
    requireMember(user.id, chatId);
    const e = getEvent(chatId);
    if (!e) fail(404, '找不到這個活動');
    if (e.host_id !== user.id) fail(403, '只有主揪可以這樣做');
    return e;
  }
  const out = (chatId, user) => ({ chat: chatSummary(chatId, user.id) });

  // ── API
  route('POST', '/api/events', ({ user, body }) => {
    const name = eventName(body.name), { s, e } = times(body), t = now();
    const ids = [...new Set((Array.isArray(body.memberIds) ? body.memberIds : []).map(Number))].filter((id) => id !== user.id && getUser(id));
    if (ids.length > 200) fail(400, '一個活動最多邀請 200 人');
    if (ids.some((id) => !canInvite(user.id, id))) fail(403, '只能邀請好友或同群組的人');
    const archive = e + KEEP_DAYS * DAY;
    let id;
    db.exec('BEGIN');
    try {
      id = Number(q(`INSERT INTO chats (type, name, created_by, created_at) VALUES ('group', ?, ?, ?)`).run(name, user.id, t).lastInsertRowid);
      for (const uid of [user.id, ...ids]) q('INSERT INTO chat_members (chat_id, user_id, joined_at) VALUES (?, ?, ?)').run(id, uid, t);
      q(`INSERT INTO events (chat_id, host_id, starts_at, ends_at, tz, place, detail, archive_at, sent, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(id, user.id, s, e, timezone(body.tz), text(body.place, 100), text(body.detail, 1000), archive, sentFor(s, archive), t);
      q("INSERT INTO event_rsvp (chat_id, user_id, answer, at) VALUES (?, ?, 'yes', ?)").run(id, user.id, t);
      db.exec('COMMIT');
    } catch (err) { db.exec('ROLLBACK'); throw err; }
    postMessage(id, null, 'system', `${user.display_name} 發起了活動「${name}」`);
    pushChatToMembers(id);
    notifyInvited(getEvent(id), user, ids);
    return out(id, user);
  });

  route('PATCH', '/api/events/:id', ({ user, params, body }) => {
    const id = Number(params.id), e = hostOnly(user, id);
    if (e.status === 'canceled') fail(400, '活動已經取消了');
    const name = body.name === undefined ? chatName(id) : eventName(body.name);
    const place = body.place === undefined ? e.place : text(body.place, 100), detail = body.detail === undefined ? e.detail : text(body.detail, 1000);
    let moved = false;
    if (body.startsAt !== undefined && (Number(body.startsAt) !== e.starts_at || Number(body.endsAt) !== e.ends_at)) {
      const n = times(body), archive = n.e + KEEP_DAYS * DAY;
      moved = true;
      // 改期：提醒重新算，封存時間跟著新的結束時間
      q('UPDATE events SET starts_at = ?, ends_at = ?, tz = ?, archive_at = ?, extra_days = 0, sent = ?, retry_at = 0, fails = 0 WHERE chat_id = ?')
        .run(n.s, n.e, timezone(body.tz || e.tz), archive, sentFor(n.s, archive), id);
    }
    const changed = name !== chatName(id) || place !== e.place || detail !== e.detail;
    if (!moved && !changed) return out(id, user);
    q('UPDATE events SET place = ?, detail = ? WHERE chat_id = ?').run(place, detail, id);
    q('UPDATE chats SET name = ? WHERE id = ?').run(name, id);
    postMessage(id, null, 'system', moved ? `${user.display_name} 更改了活動時間` : `${user.display_name} 更新了活動資訊`);
    pushChatToMembers(id);
    if (moved) {
      const x = getEvent(id);
      for (const uid of memberIds(id)) if (uid !== user.id) notify(uid, id, `活動改期：${shortTime(x.starts_at, x.tz)}`, `New time: ${shortTime(x.starts_at, x.tz, true)}`);
    }
    return out(id, user);
  });

  route('POST', '/api/events/:id/rsvp', ({ user, params, body }) => {
    const id = requireMember(user.id, params.id), e = getEvent(id);
    if (!e) fail(404, '找不到這個活動');
    if (e.status === 'canceled') fail(400, '活動已經取消了');
    if (e.ends_at <= now()) fail(400, '活動已經結束了');
    if (!ANSWERS.includes(body.answer)) fail(400, '請選擇參加、不確定或不參加');
    const before = q('SELECT answer FROM event_rsvp WHERE chat_id = ? AND user_id = ?').get(id, user.id)?.answer;
    if (before !== body.answer) {
      q('INSERT INTO event_rsvp (chat_id, user_id, answer, at) VALUES (?, ?, ?, ?) ON CONFLICT (chat_id, user_id) DO UPDATE SET answer = excluded.answer, at = excluded.at').run(id, user.id, body.answer, now());
      pushChatToMembers(id);
    }
    return out(id, user);
  });

  route('POST', '/api/events/:id/cancel', ({ user, params }) => {
    const id = Number(params.id), e = hostOnly(user, id);
    if (e.status === 'canceled') return out(id, user);
    if (e.ends_at <= now()) fail(400, '活動已經結束了');
    q("UPDATE events SET status = 'canceled', archive_at = ?, sent = 'd1,h1,w7', retry_at = 0, fails = 0 WHERE chat_id = ?").run(now() + CANCEL_DAYS * DAY, id);
    postMessage(id, null, 'system', `${user.display_name} 取消了活動，${CANCEL_DAYS} 天後封存`);
    pushChatToMembers(id);
    for (const uid of memberIds(id)) if (uid !== user.id) notify(uid, id, '活動取消了', 'This event was canceled');
    return out(id, user);
  });

  route('POST', '/api/events/:id/extend', ({ user, params }) => {
    const id = Number(params.id), e = hostOnly(user, id);
    if (e.extra_days + EXTEND_DAYS > MAX_EXTRA_DAYS) fail(400, '已經延長到上限了，可以改成一般群組');
    const archive = Math.max(e.archive_at, now()) + EXTEND_DAYS * DAY;
    const sent = e.sent.split(',').filter((x) => x && x !== 'w7' && x !== 'w1').join(',');
    q('UPDATE events SET archive_at = ?, extra_days = extra_days + ?, sent = ?, retry_at = 0, fails = 0 WHERE chat_id = ?').run(archive, EXTEND_DAYS, sent, id);
    postMessage(id, null, 'system', `${user.display_name} 把封存時間延長了 ${EXTEND_DAYS} 天`);
    pushChatToMembers(id);
    return out(id, user);
  });

  // 轉成一般群組：不再封存、不會刪除
  route('POST', '/api/events/:id/keep', ({ user, params }) => {
    const id = Number(params.id);
    hostOnly(user, id);
    q('DELETE FROM events WHERE chat_id = ?').run(id);
    postMessage(id, null, 'system', `${user.display_name} 把活動改成一般群組，內容會一直保留`);
    pushChatToMembers(id);
    return out(id, user);
  });

  // 只剩主揪一個人時才能提早封存，不會影響到別人
  route('POST', '/api/events/:id/archive', ({ user, params }) => {
    const id = Number(params.id);
    hostOnly(user, id);
    if (memberIds(id).length > 1) fail(400, '還有其他人在活動裡，時間到了會自動封存');
    q("UPDATE events SET archive_at = ?, sent = 'd1,h1,w7,w1', retry_at = 0, fails = 0 WHERE chat_id = ?").run(now(), id);
    setImmediate(tick);
    return { ok: true };
  });

  // ── 成員變動（server.js 的群組 API 會呼叫）
  /** 主揪不在活動裡了：交給下一位（優先選會參加、比較早加入的人） */
  function ensureHost(chatId) {
    const e = getEvent(chatId);
    if (!e || isMember(e.host_id, chatId)) return;
    const next = q(`SELECT m.user_id FROM chat_members m LEFT JOIN event_rsvp r ON r.chat_id = m.chat_id AND r.user_id = m.user_id
      WHERE m.chat_id = ? ORDER BY (r.answer = 'yes') DESC, m.joined_at, m.rowid LIMIT 1`).get(chatId)?.user_id;
    if (!next) return;
    q('UPDATE events SET host_id = ? WHERE chat_id = ?').run(next, chatId);
    postMessage(chatId, null, 'system', `${getUser(next).display_name} 現在是主揪`);
    notify(next, chatId, '你現在是這個活動的主揪，活動封存後會存到你的筆記', 'You’re now the host. The archive will be saved to your notes.');
  }
  function beforeLeave(chatId) {
    if (getEvent(chatId) && memberIds(chatId).length === 1) fail(400, '只剩你一個人了，請改用「現在封存」，內容才會存到你的筆記');
  }
  function afterLeave(chatId, uid) {
    q('DELETE FROM event_rsvp WHERE chat_id = ? AND user_id = ?').run(chatId, uid);
    ensureHost(chatId);
  }

  // ── 打包
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const linkify = (s) => esc(s).replace(/https?:\/\/(?:(?!&quot;|&lt;|&gt;|&#39;)[^\s])+/g, (u) => `<a href="${u}" rel="noopener noreferrer">${u}</a>`);
  /** 檔名：去掉各系統不能用的字元 */
  function safeName(s, max = 80) {
    const n = [...String(s || '').normalize('NFC').replace(/[\\/:*?"<>|\u0000-\u001f\u007f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '_').replace(/\.{2,}/g, '.').trim()].slice(0, max).join('').toWellFormed().replace(/^[. ]+|[. ]+$/g, '');
    return /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(n) ? '_' + n : n || 'file';
  }
  const HTML_CSS = `body{font:16px/1.6 system-ui,"PingFang TC","Microsoft JhengHei",sans-serif;max-width:760px;margin:0 auto;padding:28px 18px 60px;color:#222;background:#f5f6fa}
h1{font-size:1.6em;margin:0 0 6px}h2{font-size:1.1em;margin:32px 0 10px}.info{background:#fff;border-radius:14px;padding:18px 20px;margin-bottom:20px}.info p{margin:4px 0;white-space:pre-wrap}.muted{color:#6c7280;font-size:.86em}
.day{text-align:center;margin:26px 0 12px;color:#6c7280;font-size:.86em}.sys{text-align:center;color:#6c7280;font-size:.84em;margin:8px 0}.m{background:#fff;border-radius:12px;padding:9px 14px;margin:8px 0;overflow-wrap:anywhere}
.m b{margin-right:8px}.m .x{white-space:pre-wrap}.q{border-left:3px solid #ccd;padding-left:9px;color:#6c7280;font-size:.88em;margin:4px 0}img,video{max-width:100%;max-height:420px;border-radius:10px;display:block;margin-top:6px}img.st{max-width:140px}
.g{display:grid;grid-template-columns:repeat(auto-fill,minmax(130px,1fr));gap:8px}.g img,.g video{width:100%;height:130px;object-fit:cover;margin:0}a{color:#4b5bd4}`;

  const ATT = 'SELECT attachment FROM messages WHERE chat_id = ? AND deleted = 0 AND attachment IS NOT NULL';
  const ALBUM = 'SELECT i.*, a.name AS album FROM album_items i JOIN albums a ON a.id = i.album_id WHERE a.chat_id = ? ORDER BY a.id, i.id';
  function fileUrls(chatId) {
    const urls = new Set();
    for (const r of q(ATT).all(chatId)) { const u = JSON.parse(r.attachment).url; if (u) urls.add(u); }
    for (const r of q(ALBUM).all(chatId)) urls.add(r.url);
    return urls;
  }
  /** 內容有沒有變過：打包前後比對，不一樣就不能刪 */
  function fingerprint(chatId) {
    return JSON.stringify([
      q('SELECT COUNT(*) AS n, MAX(id) AS id, SUM(deleted) AS d, MAX(edited_at) AS e FROM messages WHERE chat_id = ?').get(chatId),
      q('SELECT COUNT(*) AS n, MAX(i.id) AS id FROM album_items i JOIN albums a ON a.id = i.album_id WHERE a.chat_id = ?').get(chatId),
      q('SELECT COUNT(*) AS n, MAX(updated_at) AS u FROM albums WHERE chat_id = ?').get(chatId),
      q('SELECT host_id, starts_at, ends_at, status, archive_at, place, detail FROM events WHERE chat_id = ?').get(chatId), chatName(chatId),
      q('SELECT COUNT(*) AS n FROM event_rsvp WHERE chat_id = ?').get(chatId),
    ]);
  }

  /** 把活動打包成 ZIP，回傳附件資料（url、name、size…） */
  async function buildZip(chatId, en) {
    const e = getEvent(chatId), name = chatName(chatId), tz = e.tz;
    const L = en ? { image: 'Photos', video: 'Videos', audio: 'Voice', file: 'Files', sticker: 'Stickers', album: 'Albums', html: 'Chat history.html' }
      : { image: '照片', video: '影片', audio: '語音', file: '檔案', sticker: '貼圖', album: '相簿', html: '對話紀錄.html' };
    // 空間不夠就不做
    let need = 0;
    for (const u of fileUrls(chatId)) { try { need += fs.statSync(path.join(UPLOAD_DIR, path.basename(u))).size; } catch { /* 檔案不在了 */ } }
    const st = fs.statfsSync(UPLOAD_DIR);
    if (st.bavail * st.bsize < need + SPARE_BYTES) throw new Error('伺服器空間不足');

    const files = new Map();  // url → ZIP 裡的路徑
    const used = new Set();
    const missing = new Set();
    const put = (url, dir, at, label) => {
      if (files.has(url)) return files.get(url).to;
      const src = path.join(UPLOAD_DIR, path.basename(url));
      if (!fs.existsSync(src)) { missing.add(url); return null; }
      const ext = path.extname(url), p = parts(at, tz);
      const base = `${p.year}${p.month}${p.day}-${p.hour}${p.minute} ${safeName(ext && label.toLowerCase().endsWith(ext) ? label.slice(0, -ext.length) : label)}`;
      let to = `${dir}/${base}${ext}`;
      for (let i = 2; used.has(to.toLowerCase()); i++) to = `${dir}/${base} (${i})${ext}`;
      used.add(to.toLowerCase());
      files.set(url, { to, src, at });
      return to;
    };
    const href = (p) => esc(p.split('/').map(encodeURIComponent).join('/'));
    const names = new Map();
    const who = (id) => { if (!names.has(id)) names.set(id, getUser(id)?.display_name || (en ? 'Deleted account' : '已刪除的帳號')); return names.get(id); };
    const gone = en ? '(file no longer available)' : '（檔案已不存在）';
    const media = (type, to, label) => !to ? `<span class="muted">${gone}</span>`
      : type === 'image' || type === 'sticker' ? `<a href="${href(to)}"><img loading="lazy"${type === 'sticker' ? ' class="st"' : ''} src="${href(to)}" alt=""></a>`
      : type === 'video' ? `<video controls preload="none" src="${href(to)}"></video><a href="${href(to)}">${esc(label)}</a>`
      : type === 'audio' ? `<audio controls preload="none" src="${href(to)}"></audio>`
      : `<a href="${href(to)}">${esc(label)}</a>`;

    const members = memberIds(chatId), rsvp = summary(chatId).rsvp;
    const people = { yes: [], maybe: [], no: [], none: [] };
    for (const id of members) people[rsvp[id] || 'none'].push(who(id));
    const PL = en ? { yes: 'Going', maybe: 'Maybe', no: 'Not going', none: 'No reply' } : { yes: '參加', maybe: '不確定', no: '不參加', none: '沒有回覆' };
    const html = [`<!DOCTYPE html><html lang="${en ? 'en' : 'zh-Hant'}"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(name)}</title><style>${HTML_CSS}</style>
<div class="info"><h1>${esc(name)}</h1><p>${esc(rangeText(e, en))}${e.status === 'canceled' ? (en ? ' (canceled)' : '（已取消）') : ''}</p>${e.place ? `<p>${en ? 'Place: ' : '地點：'}${esc(e.place)}</p>` : ''}${e.detail ? `<p>${linkify(e.detail)}</p>` : ''}
<p>${en ? 'Host: ' : '主揪：'}${esc(who(e.host_id))}</p>${Object.entries(people).filter(([, v]) => v.length).map(([k, v]) => `<p>${PL[k]}${en ? ': ' : '：'}${esc(v.join(en ? ', ' : '、'))}</p>`).join('')}<p class="muted">${en ? 'Times are in ' : '時間以這個時區為準：'}${esc(tz)}</p></div>`];

    let last = 0, day = '', count = 0;
    for (;;) {
      const rows = q('SELECT * FROM messages WHERE chat_id = ? AND id > ? ORDER BY id LIMIT 500').all(chatId, last);
      if (!rows.length) break;
      for (const m of rows) {
        last = m.id;
        if (m.deleted) continue; // 收回或被移除的訊息不放進去
        const p = parts(m.created_at, tz);
        if (p.key !== day) { day = p.key; html.push(`<div class="day">${esc(dateText(m.created_at, tz, en))}</div>`); }
        if (m.type === 'system') { html.push(`<div class="sys">${esc(m.text)}</div>`); continue; }
        count++;
        let body = '';
        if (m.reply_to) {
          const r = q('SELECT sender_id, text, type, deleted FROM messages WHERE id = ?').get(m.reply_to);
          if (r) body += `<div class="q">${esc(who(r.sender_id))}${en ? ': ' : '：'}${r.deleted ? (en ? '(unsent)' : '（已收回）') : r.type === 'text' ? esc(clip(r.text, 80)) : `[${L[r.type] || (en ? 'Message' : '訊息')}]`}</div>`;
        }
        if (m.type === 'location') {
          try { const d = JSON.parse(m.text); body += `<a href="https://www.google.com/maps/search/?api=1&amp;query=${Number(d.lat)},${Number(d.lng)}" rel="noopener noreferrer">${esc(d.label || (en ? 'Location' : '位置'))}</a>`; } catch { /* ignore */ }
        } else if (m.attachment) {
          const a = JSON.parse(m.attachment), type = L[m.type] ? m.type : 'file';
          body += media(type, put(a.url, L[type], m.created_at, type === 'file' ? a.name : who(m.sender_id)), a.name);
        } else body += `<div class="x">${linkify(m.text)}</div>`;
        html.push(`<div class="m"><b>${esc(who(m.sender_id))}</b><span class="muted">${p.hm}</span>${body}</div>`);
      }
      await new Promise((r) => setImmediate(r)); // 讓出時間，打包時聊天不會卡住
    }
    let album = null;
    for (const it of q(ALBUM).all(chatId)) {
      if (it.album_id !== album) { if (album !== null) html.push('</div>'); album = it.album_id; html.push(`<h2>${L.album}${en ? ': ' : '：'}${esc(it.album)}</h2><div class="g">`); }
      const to = put(it.url, `${L.album}/${safeName(it.album, 40)}`, it.created_at, who(it.added_by));
      html.push(!to ? `<span class="muted">${gone}</span>` : it.type === 'video' ? `<a href="${href(to)}"><video preload="metadata" src="${href(to)}"></video></a>` : `<a href="${href(to)}"><img loading="lazy" src="${href(to)}" alt=""></a>`);
    }
    if (album !== null) html.push('</div>');
    html.push('</html>');

    const stored = crypto.randomBytes(16).toString('hex') + '.zip';
    const fp = path.join(UPLOAD_DIR, stored), part = fp + '.part'; // .part：中途當機的話，下次啟動會自動清掉
    const zip = await ZipWriter.create(part);
    try {
      await zip.addBuffer(L.html, Buffer.from(html.join('\n'), 'utf8'), dosTime(now(), tz));
      for (const f of files.values()) await zip.addFile(f.to, f.src, dosTime(f.at, tz));
      const size = await zip.finish();
      if ((await fsp.stat(part)).size !== size || zip.entries.length !== files.size + 1) throw new Error('ZIP 檢查沒有通過');
      await fsp.rename(part, fp);
      if (missing.size) console.warn(`活動 ${chatId} 打包：有 ${missing.size} 個檔案已不在伺服器上`);
      return {
        url: '/uploads/' + stored, name: `${safeName(name, 40)} ${parts(e.starts_at, tz).key}.zip`, size, mime: 'application/zip',
        event: { name, startsAt: e.starts_at, endsAt: e.ends_at, place: e.place, canceled: e.status === 'canceled', people: members.length, going: people.yes.slice(0, 50), messages: count, files: files.size },
      };
    } catch (err) { await zip.abort(); await dropPart(part); throw err; }
  }

  // 一次只打包一個，才不會把 NAS 塞滿
  let chain = Promise.resolve();
  const inTurn = (fn) => { const p = chain.then(fn); chain = p.catch(() => {}); return p; };

  /** 封存：打包 → 存進主揪的筆記 → 刪除活動。最後兩步在同一個交易裡，不會只做一半 */
  async function archive(chatId) {
    ensureHost(chatId);
    const e = getEvent(chatId);
    if (!e || e.archive_at > now()) return;
    const before = fingerprint(chatId);
    const att = await buildZip(chatId, isEn(e.host_id));
    const fp = path.join(UPLOAD_DIR, path.basename(att.url));
    const note = q(`SELECT c.id FROM chats c JOIN chat_members m ON m.chat_id = c.id AND m.user_id = ? WHERE c.type = 'note' LIMIT 1`).get(e.host_id)?.id;
    // 打包時又有新訊息、改期、延長、換主揪：這份作廢，晚點重來
    if (!note || fingerprint(chatId) !== before || !isMember(e.host_id, chatId)) { await dropPart(fp); throw new Error(note ? '打包時內容有變動' : '主揪沒有筆記'); }
    const members = memberIds(chatId);
    const urls = [...fileUrls(chatId), q('SELECT avatar FROM chats WHERE id = ?').get(chatId)?.avatar].filter(Boolean);
    let mid;
    db.exec('BEGIN');
    try {
      mid = Number(q(`INSERT INTO messages (chat_id, sender_id, type, text, attachment, created_at) VALUES (?, ?, 'file', '', ?, ?)`).run(note, e.host_id, JSON.stringify(att), now()).lastInsertRowid);
      q('UPDATE chat_members SET last_read_id = ? WHERE chat_id = ? AND user_id = ?').run(mid, note, e.host_id);
      q('UPDATE circles SET chat_id = NULL WHERE chat_id = ?').run(chatId);
      q('DELETE FROM chats WHERE id = ?').run(chatId);
      db.exec('COMMIT');
    } catch (err) { db.exec('ROLLBACK'); await dropPart(fp); throw err; }
    broadcastChat(note, { type: 'message', message: getMsg(mid) });
    for (const uid of members) sendToUser(uid, { type: 'chat_removed', chatId });
    notifyNote(e.host_id, note, att.event.name);
    console.log(`活動 ${chatId} 已封存（${att.event.messages} 則訊息、${att.event.files} 個檔案、${att.size} bytes）`);
    for (const u of urls) { unlinkUploads([u]); await new Promise((r) => setImmediate(r)); }
  }
  function notifyNote(uid, note, name) {
    const en = isEn(uid), base = { icon: '/icon-192.png', chatId: note, tag: 'chat-' + note, badge: unreadTotal(uid) };
    const hidden = { ...base, title: SERVER_NAME, body: en ? 'An event was archived to your notes' : '活動已封存到你的筆記' };
    pushToUser(uid, { ...base, title: clip(name, 60), body: hidden.body }, hidden);
  }

  // ── 自行下載：任何成員都能在封存前打包一份。背景進行，App 每隔幾秒問一次好了沒（Cloudflare 限制單次請求 100 秒）
  const jobs = new Map(); // chatId:語言 → { fp: 內容指紋, state, attachment, at }
  route('POST', '/api/events/:id/export', ({ user, params }) => {
    const id = requireMember(user.id, params.id);
    if (!getEvent(id)) fail(404, '找不到這個活動');
    const en = isEn(user.id), key = `${id}:${en}`, cur = jobs.get(key), mark = fingerprint(id);
    if (cur?.state === 'working') return { state: 'working' };
    if (cur?.state === 'error' && !cur.told) { cur.told = true; fail(507, cur.message); }
    if (cur?.state === 'ready' && (cur.mark === mark || now() - cur.at < 10 * MIN)) return { state: 'ready', attachment: cur.attachment };
    const job = { state: 'working', mark, at: now() };
    jobs.set(key, job);
    inTurn(() => { if (!getEvent(id)) throw new Error('活動已經封存了'); return buildZip(id, en); }).then((a) => {
      q('INSERT INTO event_exports (url, created_at) VALUES (?, ?)').run(a.url, now());
      Object.assign(job, { state: 'ready', attachment: { url: a.url, name: a.name, size: a.size, mime: a.mime }, at: now() });
    }).catch((err) => { console.error('活動打包失敗', id, err.message); Object.assign(job, { state: 'error', message: err.message === '伺服器空間不足' ? err.message : '打包失敗，請稍後再試' }); });
    return { state: 'working' };
  });
  function cleanExports() {
    const old = now() - EXPORT_TTL;
    for (const r of q('SELECT url FROM event_exports WHERE created_at < ?').all(old)) {
      // 有人把這個 ZIP 轉傳到聊天室的話，unlinkUploads 會發現還在用，不會刪
      unlinkUploads([r.url]);
      q('DELETE FROM event_exports WHERE url = ?').run(r.url);
    }
    for (const [k, j] of jobs) if (j.state !== 'working' && j.at < old + HOUR) jobs.delete(k);
  }

  // ── 每分鐘檢查：提醒、封存通知、封存
  const mark = (e, ...keys) => { e.sent = [...new Set([...e.sent.split(',').filter(Boolean), ...keys])].join(','); q('UPDATE events SET sent = ? WHERE chat_id = ?').run(e.sent, e.chat_id); };
  function remind(e) {
    const t = now(), has = (k) => e.sent.split(',').includes(k), id = e.chat_id;
    const going = () => { const no = new Set(q("SELECT user_id FROM event_rsvp WHERE chat_id = ? AND answer = 'no'").all(id).map((r) => r.user_id)); return memberIds(id).filter((u) => !no.has(u)); };
    if (e.status === 'active' && t < e.starts_at) {
      const at = e.place ? `・${e.place}` : '', atEn = e.place ? ` · ${e.place}` : '';
      if (!has('h1') && t >= e.starts_at - HOUR) {
        mark(e, 'd1', 'h1');
        for (const u of going()) notify(u, id, `快開始了：${shortTime(e.starts_at, e.tz)}${at}`, `Starting soon: ${shortTime(e.starts_at, e.tz, true)}${atEn}`);
      } else if (!has('d1') && t >= e.starts_at - DAY) {
        mark(e, 'd1');
        for (const u of going()) notify(u, id, `活動提醒：${shortTime(e.starts_at, e.tz)}${at}`, `Reminder: ${shortTime(e.starts_at, e.tz, true)}${atEn}`);
      }
    }
    const left = (k, zh, en) => {
      const host = getUser(e.host_id)?.display_name || '';
      postMessage(id, null, 'system', `這個活動${zh}後封存，對話和檔案會存到主揪 ${host} 的筆記`);
      for (const u of memberIds(id)) notify(u, id, u === e.host_id ? `活動${zh}後封存，內容會存到你的筆記` : `活動${zh}後封存並移除。想保留內容，可以先下載`,
        u === e.host_id ? `Archives in ${en}. The content will be saved to your notes.` : `This event will be archived and removed in ${en}. Download it first if you want a copy.`);
      mark(e, ...k);
    };
    if (!has('w1') && t >= e.archive_at - DAY) {
      // 伺服器停機錯過了最後通知：補送，並且至少再留一天讓大家下載
      if (e.archive_at - t < DAY - HOUR) { e.archive_at = t + DAY; q('UPDATE events SET archive_at = ? WHERE chat_id = ?').run(e.archive_at, id); pushChatToMembers(id); }
      left(['w7', 'w1'], ' 1 天', '1 day');
    } else if (!has('w7') && t >= e.archive_at - 7 * DAY) left(['w7'], ' 7 天', '7 days');
  }
  let ticking = false;
  async function tick() {
    if (ticking) return;
    ticking = true;
    try {
      for (const e of q("SELECT * FROM events WHERE archive_at <= ? OR (status = 'active' AND starts_at > ? AND starts_at <= ?)").all(now() + 7 * DAY, now(), now() + DAY)) {
        try { remind(e); } catch (err) { console.error(err); }
      }
      for (const { chat_id: id } of q('SELECT chat_id FROM events WHERE archive_at <= ? AND retry_at <= ? ORDER BY archive_at').all(now(), now())) {
        try { await inTurn(() => archive(id)); }
        catch (err) {
          console.error(`活動 ${id} 封存失敗，之後再試：${err.message}`);
          const e = getEvent(id);
          if (!e) continue;
          // 10 分鐘、1 小時，之後每 6 小時再試；第三次失敗時通知管理員
          q('UPDATE events SET fails = fails + 1, retry_at = ? WHERE chat_id = ?').run(now() + [10 * MIN, HOUR][e.fails] || now() + 6 * HOUR, id);
          if (e.fails === 2) for (const a of q("SELECT id FROM users WHERE role = 'admin'").all()) {
            const p = { title: SERVER_NAME, body: isEn(a.id) ? 'An event could not be archived. Check the server’s disk space.' : '有活動無法封存，請檢查伺服器空間', icon: '/icon-192.png', tag: 'event-fail', badge: unreadTotal(a.id) };
            pushToUser(a.id, p, p);
          }
        }
      }
      cleanExports();
    } catch (err) { console.error(err); }
    finally { ticking = false; }
  }
  setInterval(tick, Number(process.env.EVENT_TICK_MS) || MIN).unref();
  setTimeout(tick, 5000).unref();

  return { summary, isEvent: (id) => !!getEvent(id), isHost: (uid, id) => getEvent(id)?.host_id === uid, canInvite, notifyInvited: (id, from, ids) => notifyInvited(getEvent(id), from, ids), ensureHost, beforeLeave, afterLeave };
};
