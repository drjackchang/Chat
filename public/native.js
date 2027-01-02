'use strict';
/* ───────────── Lian iOS／Android App（Capacitor）整合 ─────────────
 * 在 App 裡執行時，網頁版的功能換成原生版本：
 *   推播 → iOS 用 Apple 原生推播（APNs）、Android 用 Firebase（FCM）；
 *   未讀徽章 → App 圖示數字；下載檔案 → 系統分享／預覽。
 * 在一般瀏覽器裡這個檔案什麼都不做。
 * 注意：此檔在 app.js 之前載入，頂層程式碼不能使用 S / R。
 */
const Cap = window.Capacitor;
const NATIVE = !!Cap?.isNativePlatform?.();
const nativePlugin = (name) => Cap?.Plugins?.[name];
const ANDROID = NATIVE && Cap?.getPlatform?.() === 'android';
// 依平台選推播服務：Android → FCM，iOS → APNs（伺服器 API、本機記住的 token、設定名稱都不同）
const PUSH_SVC = ANDROID
  ? { api: '/api/push/fcm', store: 'linkup.fcm', enabled: 'fcm',
    notSet: '伺服器尚未設定 Android 推播，請管理員參考 mobile/README.md',
    denied: '通知權限被關閉了，請到手機「設定 → 應用程式 → Lian → 通知」開啟',
    timeout: '等候 Firebase 推播服務逾時' }
  : { api: '/api/push/apns', store: 'linkup.apns', enabled: 'apns',
    notSet: '伺服器尚未設定 Apple 推播，請管理員參考 mobile/README.md',
    denied: '通知權限被關閉了，請到 iPhone「設定 → 通知 → Lian」開啟',
    timeout: '等候 Apple 推播服務逾時' };
// S 是 app.js 裡的 const（不在 window 上），執行時才存在
const appReady = () => typeof S !== 'undefined' && !!S.me;
let apnsWaiter = null;     // 等待 registration 事件
let pendingNativeChat = 0; // 冷啟動時點通知進來，登入完成後再開
let pendingNativeFriends = false; // 同上，點的是好友通知
let pushSyncAt = 0;        // 上次成功登記推播的時間
let nativeAutoAnswer = null; // 在原生來電畫面按了「接聽」：{ id, exp }，等網頁收到這通來電就自動接起

if (NATIVE) {
  document.documentElement.classList.add('native');
  if (ANDROID) document.documentElement.classList.add('android');
  const P = nativePlugin('PushNotifications');
  // Android 8 以上通知要有頻道：一般訊息、來電（最高重要性，會跳出橫幅並響鈴）
  if (ANDROID && P?.createChannel) {
    P.createChannel({ id: 'messages', name: '新訊息', description: '聊天室的新訊息', importance: 4, visibility: 0, vibration: true }).catch?.(() => {});
    P.createChannel({ id: 'calls', name: '來電', description: '語音與視訊來電', importance: 5, visibility: 1, vibration: true }).catch?.(() => {});
  }
  P?.addListener('registration', ({ value }) => {
    const changed = localStorage.getItem(PUSH_SVC.store) !== value;
    localStorage.setItem(PUSH_SVC.store, value);
    if (apnsWaiter) { apnsWaiter.resolve(value); apnsWaiter = null; }
    // 系統自己換了 token（或逾時後才拿到）：馬上重新登記，不然伺服器會一直送到舊的
    else if ((changed || !pushSyncAt) && appReady() && S.settings.push) registerNativeToken(value).catch(() => {});
  });
  P?.addListener('registrationError', (err) => { apnsWaiter?.reject(new Error(err?.error || '註冊推播失敗')); apnsWaiter = null; });
  P?.addListener('pushNotificationActionPerformed', ({ notification }) => {
    if (notification?.data?.open === 'friends') {
      if (appReady()) openFriendsPage(); else pendingNativeFriends = true;
      return;
    }
    const id = Number(notification?.data?.chatId);
    if (!id) return;
    if (appReady()) { (S.chats.has(id) ? Promise.resolve() : loadChats()).then(() => openChat(id)); }
    else pendingNativeChat = id;
  });
  // 原生來電畫面（Android）按「接聽」：App 冷啟動時用 getPendingAction 取得，已在背景時收到 callAction 事件
  if (ANDROID) {
    const LC = nativePlugin('LianCall');
    LC?.addListener?.('callAction', nativeCallAction);
    LC?.getPendingAction?.().then?.((a) => { if (a?.callId) nativeCallAction(a); }).catch?.(() => {});
  }
  // Android 返回鍵：先交給 app.js 的 handleBack 關掉最上層的畫面；沒東西可關就退到背景（不結束 App，保留登入與連線）。
  // 有註冊這個監聽，Capacitor 就不會再用預設行為（直接關閉 App）。
  if (ANDROID) nativePlugin('App')?.addListener('backButton', () => {
    if (typeof handleBack === 'function' && handleBack()) return;
    nativePlugin('App')?.minimizeApp?.();
  });
  // App 回到前景：清掉通知中心裡這個 App 的通知，並重新同步聊天室
  nativePlugin('App')?.addListener('appStateChange', ({ isActive }) => {
    if (!isActive) return;
    refreshNativeBars();
    recheckNativePush();
    P?.removeAllDeliveredNotifications?.().catch?.(() => {});
    if (appReady()) { loadChats().then(() => { renderChatList(); updateBadges(); }).catch(() => {}); if (S.ws?.readyState !== WebSocket.OPEN) connectWS(); }
  });
  // 下載：WebView 不支援 <a download>，交給 nativeDownload（存到手機；舊版 App 退回分享選單或系統瀏覽器）
  document.addEventListener('click', (e) => {
    const a = e.target.closest?.('a[download], a[href^="/uploads/"]');
    if (!a) return;
    e.preventDefault();
    nativeDownload(a.getAttribute('href'), a.getAttribute('download'));
  }, true);
}

