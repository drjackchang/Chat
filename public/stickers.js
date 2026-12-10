'use strict';
/* ───────────── 自製貼圖：照片裁切成貼圖、我的貼圖包 ─────────────
   和 app.js 共用全域函式（h、modal、api、toast…），在 app.js 之前載入，只在執行時呼叫 */

const STK = { list: null, loading: null, editing: false };
const STK_SIZE = 512;                       // 輸出的貼圖尺寸（正方形）
const STK_SHAPES = [['square', '方形'], ['round', '圓角'], ['circle', '圓形']];

function loadStickers(force) {
  if (STK.list && !force) return Promise.resolve(STK.list);
  if (!STK.loading) {
    STK.loading = api('GET', '/api/stickers')
      .then((d) => (STK.list = d.stickers))
      .finally(() => { STK.loading = null; });
  }
  return STK.loading;
}
function hasSticker(url) { return !!STK.list?.some((s) => s.url === url); }

function stickerAttachment(st) {
  const mime = /\.webp$/.test(st.url) ? 'image/webp' : /\.png$/.test(st.url) ? 'image/png' : 'image/jpeg';
  return { url: st.url, name: 'sticker' + (st.url.match(/\.[a-z0-9]+$/)?.[0] || ''), size: 0, mime, w: st.w || STK_SIZE, h: st.h || STK_SIZE };
}
function sendCustomSticker(st) {
  if (!S.active || !wsReady()) return false;
  wsSend({ type: 'send', chatId: S.active, msgType: 'sticker', text: '', attachment: stickerAttachment(st) });
  return true;
}

async function addStickerFromUrl(att) {
  try {
    await loadStickers();
    const { sticker, existed } = await api('POST', '/api/stickers', { url: att.url, w: att.w, h: att.h });
    if (!existed) STK.list.unshift(sticker);
    toast(existed ? '已經在你的貼圖裡了' : '已加入我的貼圖');
  } catch (e) { toast(e.message); }
}
async function deleteSticker(st) {
  if (!(await confirmBox('要從「我的貼圖」刪除這張貼圖嗎？已經傳出去的不受影響。'))) return false;
  try {
    await api('DELETE', `/api/stickers/${st.id}`);
    STK.list = STK.list.filter((x) => x.id !== st.id);
    return true;
  } catch (e) { toast(e.message); return false; }
}

// ── 貼圖面板裡的「貼圖」分頁內容
function stickerPickerItems(onDone, redraw) {
  const items = [];
  const head = (title, extra) => h('div', { class: 'stk-head' }, h('b', {}, title), extra || null);
  const mine = STK.list;
  items.push(head('我的貼圖', mine?.length ? h('button', { class: 'stk-edit', onclick: () => { STK.editing = !STK.editing; redraw(); } }, STK.editing ? '完成' : '編輯') : null));
  items.push(h('button', { class: 'stk-tile stk-add', title: '用照片做貼圖', onclick: () => { onDone(); pickStickerPhoto(); } },
    icon('image'), h('span', {}, '照片做貼圖')));
  if (!mine) {
    items.push(h('div', { class: 'stk-note' }, '載入中…'));
    loadStickers().then(redraw).catch((e) => toast(e.message));
  } else {
    for (const st of mine) {
      items.push(h('button', { class: 'stk-tile' + (STK.editing ? ' editing' : ''), title: STK.editing ? '刪除' : '傳送', onclick: async () => {
        if (STK.editing) { if (await deleteSticker(st)) redraw(); return; }
        if (sendCustomSticker(st)) onDone();
      } }, h('img', { src: st.url, alt: '貼圖', loading: 'lazy', draggable: 'false' }), STK.editing ? h('i', { class: 'stk-x' }, '×') : null));
    }
    if (!mine.length) items.push(h('div', { class: 'stk-note' }, '拍照或選一張照片，裁切後就是你自己的貼圖。'));
  }
  items.push(head('表情貼圖'));
  for (const em of STICKERS) {
    items.push(h('button', { onclick: () => {
      if (!wsReady()) return;
      wsSend({ type: 'send', chatId: S.active, msgType: 'sticker', text: em });
      onDone();
    } }, em));
  }
  return items;
}

function pickStickerPhoto() {
  const input = h('input', { type: 'file', accept: 'image/*', class: 'hidden', onchange: () => {
    const f = input.files[0]; input.remove();
    if (f) stickerMaker(f);
  } });
  document.body.append(input);
  input.click();
}

