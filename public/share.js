'use strict';
/* ───────────── 從其他 App 分享到 Lian ─────────────
 * Android App：系統分享選單裡選 Lian → 原生外掛 LianShare 把文字、檔案存到 App 暫存區，網頁再讀進來。
 * 網頁版（Android 裝到主畫面的 Lian）：manifest 的 share_target → sw.js 收下來放進快取 → 開 /?share=1。
 * 兩邊都會打開「分享到…」：選一個或多個聊天室，可以改要一起傳的文字，再傳出去。
 * 此檔在 app.js 之後載入。
 */
const SHARE_CACHE = 'lian-share';
let shareOpen = false;

// 登入、載入聊天室後呼叫（app.js startApp）
async function checkIncomingShare() {
  const P = typeof nativePlugin === 'function' ? nativePlugin('LianShare') : null;
  if (P && !checkIncomingShare.listening) {
    checkIncomingShare.listening = true;
    P.addListener?.('shared', () => takeNativeShare(P));
  }
  if (P) await takeNativeShare(P);
  const params = new URLSearchParams(location.search);
  if (params.has('share')) {
    history.replaceState(null, '', location.pathname);
    await takeWebShare();
  }
}

async function takeNativeShare(P) {
  if (!S.me) return;
  let d;
  try { d = await P.take(); } catch { return; }
  if (!d || (!d.text && !d.files?.length)) return;
  const files = [];
  for (const f of d.files || []) {
    try { files.push(await readSharedFile(P, f)); } catch { toast(`讀不到「${f.name}」`); }
  }
  shareSheet({ text: joinText(d.subject, d.text), files }, () => P.clear?.().catch?.(() => {}));
}
// 先用 Capacitor 的本機檔案網址直接讀；讀不到再請外掛一段一段傳過來
async function readSharedFile(P, f) {
  const type = f.mime || 'application/octet-stream';
  try {
    const src = window.Capacitor?.convertFileSrc?.('file://' + f.path);
    if (src) {
      const r = await fetch(src);
      if (r.ok) { const b = await r.blob(); if (b.size === f.size || !f.size) return new File([b], f.name, { type }); }
    }
  } catch { /* 改用分段讀取 */ }
  const parts = [];
  for (let off = 0; off < f.size;) {
    const { data, length } = await P.read({ path: f.path, offset: off });
    if (!length) break;
    parts.push(Uint8Array.from(atob(data), (c) => c.charCodeAt(0)));
    off += length;
  }
  return new File(parts, f.name, { type });
}

async function takeWebShare() {
  if (!('caches' in window)) return;
  const c = await caches.open(SHARE_CACHE);
  const metaRes = await c.match('/__share/meta');
  if (!metaRes) return;
  const meta = await metaRes.json();
  const files = [];
  for (let i = 0; i < (meta.files || 0); i++) {
    const r = await c.match('/__share/file/' + i);
    if (!r) continue;
    const name = decodeURIComponent(r.headers.get('x-name') || 'file');
    files.push(new File([await r.blob()], name, { type: r.headers.get('content-type') || 'application/octet-stream' }));
  }
  shareSheet({ text: joinText(meta.title, [meta.text, meta.url].filter(Boolean).join('\n')), files }, () => caches.delete(SHARE_CACHE));
}

function joinText(subject, text) {
  subject = (subject || '').trim(); text = (text || '').trim();
  if (subject && !text.includes(subject)) return text ? `${subject}\n${text}` : subject;
  return text;
}

function shareSheet({ text, files }, done) {
  if (shareOpen) return;
  shareOpen = true;
  const maxMB = S.config.maxUploadMB || 50;
  const tooBig = files.filter((f) => f.size > maxMB * 1048576);
  files = files.filter((f) => f.size <= maxMB * 1048576);
  if (tooBig.length) toast(`「${tooBig[0].name}」超過 ${maxMB}MB 上限，不會傳送`);
  const picked = new Set();
  const note = h('textarea', { class: 'input share-text', rows: 3, placeholder: '要一起傳的文字（可以不填）' });
  note.value = text || '';
  const thumbs = h('div', { class: 'share-files' }, files.map((f) => {
    if (f.type.startsWith('image/')) { const u = URL.createObjectURL(f); return h('img', { class: 'share-thumb', src: u, alt: f.name }); }
    return h('div', { class: 'share-file' }, icon(f.type.startsWith('video/') ? 'video' : 'file'), h('span', {}, f.name));
  }));
  const filter = h('input', { class: 'input', placeholder: '搜尋聊天室', oninput: () => drawList() });
  const list = h('div', { class: 'share-list' });
  const sendBtn = h('button', { class: 'btn primary', disabled: true, onclick: () => send() }, '傳送');
  const drawList = () => {
    const q = filter.value.trim().toLowerCase();
    const chats = sortedChats().filter((c) => !q || chatMeta(c).name.toLowerCase().includes(q));
    list.replaceChildren(...chats.map((c) => {
      const m = chatMeta(c);
      return h('button', { class: 'share-chat' + (picked.has(c.id) ? ' on' : ''), onclick: () => {
        if (picked.has(c.id)) picked.delete(c.id);
        else if (picked.size >= 10) return toast('一次最多分享到 10 個聊天室');
        else picked.add(c.id);
        drawList();
      } }, m.av(38, false), h('span', { class: 'share-name' }, m.name), h('span', { class: 'share-check' }, picked.has(c.id) ? icon('check') : null));
    }));
    if (!chats.length) list.append(h('div', { class: 'empty' }, '沒有符合的聊天室'));
    sendBtn.disabled = !picked.size || (!files.length && !note.value.trim());
    sendBtn.textContent = picked.size > 1 ? t(`傳送到 ${picked.size} 個聊天室`) : t('傳送');
  };
  note.addEventListener('input', drawList);
  const finish = () => { shareOpen = false; done?.(); };
  const close = modal('分享到…', h('div', { class: 'share-body' },
    files.length ? thumbs : null, note, h('div', { class: 'side-search share-search' }, icon('search'), filter), list,
    h('div', { class: 'share-foot' }, sendBtn)), [], finish, 'share-modal');
  drawList();

  async function send() {
    const targets = [...picked];
    const msg = note.value.trim();
    sendBtn.disabled = true;
    const t0 = toast('傳送中…', 600000);
    try {
      // 檔案只上傳一次，再傳到每個選的聊天室
      const atts = [];
      for (let file of files) {
        let type = 'file', extra = {};
        if (/^image\/(jpeg|png|webp|gif|avif)$/.test(file.type)) {
          type = 'image';
          if (file.type !== 'image/gif') file = await resizeImage(file, 2560);
          extra = await imageDims(file);
        } else if (file.type.startsWith('video/')) { type = 'video'; extra = await videoDims(file).catch(() => ({})); }
        else if (file.type.startsWith('audio/')) type = 'audio';
        const att = await uploadXHR(file, (p) => { t0.textContent = window.t(`上傳中 ${file.name}… ${Math.round(p * 100)}%`); });
        atts.push({ type, attachment: { ...att, ...extra, mime: file.type } });
      }
      for (const chatId of targets) {
        if (msg) queueSend({ chatId, msgType: 'text', text: msg });
        for (const a of atts) queueSend({ chatId, msgType: a.type, attachment: a.attachment });
      }
      close();
      if (targets.length === 1) openChat(targets[0]);
      toast(targets.length > 1 ? `已分享到 ${targets.length} 個聊天室` : '已分享');
    } catch (e) {
      toast(e.message || '傳送失敗');
      sendBtn.disabled = false;
    } finally { t0.remove(); }
  }
}