const fileUrl = (href) => new URL(href, location.href).href;
const fileName = (url, name) => name || decodeURIComponent(url.split('/').pop().split('?')[0]);
/** 原生 App 的檔案外掛（LianFiles）。同一個檔案的同一個動作進行中就提示稍候，不重複開；
 *  分享選單有時不會回報結束，所以不能一直鎖著（以前會讓之後的下載、分享全部沒反應）：過了時限，或從別的 App 回來就能再按 */
const fileOps = new Map(); // 「動作 網址」→ { until }
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') for (const k of fileOps.keys()) if (k.startsWith('share ')) fileOps.delete(k);
});
async function withFiles(action, url, fn) {
  const F = nativePlugin('LianFiles');
  if (!F) return false;
  const key = `${action} ${url}`;
  if (fileOps.get(key)?.until > Date.now()) { toast('檔案還在準備，請稍候…'); return true; }
  const op = { until: Date.now() + (action === 'share' ? 12000 : 60000) };
  fileOps.set(key, op);
  let tip = null;
  const slow = setTimeout(() => { tip = toast(action === 'share' ? '準備檔案中…' : '下載中…', 12000); }, 400);
  try { await fn(F); } catch (err) { toast(err?.message || (action === 'share' ? '無法分享' : '下載失敗')); }
  finally { clearTimeout(slow); tip?.remove(); if (fileOps.get(key) === op) fileOps.delete(key); }
  return true;
}
/** 下載到手機：Android 存到相簿／下載資料夾，iOS 照片影片存到「照片」；做不到時改開分享選單 */
async function nativeDownload(href, name) {
  const url = fileUrl(href), n = fileName(url, name);
  const done = await withFiles('save', url, async (F) => {
    if (F.save) {
      try {
        const r = await F.save({ url, name: n });
        toast(r?.folder === 'photos' ? '已存到「照片」' : /Pictures|Movies/.test(r?.folder || '') ? '開始下載，完成後在相簿的「Lian」裡' : '開始下載，完成後在「下載」的 Lian 資料夾裡');
        return;
      } catch (err) {
        if (err?.code !== 'UNSUPPORTED') throw err;
      }
    }
    await F.share({ url, name: n });
  });
  if (done) return;
  const B = nativePlugin('Browser');
  if (B) B.open({ url, presentationStyle: 'popover' }).catch(() => {});
  else window.open(url, '_blank');
}
/** 分享（傳給其他 App）；舊版 App 沒有檔案外掛時回傳 false */
async function nativeShareFile(href, name) {
  const url = fileUrl(href), n = fileName(url, name);
  return withFiles('share', url, (F) => F.share({ url, name: n }));
}