// 從聊天裡的圖片直接做貼圖
async function stickerFromMessage(att) {
  try {
    const r = await fetch(att.url);
    if (!r.ok) throw new Error('讀不到這張圖片');
    stickerMaker(await r.blob());
  } catch (e) { toast(e.message); }
}

// ── 裁切器
function loadImageBlob(blob) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => resolve({ img, url });
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('這個檔案無法當成圖片開啟')); };
    img.src = url;
  });
}

function stkShapePath(ctx, x, y, w, shape) {
  ctx.beginPath();
  if (shape === 'circle') ctx.arc(x + w / 2, y + w / 2, w / 2, 0, Math.PI * 2);
  else if (shape === 'round') {
    const r = w * 0.2;
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + w, r); ctx.arcTo(x + w, y + w, x, y + w, r);
    ctx.arcTo(x, y + w, x, y, r); ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  } else ctx.rect(x, y, w, w);
}

async function stickerMaker(blob) {
  if (!/^image\//.test(blob.type || 'image/')) return toast('請選擇圖片檔');
  let src;
  try { src = await loadImageBlob(blob); } catch (e) { return toast(e.message); }
  const { img } = src;
  const iw = img.naturalWidth, ih = img.naturalHeight;
  if (!iw || !ih) { URL.revokeObjectURL(src.url); return toast('這張圖片無法使用'); }

  const C = 600;                                   // 編輯畫布的座標尺寸（裁切框 = 中間的 SQ 正方形）
  const PAD = 40, SQ = C - PAD * 2;
  const base = Math.max(SQ / iw, SQ / ih);
  const st = { zoom: 1, shape: 'round', border: true, ox: 0, oy: 0 };
  const scale = () => base * st.zoom;
  const clamp = () => {
    const w = iw * scale(), hh = ih * scale();
    st.ox = Math.min(PAD, Math.max(PAD + SQ - w, st.ox));
    st.oy = Math.min(PAD, Math.max(PAD + SQ - hh, st.oy));
  };
  st.ox = PAD + (SQ - iw * base) / 2; st.oy = PAD + (SQ - ih * base) / 2;

  // 畫出貼圖本體：(x0, y0) 是裁切框左上角，k 是縮放倍率
  const drawSticker = (ctx, x0, y0, k) => {
    const side = SQ * k;
    const b = st.border ? side * 0.045 : 0;
    ctx.save();
    if (st.border) {
      ctx.shadowColor = 'rgba(0,0,0,.18)'; ctx.shadowBlur = side * 0.02; ctx.shadowOffsetY = side * 0.006;
      stkShapePath(ctx, x0 + side * 0.012, y0 + side * 0.012, side - side * 0.024, st.shape);
      ctx.fillStyle = '#fff'; ctx.fill();
      ctx.shadowColor = 'transparent';
    }
    const inset = b + (st.border ? side * 0.012 : 0);
    stkShapePath(ctx, x0 + inset, y0 + inset, side - inset * 2, st.shape);
    ctx.clip();
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, x0 + (st.ox - PAD) * k, y0 + (st.oy - PAD) * k, iw * scale() * k, ih * scale() * k);
    ctx.restore();
  };

  const canvas = h('canvas', { class: 'stk-canvas', width: C, height: C });
  const ctx = canvas.getContext('2d');
  const render = () => {
    ctx.clearRect(0, 0, C, C);
    ctx.globalAlpha = 0.28;
    ctx.drawImage(img, st.ox, st.oy, iw * scale(), ih * scale());
    ctx.globalAlpha = 1;
    drawSticker(ctx, PAD, PAD, 1);
    ctx.save();
    ctx.setLineDash([10, 8]); ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(127,127,127,.7)';
    stkShapePath(ctx, PAD, PAD, SQ, st.shape); ctx.stroke();
    ctx.restore();
  };

  const setZoom = (z, cx = C / 2, cy = C / 2) => {
    z = Math.min(5, Math.max(1, z));
    const px = (cx - st.ox) / scale(), py = (cy - st.oy) / scale();
    st.zoom = z;
    st.ox = cx - px * scale(); st.oy = cy - py * scale();
    clamp(); render();
    zoomIn.value = String(z);
  };

  // 拖曳移動、雙指縮放、滾輪縮放
  const pts = new Map();
  let pinch = null;
  const toCanvas = (e) => { const r = canvas.getBoundingClientRect(); return [(e.clientX - r.left) * C / r.width, (e.clientY - r.top) * C / r.height]; };
  canvas.addEventListener('pointerdown', (e) => { canvas.setPointerCapture(e.pointerId); pts.set(e.pointerId, toCanvas(e)); pinch = null; });
  canvas.addEventListener('pointermove', (e) => {
    if (!pts.has(e.pointerId)) return;
    const p = toCanvas(e);
    if (pts.size === 1) {
      const [x0, y0] = pts.get(e.pointerId);
      st.ox += p[0] - x0; st.oy += p[1] - y0; clamp(); render();
      pts.set(e.pointerId, p);
    } else if (pts.size === 2) {
      pts.set(e.pointerId, p);
      const [a, b] = [...pts.values()];
      const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
      if (!pinch) pinch = { d, z: st.zoom };
      else setZoom(pinch.z * d / pinch.d, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
    }
  });
  const up = (e) => { pts.delete(e.pointerId); pinch = null; };
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', up);
  canvas.addEventListener('wheel', (e) => { e.preventDefault(); const [x, y] = toCanvas(e); setZoom(st.zoom * (e.deltaY < 0 ? 1.08 : 1 / 1.08), x, y); }, { passive: false });

  const zoomIn = h('input', { type: 'range', min: '1', max: '5', step: '0.01', value: '1', 'aria-label': '縮放', oninput: () => setZoom(Number(zoomIn.value)) });
  const shapeSeg = h('div', { class: 'seg stk-seg' });
  const drawSeg = () => shapeSeg.replaceChildren(...STK_SHAPES.map(([id, name]) =>
    h('button', { class: st.shape === id ? 'on' : '', onclick: () => { st.shape = id; drawSeg(); render(); } }, name)));
  drawSeg();
  const borderIn = h('input', { type: 'checkbox', checked: st.border, onchange: () => { st.border = borderIn.checked; render(); } });

  const exportBlob = () => new Promise((resolve) => {
    const out = h('canvas', { width: STK_SIZE, height: STK_SIZE });
    drawSticker(out.getContext('2d'), 0, 0, STK_SIZE / SQ);
    out.toBlob((b) => {
      if (b && b.type === 'image/webp') return resolve(b);
      out.toBlob(resolve, 'image/png');           // 不支援 WebP 輸出的瀏覽器（舊版 Safari）改用 PNG
    }, 'image/webp', 0.9);
  });
  const save = async (andSend) => {
    const b = await exportBlob();
    if (!b) throw new Error('貼圖產生失敗');
    const ext = b.type === 'image/webp' ? '.webp' : '.png';
    const up = await uploadXHR(new File([b], 'sticker' + ext, { type: b.type }));
    await loadStickers().catch(() => (STK.list = STK.list || []));
    const { sticker, existed } = await api('POST', '/api/stickers', { url: up.url, w: STK_SIZE, h: STK_SIZE });
    if (!existed) STK.list.unshift(sticker);
    if (andSend && sendCustomSticker(sticker)) toast('已存進我的貼圖並傳送');
    else toast('已存進我的貼圖');
  };

  const body = h('div', { class: 'stk-maker' },
    h('div', { class: 'stk-stage' }, canvas),
    h('p', { class: 'stk-tip' }, '拖曳移動照片，用滑桿或雙指縮放'),
    h('label', { class: 'stk-row' }, h('span', {}, '縮放'), zoomIn),
    h('div', { class: 'stk-row' }, h('span', {}, '形狀'), shapeSeg),
    h('label', { class: 'stk-row stk-check' }, borderIn, h('span', {}, '加白邊')),
    h('button', { class: 'btn stk-change', onclick: () => { close(); pickStickerPhoto(); } }, icon('image'), ' 換一張照片'));
  const actions = [{ label: '取消' }, { label: S.active ? '只儲存' : '儲存貼圖', primary: !S.active, onClick: () => save(false) }];
  if (S.active) actions.push({ label: '儲存並傳送', primary: true, onClick: () => save(true) });
  const close = modal('照片做貼圖', body, actions, () => URL.revokeObjectURL(src.url), 'stk-modal');
  render();
}
