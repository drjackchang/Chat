'use strict';
/* ───────────── Firebase Cloud Messaging（FCM）─────────────
 * Android App 用的原生推播（Android 的 WebView 不支援 Web Push）。不需要任何套件：
 * 用服務帳戶金鑰簽 RS256 JWT 換取 OAuth 存取權杖，再呼叫 FCM HTTP v1 API。
 *
 * 需要的環境變數（二選一）：
 *   FCM_SERVICE_ACCOUNT_FILE  服務帳戶金鑰 JSON 檔的路徑（Firebase 主控台 → 專案設定 → 服務帳戶 → 產生新的私密金鑰）
 *   FCM_SERVICE_ACCOUNT       直接放 JSON 內容
 * 選用：FCM_PROJECT_ID（預設用金鑰裡的 project_id）
 */
const crypto = require('crypto');
const fs = require('fs');

const SCOPE = 'https://www.googleapis.com/auth/firebase.messaging';

function loadAccount() {
  let raw = process.env.FCM_SERVICE_ACCOUNT || '';
  if (!raw && process.env.FCM_SERVICE_ACCOUNT_FILE) {
    try { raw = fs.readFileSync(process.env.FCM_SERVICE_ACCOUNT_FILE, 'utf8'); } catch (e) { console.warn('讀不到 FCM 服務帳戶金鑰檔：', e.message); }
  }
  if (!raw.trim()) return null;
  try {
    const a = JSON.parse(raw);
    const key = crypto.createPrivateKey(String(a.private_key || '').replace(/\\n/g, '\n'));
    if (!a.client_email) throw new Error('缺少 client_email');
    return { email: a.client_email, key, tokenUri: a.token_uri || 'https://oauth2.googleapis.com/token', projectId: process.env.FCM_PROJECT_ID || a.project_id };
  } catch (e) { console.warn('FCM 服務帳戶金鑰格式錯誤：', e.message); return null; }
}

const account = loadAccount();
const enabled = !!(account && account.projectId);
const projectId = account?.projectId || '';
const ENDPOINT = process.env.FCM_ENDPOINT || 'https://fcm.googleapis.com';

// ── OAuth 存取權杖：有效 1 小時，提前 5 分鐘換新；同時多個請求只換一次
let access = null, accessExp = 0, accessPending = null;
const b64u = (x) => Buffer.from(x).toString('base64url');
async function accessToken() {
  if (access && Date.now() < accessExp - 5 * 60e3) return access;
  if (accessPending) return accessPending;
  accessPending = (async () => {
    const iat = Math.floor(Date.now() / 1000);
    const head = b64u(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
    const body = b64u(JSON.stringify({ iss: account.email, scope: SCOPE, aud: account.tokenUri, iat, exp: iat + 3600 }));
    const sig = crypto.sign('sha256', Buffer.from(`${head}.${body}`), account.key);
    const r = await fetch(account.tokenUri, {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${head}.${body}.${b64u(sig)}` }),
      signal: AbortSignal.timeout(15000),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.access_token) throw new Error(`取得 FCM 存取權杖失敗 ${r.status} ${j.error_description || j.error || ''}`.trim());
    access = j.access_token; accessExp = Date.now() + (Number(j.expires_in) || 3600) * 1000;
    return access;
  })().finally(() => { accessPending = null; });
  return accessPending;
}

/**
 * 送出一則推播。回傳 { ok, gone, reason }：gone 代表這個 token 已失效（App 被移除、重新安裝），應該刪除。
 */
async function send(token, message) {
  if (!enabled) return { ok: false, gone: false, reason: 'FCM 尚未設定' };
  let r, j;
  try {
    r = await fetch(`${ENDPOINT}/v1/projects/${encodeURIComponent(projectId)}/messages:send`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${await accessToken()}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: { ...message, token } }),
      signal: AbortSignal.timeout(15000),
    });
    j = await r.json().catch(() => ({}));
  } catch (e) { console.warn('FCM 推播失敗', e.message); return { ok: false, gone: false, retry: true, reason: e.message }; }
  if (r.ok) return { ok: true, gone: false };
  if (r.status === 401) access = null; // 權杖被撤銷，下次重新取得
  const code = (j.error?.details || []).map((d) => d.errorCode).find(Boolean) || j.error?.status || '';
  const reason = `${code} ${j.error?.message || ''}`.trim();
  // UNREGISTERED（404）：token 已失效；INVALID_ARGUMENT 且訊息提到 token：格式錯誤
  const gone = code === 'UNREGISTERED' || r.status === 404 || (code === 'INVALID_ARGUMENT' && /registration token/i.test(j.error?.message || ''));
  if (!gone) console.warn('FCM 推播失敗', r.status, reason);
  // retry：暫時性的問題（權杖剛過期、Firebase 忙碌），呼叫端可以稍後再送
  return { ok: false, gone, retry: r.status === 401 || r.status === 429 || r.status >= 500, reason };
}

/** 把共用的通知內容轉成 FCM 格式（data 的值必須都是字串） */
function toFcm({ title, body, badge, chatId, tag, call, open }) {
  const notification = { tag: tag || undefined, channel_id: call ? 'calls' : 'messages', default_sound: true };
  if (typeof badge === 'number') notification.notification_count = badge;
  const data = { chatId: chatId ? String(chatId) : '' };
  if (call) data.call = '1';
  if (open) data.open = String(open);
  if (typeof badge === 'number') data.badge = String(badge);
  return {
    notification: { title: String(title || ''), body: String(body || '') },
    data,
    android: { priority: 'high', ttl: call ? '60s' : '604800s', notification },
  };
}

module.exports = { enabled, send, toFcm, projectId };
