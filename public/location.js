'use strict';
/* ───────────── 分享位置 ─────────────
   訊息 type = 'location'，text 是 {"lat","lng","acc","label"}。
   不載入外部地圖圖磚（隱私與 CSP），卡片上直接提供 Google / Apple 地圖連結。 */

function parseLoc(text) {
  try {
    const d = JSON.parse(text);
    if (Number.isFinite(d.lat) && Number.isFinite(d.lng)) return d;
  } catch { /* ignore */ }
  return null;
}
const locLabel = (d) => d?.label || '分享的位置';
const locCoords = (d) => `${d.lat.toFixed(5)}, ${d.lng.toFixed(5)}`;
const locLinks = (d) => {
  const q = encodeURIComponent(d.label || `${d.lat},${d.lng}`);
  return {
    google: `https://www.google.com/maps/search/?api=1&query=${d.lat},${d.lng}`,
    apple: `https://maps.apple.com/?ll=${d.lat},${d.lng}&q=${q}`,
  };
};
function locPreview(m) { const d = parseLoc(m.text); return '[位置] ' + (d?.label || ''); }

function locationBubble(m) {
  const d = parseLoc(m.text);
  if (!d) return h('div', { class: 'bubble' }, '[位置]');
  const links = locLinks(d);
  return h('div', { class: 'bubble loc' },
    m.replyTo ? quoteEl(m.replyTo) : null,
    h('a', { class: 'loc-map', href: links.google, target: '_blank', rel: 'noopener', title: '在地圖中開啟' },
      h('span', { class: 'loc-ring' }), h('span', { class: 'loc-pin' }, icon('mapPin'))),
    h('div', { class: 'loc-body' },
      h('b', {}, locLabel(d)),
      h('small', {}, locCoords(d) + (d.acc ? `・誤差約 ${d.acc >= 1000 ? (d.acc / 1000).toFixed(1) + ' 公里' : d.acc + ' 公尺'}` : ''))),
    h('div', { class: 'loc-actions' },
      h('a', { href: links.google, target: '_blank', rel: 'noopener' }, 'Google 地圖'),
      h('a', { href: links.apple, target: '_blank', rel: 'noopener' }, 'Apple 地圖')));
}

function copyLocation(m) {
  const d = parseLoc(m.text);
  if (!d) return;
  navigator.clipboard.writeText(`${locLabel(d)}\n${locCoords(d)}\n${locLinks(d).google}`).then(() => toast('已複製位置'));
}

function getPosition() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error('這個裝置不支援定位'));
    navigator.geolocation.getCurrentPosition(resolve, (err) => {
      reject(new Error(err.code === 1
        ? '沒有定位權限。請到手機的「設定」允許 Lian（或瀏覽器）使用位置，再試一次。'
        : err.code === 3 ? '定位逾時，請到戶外或開啟 Wi-Fi 後再試一次。' : '目前無法取得位置，請稍後再試。'));
    }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 });
  });
}

async function shareLocation() {
  const chatId = S.active;
  if (!chatId) return;
  const status = h('p', { class: 'loc-status' }, '正在取得你的位置…');
  const labelIn = h('input', { class: 'input', type: 'text', maxlength: 80, placeholder: '地點名稱（選填），例如：公司樓下的咖啡店' });
  const preview = h('div', { class: 'loc-preview' });
  let pos = null;
  const close = modal('分享位置', h('div', { class: 'loc-share' }, status, preview,
    h('label', { class: 'field' }, h('span', {}, '地點名稱'), labelIn),
    h('p', { class: 'loc-note' }, '只會傳送這一次的位置，不會持續追蹤。')), [
    { label: '取消' },
    { label: '傳送位置', primary: true, onClick: () => {
      if (!pos) { toast('還沒取得位置'); return false; }
      if (!wsReady()) return false;
      const text = JSON.stringify({ lat: pos.coords.latitude, lng: pos.coords.longitude, acc: pos.coords.accuracy, label: labelIn.value.trim() });
      wsSend({ type: 'send', chatId, msgType: 'location', text, replyTo: S.replyTo?.id });
      S.replyTo = null; renderReplyBar();
    } },
  ], null, 'loc-modal');
  try {
    pos = await getPosition();
    const d = { lat: pos.coords.latitude, lng: pos.coords.longitude, acc: Math.round(pos.coords.accuracy) };
    status.textContent = t('已取得位置');
    status.classList.add('ok');
    preview.replaceChildren(locationBubble({ text: JSON.stringify(d) }));
    labelIn.focus();
  } catch (e) {
    status.textContent = t(e.message);
    status.classList.add('err');
  }
  return close;
}
