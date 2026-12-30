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
      enablePush({ quiet: true }).then(async (ok) => {
        // 只有「不給權限」才關掉；逾時、斷網這類暫時的問題維持開啟，下次打開 App 會再登記
        if (ok || await nativePushPermission() !== 'denied') return;
        localStorage.setItem('linkup.pushDenied', '1');
        S.settings.push = false; saveSettings();
        if (S.view === 'settings') renderSide();
      });
      return;
    }
  }
  // 舊版在登記逾時的時候會自己把通知關掉，使用者不會知道：關著的手機問一次
  if (NATIVE && !S.settings.push && !localStorage.getItem('linkup.pushAsked')) {
    localStorage.setItem('linkup.pushAsked', '1');
    confirmBox(t('這台手機的通知目前是關閉的，收不到新訊息、好友邀請和來電。要打開嗎？')).then(async (yes) => {
      if (!yes || !await enablePush()) return;
      S.settings.push = true; saveSettings(); toast('推播已開啟');
      if (S.view === 'settings') renderSide();
    });
    return;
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
    if (e.data?.type === 'open-friends' && S.me) openFriendsPage();
    if (e.data?.type === 'push-resubscribe' && S.me) syncPush();
  });
}

/** 從通知點進來（/?chat=123）時直接開那個聊天室 */
function openChatFromUrl() {
  const qs = new URLSearchParams(location.search);
  if (qs.get('open') === 'friends') { history.replaceState(null, '', '/'); openFriendsPage(); return; }
  const id = Number(qs.get('chat'));
  if (!id) return;
  history.replaceState(null, '', '/');
  if (S.chats.has(id)) openChat(id);
}

/** 點好友通知：打開「人脈」頁（好友邀請在最上面） */
function openFriendsPage() {
  if (S.active) closeChat();
  setView('people');
  loadFriends().then(refreshPeopleViews).catch(() => {});
}

