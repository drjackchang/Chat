'use strict';
// ───────────── QR code 加好友、加入活動 ─────────────
// 「我的 QR code」裡面是 https://網站/#add=<token>。對方用 App 掃描（或用手機相機掃描後打開網頁）就直接成為好友，
// 不必再按同意：能掃到 QR code 代表本人當面出示了。用 ID 搜尋加好友則仍然要對方同意。
// 活動的 QR code 是 https://網站/#join=<token>，掃描後先看到活動內容，按「加入」才會進去（events.js）。
// 解碼：有 BarcodeDetector（Android、Chrome）就用它，沒有（iPhone Safari 等）才載入 jsQR。

const QR_LIB = '/vendor/qrcode-1.4.4/qrcode.js';
const JSQR_LIB = '/vendor/jsqr-1.4.0/jsQR.js';
const qrLibs = {};
function loadScriptOnce(src) {
  return qrLibs[src] ||= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src; s.onload = resolve;
    s.onerror = () => { delete qrLibs[src]; reject(new Error(t('載入失敗，請檢查網路'))); };
    document.head.append(s);
  });
}

// 從網址帶進來的 #add=… 或 #join=…：先記下來，登入後再處理（沒登入的人掃了也不會遺失）
(function captureQrFromUrl() {
  const m = /[#&](add|join)=([\w-]{16,64})/.exec(location.hash);
  if (!m) return;
  sessionStorage.setItem('linkup.qrAdd', `${m[1]}=${m[2]}`);
  history.replaceState(null, '', location.pathname + location.search);
})();
function openQrFromUrl() {
  const qr = qrFromText('#' + (sessionStorage.getItem('linkup.qrAdd') || ''));
  sessionStorage.removeItem('linkup.qrAdd');
  if (qr) useQr(qr);
}

const qrFromText = (text) => {
  const s = String(text || '').trim();
  const m = /[#?&](add|join)=([\w-]{16,64})/.exec(s);
  if (m) return { kind: m[1], token: m[2] };
  return /^[\w-]{16,64}$/.test(s) ? { kind: 'add', token: s } : null;
};
const useQr = (qr) => qr.kind === 'join' ? joinEventByQr(qr.token) : addFriendByQr(qr.token);
async function drawQr(box, hash) {
  await loadScriptOnce(QR_LIB);
  const qr = qrcode(0, 'M');
  qr.addData(`${location.origin}/#${hash}`);
  qr.make();
  box.innerHTML = qr.createSvgTag({ cellSize: 6, margin: 2, scalable: true });
}

async function addFriendByQr(token) {
  try {
    const { status, friend } = await api('POST', '/api/friends/qr', { token });
    cacheUser(friend);
    await loadFriends(); refreshPeopleViews();
    closeAllModals();
    toast(status === 'already' ? t(`你和 ${friend.displayName} 已經是好友了`) : t(`已和 ${friend.displayName} 成為好友`));
    contactCard(friend.id);
    return true;
  } catch (e) { toast(e.message); return false; }
}

// ── 我的 QR code
async function myQrModal() {
  const box = h('div', { class: 'qr-box' }, h('div', { class: 'spinner' }));
  const body = h('div', { class: 'qr-me' },
    h('div', { class: 'qr-who' }, avatar(S.me.avatar, S.me.displayName, S.me.id, 44), h('div', {}, h('b', {}, S.me.displayName), h('small', {}, `ID ${S.me.username}`))),
    box,
    h('p', { class: 'qr-note' }, '對方掃描後會直接成為你的好友，不需要你同意。請只給信任的人掃描。'));
  let token;
  async function draw(tok) {
    token = tok;
    await drawQr(box, `add=${tok}`);
  }
  modal('我的 QR code', body, [
    { label: '重設 QR code', onClick: async () => {
      if (!(await confirmBox('重設後，舊的 QR code（包含截圖、已分享的）都會失效。確定要重設嗎？'))) return false;
      const { token: tok } = await api('POST', '/api/me/qr/reset');
      await draw(tok); toast('已重設，舊的 QR code 已失效');
      return false;
    } },
    { label: '掃描 QR code', primary: true, onClick: () => { setTimeout(scanQrModal); } },
  ], null, 'qr-modal');
  try { await draw((await api('GET', '/api/me/qr')).token); }
  catch (e) { box.replaceChildren(h('div', { class: 'empty' }, e.message)); }
}

// ── 掃描 QR code
async function makeQrDecoder() {
  if ('BarcodeDetector' in window) {
    try {
      const formats = await BarcodeDetector.getSupportedFormats?.();
      if (!formats || formats.includes('qr_code')) {
        const det = new BarcodeDetector({ formats: ['qr_code'] });
        return async (src) => (await det.detect(src))[0]?.rawValue || null;
      }
    } catch { /* 改用 jsQR */ }
  }
  await loadScriptOnce(JSQR_LIB);
  const cv = document.createElement('canvas');
  const ctx = cv.getContext('2d', { willReadFrequently: true });
  return async (src) => {
    const w = src.videoWidth || src.naturalWidth || src.width, hh = src.videoHeight || src.naturalHeight || src.height;
    if (!w || !hh) return null;
    const k = Math.min(1, 800 / Math.max(w, hh));
    cv.width = Math.round(w * k); cv.height = Math.round(hh * k);
    ctx.drawImage(src, 0, 0, cv.width, cv.height);
    const img = ctx.getImageData(0, 0, cv.width, cv.height);
    return jsQR(img.data, img.width, img.height, { inversionAttempts: 'attemptBoth' })?.data || null;
  };
}

async function scanQrModal() {
  const video = h('video', { class: 'qr-video', playsinline: '', muted: '', autoplay: '' });
  video.muted = true; video.setAttribute('playsinline', '');
  const hint = h('div', { class: 'qr-hint' }, '把 QR code 對準框框');
  const fileIn = h('input', { type: 'file', accept: 'image/*', hidden: '' });
  const view = h('div', { class: 'qr-scan' }, video, h('div', { class: 'qr-frame' }), hint);
  let stream, stopped = false, busy = false, decode;
  const stop = () => { stopped = true; stream?.getTracks().forEach((tr) => tr.stop()); };
  const close = modal('掃描 QR code', [view, fileIn], [
    { label: '從相片讀取', onClick: () => { fileIn.click(); return false; } },
    { label: '我的 QR code', onClick: () => { setTimeout(myQrModal); } },
  ], stop, 'qr-modal');

  async function found(text) {
    if (busy || stopped) return;
    const qr = qrFromText(text);
    if (!qr) { hint.textContent = t('這不是 Lian 的 QR code'); return; }
    busy = true; hint.textContent = t(qr.kind === 'join' ? '讀取中…' : '加好友中…');
    stop();
    if (!(await useQr(qr))) close();
  }

  fileIn.onchange = async () => {
    const f = fileIn.files[0]; fileIn.value = '';
    if (!f) return;
    try {
      decode ||= await makeQrDecoder();
      const img = new Image();
      img.src = URL.createObjectURL(f);
      await img.decode();
      const text = await decode(img);
      URL.revokeObjectURL(img.src);
      if (text) found(text); else toast('相片裡找不到 QR code');
    } catch (e) { toast(e.message); }
  };

  try {
    decode = await makeQrDecoder();
    if (!navigator.mediaDevices?.getUserMedia) throw new Error(t('這個瀏覽器不能開相機，請改用「從相片讀取」'));
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
    if (stopped) return stop();
    video.srcObject = stream;
    await video.play().catch(() => {});
  } catch (e) {
    hint.textContent = e.name === 'NotAllowedError' ? t('沒有相機權限，請到設定允許，或改用「從相片讀取」') : (e.message || t('無法開啟相機'));
    return;
  }
  (async function loop() {
    while (!stopped) {
      if (!busy && video.readyState >= 2) {
        try { const text = await decode(video); if (text) await found(text); } catch { /* 下一格再試 */ }
      }
      await new Promise((r) => setTimeout(r, 180));
    }
  })();
}