/** App 圖示上的未讀數 */
function setAppBadge(n) {
  if (NATIVE) { nativePlugin('Badge')?.set({ count: n }).catch?.(() => {}); return; }
  navigator.setAppBadge?.(n).catch?.(() => {});
}

/** 向系統要推播 token；同時要好幾次時共用同一個結果，才不會互相蓋掉而逾時 */
let tokenPending = null;
function nativePushToken() {
  return tokenPending ||= new Promise((resolve, reject) => {
    const mine = apnsWaiter = { resolve, reject };
    setTimeout(() => { if (apnsWaiter === mine) apnsWaiter = null; reject(new Error(PUSH_SVC.timeout)); }, 20000);
    nativePlugin('PushNotifications').register().catch(reject);
  }).finally(() => { tokenPending = null; });
}
async function registerNativeToken(token) {
  const callUi = await nativeHasCallUi();
  await api('POST', PUSH_SVC.api, { token, preview: S.settings.pushPreview !== false, ...(ANDROID ? { callUi } : {}) });
  pushSyncAt = Date.now();
  if (callUi) { nativeSyncCallSession(); nativeCheckCallSetup(); }
  if (!ANDROID) registerVoip(token);
}
async function nativePushPermission() {
  try { return (await nativePlugin('PushNotifications').checkPermissions()).receive; } catch { return 'unknown'; }
}
/** 回到 App 時：上次登記失敗或超過 12 小時就重新登記；之前沒給通知權限、後來到系統設定打開了，就自動開啟推播 */
async function recheckNativePush() {
  if (!appReady()) return;
  if (localStorage.getItem('linkup.pushDenied') && await nativePushPermission() === 'granted') {
    localStorage.removeItem('linkup.pushDenied');
    S.settings.push = true; saveSettings();
  }
  if (S.settings.push && Date.now() - pushSyncAt > 12 * 3600e3) nativeEnablePush({ quiet: true });
}
/** 取得 APNs（iOS）或 FCM（Android）裝置 token（第一次會跳出系統的通知權限詢問） */
async function nativeEnablePush({ quiet = false } = {}) {
  const P = nativePlugin('PushNotifications');
  if (!P) { if (!quiet) toast('這個 App 版本不支援推播，請更新 App'); return false; }
  if (S.config[PUSH_SVC.enabled] === false) { if (!quiet) toast(PUSH_SVC.notSet, 6000); return false; }
  let perm = await P.checkPermissions();
  if (perm.receive !== 'granted' && perm.receive !== 'denied') perm = await P.requestPermissions();
  if (perm.receive !== 'granted') {
    if (!quiet) toast(PUSH_SVC.denied, 6000);
    return false;
  }
  try {
    await registerNativeToken(await nativePushToken());
    return true;
  } catch (e) {
    if (!quiet) toast('開啟推播失敗：' + e.message, 5000);
    return false;
  }
}
/** iOS 來電畫面（CallKit）：登記 VoIP 推播 token，跟同一台手機的一般推播 token 配對。舊版 App 沒有這個功能就略過 */
async function registerVoip(apnsToken) {
  const N = nativePlugin('LianCall');
  if (!N?.voipToken) return;
  try {
    const { token } = await N.voipToken();
    if (!token) return;
    await api('POST', '/api/push/voip', { token, apns: apnsToken });
    localStorage.setItem('linkup.voip', token);
  } catch { /* 舊版 App 或伺服器：維持一般來電通知 */ }
}
async function nativeDisablePush(token = S.token) {
  const v = localStorage.getItem('linkup.voip');
  if (v && token && !ANDROID) {
    fetch('/api/push/voip/unregister', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify({ token: v }),
    }).catch(() => {});
  }
  if (ANDROID) nativePlugin('LianCall')?.setSession?.({ origin: location.origin, token: '' }).catch?.(() => {});
  const t = localStorage.getItem(PUSH_SVC.store);
  if (!t || !token) return;
  await fetch(PUSH_SVC.api + '/unregister', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
    body: JSON.stringify({ token: t }),
  }).catch(() => {});
}
// ── 原生來電畫面（Android，docs/NATIVE-CALLS.md「來電畫面」）
/** 這個 App 版本有沒有原生來電畫面（舊版 App 沒有 capabilities 方法） */
async function nativeHasCallUi() {
  if (!ANDROID) return false;
  try { return !!(await nativePlugin('LianCall')?.capabilities?.())?.incomingCallUi; } catch { return false; }
}
/** 讓鎖定畫面的「拒接」不用打開 App 就能通知伺服器 */
function nativeSyncCallSession() {
  if (S.token) nativePlugin('LianCall')?.setSession?.({ origin: location.origin, token: S.token }).catch?.(() => {});
}
/** Android 14 以上要允許「全螢幕通知」，來電才會在鎖定畫面跳出來；只問一次 */
async function nativeCheckCallSetup() {
  const LC = nativePlugin('LianCall');
  try {
    const r = await LC.callSetup();
    if (r?.fullScreen !== false || localStorage.getItem('linkup.fsiAsked')) return;
    localStorage.setItem('linkup.fsiAsked', '1');
    if (await confirmBox(t('要讓來電在鎖定畫面直接跳出接聽畫面（像一般電話），請在接下來的設定頁開啟「允許全螢幕通知」。'))) LC.openCallSetup().catch(() => {});
  } catch { /* 舊版 App */ }
}
function nativeCallAction(a) {
  if (a?.action !== 'answer' || !a.callId) return;
  nativeAutoAnswer = { id: String(a.callId), exp: Date.now() + 60000 };
  if (typeof CALL !== 'undefined' && CALL.cur?.id === a.callId && CALL.cur.state === 'incoming') { nativeAutoAnswer = null; acceptCall(); }
}
/** calls.js 收到來電時問：是不是剛才在原生來電畫面按了接聽 */
function takeNativeAutoAnswer(id) {
  const a = nativeAutoAnswer;
  if (!a || a.id !== id || a.exp < Date.now()) return false;
  nativeAutoAnswer = null;
  return true;
}