/** 檢查通知：一項一項確認這台裝置會不會擋通知，最後真的送一則測試通知 */
async function checkPush() {
  const list = h('div', { class: 'push-check' });
  modal('檢查通知', list, []);
  // state：ok 正常、bad 會擋通知、warn 可能會延遲或沒聲音
  const add = (state, title, note, fix) => list.append(h('div', { class: 'pc-row ' + state },
    h('span', { class: 'pc-dot' }, state === 'ok' ? '✓' : '!'),
    h('div', { class: 'mid' }, h('b', {}, title), note ? h('small', {}, note) : null),
    fix ? h('button', { class: 'btn small', onclick: fix[1] }, fix[0]) : null));
  const LN = nativePlugin('LianNotif');
  const settings = (page) => LN?.openSettings ? ['打開設定', () => LN.openSettings({ page }).catch((e) => toast(e.message))] : null;
  try {
    // 1. 系統權限
    const why = pushBlocker();
    if (why) { add('bad', '這台裝置不能收通知', why); return; }
    const perm = NATIVE ? await nativePushPermission() : Notification.permission;
    if (perm === 'granted') add('ok', '通知權限已允許');
    else add('bad', '通知權限沒有打開', NATIVE ? PUSH_SVC.denied : '請到瀏覽器（或系統）設定裡允許 Lian 通知', settings('notifications'));
    // 2. 開關與登記；沒登記到就當場補登記
    if (!S.settings.push) add('bad', 'Lian 的通知開關是關閉的', '請打開上面的「新訊息通知」');
    else if (perm === 'granted') {
      const mine = async () => {
        const token = NATIVE ? localStorage.getItem(PUSH_SVC.store) : (await currentPushSub())?.endpoint;
        return !!token && (await api('POST', '/api/push/check', { [NATIVE ? PUSH_SVC.enabled : 'endpoint']: token })).registered;
      };
      if (await mine()) add('ok', '這台裝置已登記');
      else if (await enablePush({ quiet: true }) && await mine()) add('ok', '這台裝置原本沒有登記，已經補上');
      else add('bad', '這台裝置沒有登記成功', '請確認網路後再檢查一次');
    }
    // 3. Android：通知類別被關掉或設成靜音、全螢幕來電、背景與電池限制
    if (ANDROID) {
      const chans = (await nativePlugin('PushNotifications').listChannels?.().catch(() => null))?.channels || [];
      const names = { messages: '新訊息', calls: '來電', incoming_calls: '來電響鈴' };
      const off = chans.filter((c) => names[c.id] && c.importance === 0), quiet = chans.filter((c) => names[c.id] && c.importance > 0 && c.importance < 3);
      for (const c of off) add('bad', t(`「${names[c.id]}」通知類別被關掉了`), '請到手機的 Lian 通知設定打開', settings('notifications'));
      for (const c of quiet) add('warn', t(`「${names[c.id]}」通知設成靜音`), '收得到，但不會響也不會跳出來', settings('notifications'));
      if (!off.length && !quiet.length) add('ok', '通知類別都有開啟');
      const full = await nativePlugin('LianCall')?.callSetup?.().catch(() => null);
      if (full?.fullScreen === false) add('warn', '沒有允許全螢幕來電', '鎖定時來電只會是一般通知', ['打開設定', () => nativePlugin('LianCall').openCallSetup().catch(() => {})]);
      const st = await LN?.status?.().catch(() => null);
      if (!st) add('warn', '無法檢查電池限制', '更新 Lian App 後可以檢查。也可以自己到手機「設定 → 應用程式 → Lian → 電池」選「不受限制」。');
      else if (st.backgroundRestricted) add('bad', '手機限制了 Lian 在背景執行', '這會擋掉通知。請到「電池」選「不受限制」', settings('app'));
      else if (st.bucket >= 45) add('bad', '手機把 Lian 列為很少使用的 App', '通知會被延後。請到「電池」選「不受限制」', settings('app'));
      else if (!st.batteryUnrestricted) add('warn', '電池設定是「最佳化」', '通知偶爾會延遲。請到「電池」選「不受限制」', settings('app'));
      else add('ok', '沒有電池限制');
      if (st?.dnd) add('warn', '勿擾模式開著', '通知會收到，但不會響');
    }
    // 4. 被關掉通知的聊天室
    const muted = [...S.chats.values()].filter((c) => c.muted).length;
    if (muted) add('warn', t(`有 ${muted} 個聊天室關閉了通知`), '這些聊天室只有被 @ 提到才會通知');
    // 5. 真的送一則
    const r = await api('POST', '/api/push/test').catch((e) => ({ err: e.message }));
    if (r.err) add('bad', '測試通知送不出去', r.err);
    else if (r.failed?.length) add('bad', t(`測試通知送到 ${r.sent}／${r.total} 台裝置`), r.failed.join('、'));
    else add('ok', t(`測試通知已送到 ${r.sent} 台裝置`), NATIVE ? 'App 開著時不會跳出來，關掉 App 後的新訊息才會跳通知' : null);
  } catch (e) { add('bad', '檢查沒有完成', e.message); }
}
/** 設定頁的推播卡片 */
function pushSettingsCard(toggle) {
  const why = pushBlocker();
  const on = pushActive();
  return h('div', { class: 'card' }, h('h4', {}, '推播通知'),
    toggle('push', NATIVE ? '新訊息通知' : '關掉網頁也收得到', why ? '目前無法使用，原因見下方' : NATIVE ? 'App 關閉或手機鎖定時，新訊息、好友邀請和來電會跳通知' : '手機鎖定、瀏覽器關閉時，新訊息也會跳通知', async (v) => {
      if (v) { const ok = await enablePush(); if (ok) toast('推播已開啟'); return ok; }
      localStorage.removeItem('linkup.pushDenied');
      await disablePush(); return true;
    }),
    toggle('pushPreview', '通知顯示訊息內容', '關閉後只顯示「你有一則新訊息」，適合重視隱私', async () => { if (pushActive()) await enablePush({ quiet: true }); return true; }),
    toggle('sound', '提示音', 'App 開著時收到新訊息播放音效，點下方選擇並試聽', () => true),
    S.settings.sound ? soundPicker() : null,
    S.settings.sound ? h('p', { class: 'push-why sound-note' }, '手機鎖定或 App 關閉時跳出的通知，聲音由手機系統決定（可到手機的「設定 → 通知」調整）。') : null,
    why ? h('p', { class: 'push-why' }, why) : null,
    why ? null : h('div', { class: 'push-btns' }, h('button', { class: 'btn small', onclick: checkPush }, '檢查通知'),
      on ? h('button', { class: 'btn small', onclick: testPush }, '傳送測試通知') : null),
    !NATIVE && !why && Notification.permission === 'denied' ? h('p', { class: 'push-why' }, '你之前封鎖了通知，請到瀏覽器網址列左邊的「網站設定」把通知改成允許。') : null);
}
