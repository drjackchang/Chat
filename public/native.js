'use strict';
/* ───────────── LinkUp iOS App（Capacitor）整合 ─────────────
 * 在 App 裡執行時，網頁版的功能換成原生版本：
 *   推播 → Apple 原生推播（APNs）、未讀徽章 → App 圖示數字、下載檔案 → 系統分享／預覽。
 * 在一般瀏覽器裡這個檔案什麼都不做。
 * 注意：此檔在 app.js 之前載入，頂層程式碼不能使用 S / R。
 */
const Cap = window.Capacitor;
const NATIVE = !!Cap?.isNativePlatform?.();
const nativePlugin = (name) => Cap?.Plugins?.[name];
// S 是 app.js 裡的 const（不在 window 上），執行時才存在
const appReady = () => typeof S !== 'undefined' && !!S.me;
let apnsWaiter = null;     // 等待 registration 事件
let pendingNativeChat = 0; // 冷啟動時點通知進來，登入完成後再開

if (NATIVE) {
  document.documentElement.classList.add('native');
  const P = nativePlugin('PushNotifications');
  P?.addListener('registration', ({ value }) => {
    localStorage.setItem('linkup.apns', value);
    apnsWaiter?.resolve(value); apnsWaiter = null;
  });
  P?.addListener('registrationError', (err) => { apnsWaiter?.reject(new Error(err?.error || '註冊推播失敗')); apnsWaiter = null; });
  P?.addListener('pushNotificationActionPerformed', ({ notification }) => {
    const id = Number(notification?.data?.chatId);
    if (!id) return;
    if (appReady()) { (S.chats.has(id) ? Promise.resolve() : loadChats()).then(() => openChat(id)); }
    else pendingNativeChat = id;
  });
  // App 回到前景：清掉通知中心裡這個 App 的通知，並重新同步聊天室
  nativePlugin('App')?.addListener('appStateChange', ({ isActive }) => {
    if (!isActive) return;
    P?.removeAllDeliveredNotifications?.().catch?.(() => {});
    if (appReady()) { loadChats().then(() => { renderChatList(); updateBadges(); }).catch(() => {}); if (S.ws?.readyState !== WebSocket.OPEN) connectWS(); }
  });
  // 下載：WebView 不支援 <a download>，改用系統瀏覽器預覽（可分享、存到檔案）
  document.addEventListener('click', (e) => {
    const a = e.target.closest?.('a[download], a[href^="/uploads/"]');
    if (!a) return;
    e.preventDefault();
    const url = new URL(a.getAttribute('href'), location.href).href;
    const B = nativePlugin('Browser');
    if (B) B.open({ url, presentationStyle: 'popover' }).catch(() => {});
    else window.open(url, '_blank');
  }, true);
}

/** App 圖示上的未讀數 */
function setAppBadge(n) {
  if (NATIVE) { nativePlugin('Badge')?.set({ count: n }).catch?.(() => {}); return; }
  navigator.setAppBadge?.(n).catch?.(() => {});
}

/** 取得 APNs 裝置 token（第一次會跳出系統的通知權限詢問） */
async function nativeEnablePush({ quiet = false } = {}) {
  const P = nativePlugin('PushNotifications');
  if (!P) { if (!quiet) toast('這個 App 版本不支援推播，請更新 App'); return false; }
  if (S.config.apns === false) { if (!quiet) toast('伺服器尚未設定 Apple 推播，請管理員參考 mobile/README.md', 6000); return false; }
  let perm = await P.checkPermissions();
  if (perm.receive !== 'granted' && perm.receive !== 'denied') perm = await P.requestPermissions();
  if (perm.receive !== 'granted') {
    if (!quiet) toast('通知權限被關閉了，請到 iPhone「設定 → 通知 → LinkUp」開啟', 6000);
    return false;
  }
  try {
    const token = await new Promise((resolve, reject) => {
      apnsWaiter = { resolve, reject };
      setTimeout(() => { if (apnsWaiter) { apnsWaiter = null; reject(new Error('等候 Apple 推播服務逾時')); } }, 20000);
      P.register().catch(reject);
    });
    await api('POST', '/api/push/apns', { token, preview: S.settings.pushPreview !== false });
    return true;
  } catch (e) {
    if (!quiet) toast('開啟推播失敗：' + e.message, 5000);
    return false;
  }
}
async function nativeDisablePush(token = S.token) {
  const t = localStorage.getItem('linkup.apns');
  if (!t || !token) return;
  await fetch('/api/push/apns/unregister', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
    body: JSON.stringify({ token: t }),
  }).catch(() => {});
}
/** 登入完成後：開啟冷啟動時點的通知 */
function openPendingNativeChat() {
  if (!pendingNativeChat) return;
  const id = pendingNativeChat; pendingNativeChat = 0;
  (S.chats.has(id) ? Promise.resolve() : loadChats()).then(() => S.chats.has(id) && openChat(id));
}
