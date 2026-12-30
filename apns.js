'use strict';
/* ───────────── Apple 推播（APNs）─────────────
 * iOS App 用的原生推播，不需要任何套件：
 * Node 內建 http2 連 api.push.apple.com，用 .p8 金鑰簽 ES256 JWT。
 *
 * 需要的環境變數：
 *   APNS_KEY_ID     金鑰 ID（10 碼，在 Apple Developer → Keys 看得到）
 *   APNS_TEAM_ID    Team ID（10 碼）
 *   APNS_BUNDLE_ID  App 的 Bundle ID，例如 com.example.lian
 *   APNS_KEY_FILE   .p8 檔的路徑（或用 APNS_KEY 直接放檔案內容）
 */
const http2 = require('http2');
const crypto = require('crypto');
const fs = require('fs');

const HOSTS = {
  production: process.env.APNS_ENDPOINT || 'https://api.push.apple.com',
  sandbox: process.env.APNS_SANDBOX_ENDPOINT || process.env.APNS_ENDPOINT || 'https://api.sandbox.push.apple.com',
};

function loadKey() {
  let pem = process.env.APNS_KEY || '';
  if (!pem && process.env.APNS_KEY_FILE) {
    try { pem = fs.readFileSync(process.env.APNS_KEY_FILE, 'utf8'); } catch (e) { console.warn('讀不到 APNs 金鑰檔：', e.message); }
  }
  pem = pem.replace(/\\n/g, '\n').trim();
  if (!pem) return null;
  try { return crypto.createPrivateKey(pem); } catch (e) { console.warn('APNs 金鑰格式錯誤：', e.message); return null; }
}

const key = loadKey();
const keyId = process.env.APNS_KEY_ID || '';
const teamId = process.env.APNS_TEAM_ID || '';
const bundleId = process.env.APNS_BUNDLE_ID || '';
const enabled = !!(key && keyId && teamId && bundleId);

// ── JWT：Apple 規定 20–60 分鐘內要換新，這裡每 50 分鐘換一次
let jwt = null, jwtAt = 0;
const b64u = (x) => Buffer.from(x).toString('base64url');
function authToken() {
  const nowSec = Math.floor(Date.now() / 1000);
  if (jwt && nowSec - jwtAt < 50 * 60) return jwt;
  const head = b64u(JSON.stringify({ alg: 'ES256', kid: keyId }));
  const body = b64u(JSON.stringify({ iss: teamId, iat: nowSec }));
  const sig = crypto.sign('sha256', Buffer.from(`${head}.${body}`), { key, dsaEncoding: 'ieee-p1363' });
  jwt = `${head}.${body}.${b64u(sig)}`; jwtAt = nowSec;
  return jwt;
}

// ── 每個主機保持一條 HTTP/2 連線，斷了自動重連
const sessions = {};
function session(env) {
  const s = sessions[env];
  if (s && !s.closed && !s.destroyed) return s;
  const ns = http2.connect(HOSTS[env]);
  ns.usedAt = Date.now();
  ns.on('error', () => {});
  ns.on('close', () => { if (sessions[env] === ns) delete sessions[env]; });
  ns.setTimeout(10 * 60e3, () => ns.close());
  sessions[env] = ns;
  return ns;
}

// 閒置一陣子的連線可能已經被路由器或 Apple 默默切斷，直接送會卡到逾時：先 ping 確認，沒回應就換一條新的
async function liveSession(env) {
  const s = session(env);
  if (Date.now() - s.usedAt > 30e3) {
    const alive = await new Promise((resolve) => {
      const timer = setTimeout(() => resolve(false), 2000);
      try { s.ping((err) => { clearTimeout(timer); resolve(!err); }); } catch { clearTimeout(timer); resolve(false); }
    });
    if (!alive) drop(env, s);
  }
  const live = session(env);
  live.usedAt = Date.now();
  return live;
}
function drop(env, s) { if (sessions[env] === s) delete sessions[env]; s.destroy(); }

async function request(env, token, payload, collapseId, opts = {}) {
  const ns = await liveSession(env);
  return new Promise((resolve) => {
    let req;
    try {
      req = ns.request({
        ':method': 'POST', ':path': `/3/device/${token}`,
        authorization: `bearer ${authToken()}`,
        'apns-topic': opts.topic || bundleId, 'apns-push-type': opts.pushType || 'alert', 'apns-priority': '10',
        'apns-expiration': String(Math.floor(Date.now() / 1000) + (opts.ttl || 86400)),
        ...(collapseId ? { 'apns-collapse-id': collapseId } : {}),
        'content-type': 'application/json',
      });
    } catch (e) { return resolve({ status: 0, reason: e.message }); }
    let status = 0, data = '';
    req.setTimeout(10000, () => { resolve({ status: 0, reason: 'timeout' }); drop(env, ns); });
    req.on('response', (h) => { status = h[':status']; });
    req.on('data', (c) => { data += c; });
    req.on('end', () => {
      let reason = '';
      try { reason = data ? JSON.parse(data).reason : ''; } catch { /* ignore */ }
      if (status === 403 && reason === 'ExpiredProviderToken') jwt = null; // 下次重新簽
      resolve({ status, reason: reason || (status ? '' : '連線中斷') });
    });
    req.on('error', (e) => resolve({ status: 0, reason: e.message }));
    req.end(JSON.stringify(payload));
  });
}

/**
 * 送出一則推播。
 * env 未知時先試正式環境，若回 BadDeviceToken 再試測試環境（Xcode 直接安裝的版本用測試環境）。
 * opts（選用）：{ pushType: 'voip', topic: '<bundle>.voip', ttl: 秒 }，來電用的 VoIP 推播。
 * 回傳 { ok, env, gone }：gone 代表這個 token 已失效，應該刪除。
 */
async function send(token, env, payload, collapseId, opts) {
  if (!enabled) return { ok: false, gone: false, reason: 'APNs 尚未設定' };
  const order = env === 'sandbox' ? ['sandbox'] : env === 'production' ? ['production'] : ['production', 'sandbox'];
  let last = null;
  for (const e of order) {
    const r = await request(e, token, payload, collapseId, opts);
    if (r.status === 200) return { ok: true, env: e, gone: false };
    last = r;
    if (r.status === 400 && r.reason === 'BadDeviceToken' && order.length > 1) continue;
    break;
  }
  const gone = last.status === 410 || (last.status === 400 && last.reason === 'BadDeviceToken');
  if (!gone) console.warn('APNs 推播失敗', last.status, last.reason);
  // retry：暫時性的問題（連線中斷、逾時、Apple 忙碌），呼叫端可以稍後再送
  const retry = !last.status || last.status === 429 || last.status >= 500 || last.reason === 'ExpiredProviderToken';
  return { ok: false, gone, retry, reason: last.reason };
}

/** 把共用的通知內容轉成 APNs 格式 */
function toApns({ title, body, badge, chatId, threadId, open }) {
  const aps = { alert: { title, body }, sound: 'default' };
  if (typeof badge === 'number') aps.badge = badge;
  if (threadId) aps['thread-id'] = threadId;
  return { aps, chatId: chatId || null, ...(open ? { open } : {}) };
}

function close() { for (const s of Object.values(sessions)) s.close(); }

module.exports = { enabled, send, toApns, close, bundleId };
