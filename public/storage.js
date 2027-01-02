// ───────────────────────── 儲存空間與打包下載 ─────────────────────────
// 每人有固定空間，快滿時提醒，滿了由伺服器從最早的檔案開始清（規則見伺服器的 storage.js）
// 注意：此檔在 app.js 之前載入，頂層程式碼不能使用 S / R（執行時才可用）

const PACK_KINDS = [['image', '照片'], ['video', '影片'], ['file', '檔案'], ['audio', '語音'], ['album', '相簿'], ['archive', '活動封存']];

const stSize = (n) => (n >= 1024 ** 3 ? `${+(n / 1024 ** 3).toFixed(1)} GB` : fmtSize(n));
const storageBar = (used, limit) => {
  const p = Math.min(100, used / limit * 100);
  return h('div', { class: 'st-bar' + (p >= 95 ? ' full' : p >= 80 ? ' near' : ''), role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': Math.round(p) },
    h('i', { style: { width: `${used ? Math.max(1, p) : 0}%` } }));
};

// ── 設定頁的卡片
function storageSettingsCard() {
  const body = h('div', {}, h('div', { class: 'muted' }, '載入中…'));
  const card = h('div', { class: 'card st-card' }, h('h4', {}, '儲存空間'), body);
  const load = async () => {
    try {
      const d = await api('GET', '/api/storage');
      const row = (k, label) => d.groups[k] ? h('div', { class: 'st-row' }, h('span', {}, label), h('em', {}, `${d.groups[k].count} 個・${stSize(d.groups[k].bytes)}`)) : null;
      body.replaceChildren(
        h('div', { class: 'st-top' }, h('b', {}, `已使用 ${stSize(d.used)}`), h('span', { class: 'muted' }, d.limit ? `共 ${stSize(d.limit)}` : '不限容量')),
        d.limit ? storageBar(d.used, d.limit) : '',
        h('p', { class: 'muted st-note' }, !d.limit ? '你的帳號沒有容量上限，檔案不會自動清掉。' : '滿了會自動清掉：先從最早的檔案開始，再來是影片、照片和語音。相簿、貼圖和活動封存檔會保留。'),
        h('div', { class: 'st-rows' }, row('file', '檔案'), row('image', '照片'), row('video', '影片'), row('audio', '語音'), row('album', '相簿（不會清掉）'), row('sticker', '貼圖與頭像（不會清掉）'), row('archive', '活動封存（不算在空間裡）')),
        h('button', { class: 'btn st-pack', onclick: () => packModal({}, '打包我的檔案') }, icon('download'), h('span', {}, '打包下載')));
    } catch (e) { body.replaceChildren(h('div', { class: 'muted' }, e.message)); }
  };
  card.reload = load;
  load();
  return card;
}

// ── 打包下載：scope 是 { chatId }、{ albumId }，或 {}（我上傳的全部）
async function packModal(scope, title) {
  let kinds;
  try { ({ kinds } = await api('POST', '/api/pack', { ...scope, dry: true })); } catch (e) { return toast(e.message); }
  const rows = PACK_KINDS.filter(([k]) => kinds[k]);
  if (!rows.length) return toast('沒有可以打包的檔案');
  if (scope.albumId) return startPack(scope, rows.map(([k]) => k));
  const on = new Set(rows.map(([k]) => k));
  const sum = h('p', { class: 'st-sum' });
  const draw = () => { const b = [...on].reduce((n, k) => n + kinds[k].bytes, 0), c = [...on].reduce((n, k) => n + kinds[k].count, 0); sum.textContent = t(`共 ${c} 個，${stSize(b)}`); };
  draw();
  modal(title, [
    h('p', { class: 'muted' }, scope.chatId ? '包含這個聊天室裡大家傳的檔案。會下載成一個 ZIP 檔。' : '包含你上傳的檔案。會下載成一個 ZIP 檔。'),
    rows.map(([k, label]) => h('label', { class: 'check-row st-check' },
      h('input', { type: 'checkbox', checked: true, onchange: (e) => { if (e.target.checked) on.add(k); else on.delete(k); draw(); } }),
      h('span', {}, label), h('em', {}, `${kinds[k].count} 個・${stSize(kinds[k].bytes)}`))),
    sum,
  ], [{ label: '取消' }, { label: '下載', primary: true, onClick: async () => {
    if (!on.size) { toast('請至少選一種'); return false; }
    await startPack(scope, [...on]);
  } }]);
}
async function startPack(scope, kinds) {
  try {
    const r = await api('POST', '/api/pack', { ...scope, kinds, tz: Intl.DateTimeFormat().resolvedOptions().timeZone });
    if (!NATIVE) toast(t(`開始下載，共 ${r.count} 個檔案`));
    downloadFile({ url: r.url, name: r.name }, true);
  } catch (e) { toast(e.message); }
}

// ── 已被清掉的檔案
const isExpired = (m) => !m.deleted && !!m.attachment?.expired;
function expiredBubble(m) {
  const label = { image: '照片已過期', video: '影片已過期', audio: '語音已過期' }[m.type] || '檔案已過期';
  return h('div', { class: 'bubble' }, h('div', { class: 'file-card gone' },
    h('div', { class: 'fi' }, icon({ image: 'image', audio: 'mic' }[m.type] || 'file')),
    h('div', {}, h('div', { class: 'fn' }, m.type === 'file' ? raw(m.attachment.name) : label), h('div', { class: 'fs' }, m.type === 'file' ? label : '傳送者的空間滿了，已自動清掉'))));
}

// ── 伺服器通知：快滿了、剛清掉檔案
function onStorageEvent(ev) {
  if (ev.percent) toast(t(`你的空間已用了 ${ev.percent}%。滿了會清掉最早的檔案，可以到「設定 → 儲存空間」打包下載`), 9000);
  if (ev.removed) toast(t(`空間滿了，已清掉最早的 ${ev.removed} 個檔案`), 6000);
  for (const c of $$('.st-card')) c.reload?.();
}
