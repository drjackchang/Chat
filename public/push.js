'use strict';
/* ───────────── Lian 推播通知（Web Push） ───────────── */

const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const pushSupported = () => NATIVE || ('serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window);
const pushActive = () => S.settings.push && pushSupported() && (NATIVE || Notification.permission === 'granted');

/** 回傳為什麼不能開推播（null 代表可以） */
function pushBlocker() {
  if (NATIVE) return null;
  if (!window.isSecureContext) return '推播需要 HTTPS 連線（或 localhost）。請照 DEPLOY.md 設定 Cloudflare Tunnel 或反向代理。';
  if (isIOS() && !isStandalone()) return 'iPhone／iPad 請先在 Safari 按「分享 → 加入主畫面」，再從主畫面打開 Lian 開啟推播（需 iOS 16.4 以上）。';
  if (!pushSupported()) return '這個瀏覽器不支援推播通知。';
  return null;
}

function b64ToU8(b64) {
  const s = (b64 + '='.repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
}
const sameKey = (buf, b64) => {
  if (!buf) return false;
  const a = new Uint8Array(buf), b = b64ToU8(b64);
  return a.length === b.length && a.every((v, i) => v === b[i]);
};
async function currentPushSub() {
  if (NATIVE || !pushSupported()) return null;
  const reg = await navigator.serviceWorker.ready;
  return reg.pushManager.getSubscription();
}

/** 請求權限 → 訂閱推播服務 → 把訂閱交給 Lian 伺服器 */
async function enablePush({ quiet = false } = {}) {
  if (NATIVE) return nativeEnablePush({ quiet });
  const why = pushBlocker();
  if (why) { if (!quiet) toast(why, 6000); return false; }
  const perm = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();
  if (perm !== 'granted') { if (!quiet) toast('通知權限被拒絕，請到瀏覽器（或系統）設定裡允許 Lian 通知', 5000); return false; }
  try {
    const reg = await navigator.serviceWorker.ready;
    const { publicKey } = await api('GET', '/api/push/key');
    let sub = await reg.pushManager.getSubscription();
    if (sub && !sameKey(sub.options?.applicationServerKey, publicKey)) { await sub.unsubscribe(); sub = null; }
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToU8(publicKey) });
    await api('POST', '/api/push/subscribe', { subscription: sub.toJSON(), preview: S.settings.pushPreview !== false });
    return true;
  } catch (e) {
    if (!quiet) toast('開啟推播失敗：' + e.message, 5000);
    return false;
  }
}
async function disablePush(token = S.token) {
  if (NATIVE) return nativeDisablePush(token);
  const sub = await currentPushSub().catch(() => null);
  if (!sub) return;
  await fetch('/api/push/unsubscribe', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
    body: JSON.stringify({ endpoint: sub.endpoint }),
  }).catch(() => {});
  await sub.unsubscribe().catch(() => {});
}
/** 每次開 App 時重新同步（訂閱可能被瀏覽器更換）。
 *  手機 App 第一次登入時自動開啟推播（像 LINE 一樣裝好就收得到）；只做一次，之後使用者自己關掉就尊重。
 *  系統通知權限被拒絕或登記失敗時，把開關改回關閉，設定頁才不會顯示已開啟。 */
function syncPush() {
  if (NATIVE && !localStorage.getItem('linkup.pushAuto')) {
    localStorage.setItem('linkup.pushAuto', '1');
    if (!S.settings.push) {
      S.settings.push = true; saveSettings();
      enablePush({ quiet: true }).then((ok) => {
        if (ok) return;
        S.settings.push = false; saveSettings();
        if (S.view === 'settings') renderSide();
      });
      return;
    }
  }
  if (pushActive()) enablePush({ quiet: true });
}

async function testPush() {
  try {
    const r = await api('POST', '/api/push/test');
    const failed = r.failed?.length ? `\n失敗：${r.failed.join('、')}` : '';
    toast((r.sent ? `已送出測試通知到 ${r.sent}／${r.total} 台裝置` : '送出失敗，請重新開啟推播再試一次') + failed, failed ? 9000 : 4000);
  } catch (e) { toast(e.message, 4000); }
}

if (!NATIVE && 'serviceWorker' in navigator) {
  navigator.serviceWorker.addEventListener('message', (e) => {
    if (e.data?.type === 'open-chat' && S.me) {
      const id = Number(e.data.chatId);
      (S.chats.has(id) ? Promise.resolve() : loadChats()).then(() => openChat(id));
    }
    if (e.data?.type === 'push-resubscribe' && S.me) syncPush();
  });
}

/** 從通知點進來（/?chat=123）時直接開那個聊天室 */
function openChatFromUrl() {
  const id = Number(new URLSearchParams(location.search).get('chat'));
  if (!id) return;
  history.replaceState(null, '', '/');
  if (S.chats.has(id)) openChat(id);
}

/** 設定頁的推播卡片 */
function pushSettingsCard(toggle) {
  const why = pushBlocker();
  const on = pushActive();
  return h('div', { class: 'card' }, h('h4', {}, '推播通知'),
    toggle('push', NATIVE ? '新訊息通知' : '關掉網頁也收得到', why ? '目前無法使用，原因見下方' : NATIVE ? 'App 關閉或手機鎖定時，新訊息會跳通知' : '手機鎖定、瀏覽器關閉時，新訊息也會跳通知', async (v) => {
      if (v) { const ok = await enablePush(); if (ok) toast('推播已開啟'); return ok; }
      await disablePush(); return true;
    }),
    toggle('pushPreview', '通知顯示訊息內容', '關閉後只顯示「你有一則新訊息」，適合重視隱私', async () => { if (pushActive()) await enablePush({ quiet: true }); return true; }),
    toggle('sound', '提示音', 'App 開著時收到新訊息播放音效，點下方選擇並試聽', () => true),
    S.settings.sound ? soundPicker() : null,
    S.settings.sound ? h('p', { class: 'push-why sound-note' }, '手機鎖定或 App 關閉時跳出的通知，聲音由手機系統決定（可到手機的「設定 → 通知」調整）。') : null,
    why ? h('p', { class: 'push-why' }, why) : null,
    on ? h('div', { style: { marginTop: '10px' } }, h('button', { class: 'btn small', onclick: testPush }, '傳送測試通知')) : null,
    !NATIVE && !why && Notification.permission === 'denied' ? h('p', { class: 'push-why' }, '你之前封鎖了通知，請到瀏覽器網址列左邊的「網站設定」把通知改成允許。') : null);
}