/** 登入完成後：開啟冷啟動時點的通知 */
function openPendingNativeChat() {
  if (pendingNativeFriends) { pendingNativeFriends = false; openFriendsPage(); return; }
  if (!pendingNativeChat) return;
  const id = pendingNativeChat; pendingNativeChat = 0;
  (S.chats.has(id) ? Promise.resolve() : loadChats()).then(() => S.chats.has(id) && openChat(id));
}

/** 狀態列、底部導覽列的圖示顏色跟著 Lian 的主題（深色主題用白色圖示，淺色主題用深色圖示）。
 *  followSystem：主題設「跟隨系統」時，iOS 不強制，交給系統（不然網頁就收不到系統深淺色的變化）。
 *  舊版 App 沒有這個外掛，呼叫會被略過。 */
let lastBars = '', barsArgs = null;
function setNativeBars(dark, followSystem) {
  const p = NATIVE && nativePlugin('LianUi');
  const key = `${dark}|${followSystem}`;
  barsArgs = [dark, followSystem];
  if (!p?.setBars || key === lastBars) return;
  lastBars = key;
  // Android：Capacitor 內建的 SystemBars 會在手機切換深淺色、旋轉時把圖示改回它記住的顏色，
  // 所以也要讓它記住我們的主題（LIGHT＝淺色背景、深色圖示）
  if (ANDROID) nativePlugin('SystemBars')?.setStyle?.({ style: dark ? 'DARK' : 'LIGHT' }).catch?.(() => {});
  p.setBars({ dark: !!dark, followSystem: !!followSystem }).catch(() => { lastBars = ''; });
}
/** 系統可能改掉了圖示顏色：不管記錄，再設定一次 */
function refreshNativeBars() { if (barsArgs) { lastBars = ''; setNativeBars(...barsArgs); } }
if (ANDROID) {
  let barsTimer;
  const later = () => { clearTimeout(barsTimer); barsTimer = setTimeout(refreshNativeBars, 400); };
  addEventListener('resize', later);
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', later);
}
