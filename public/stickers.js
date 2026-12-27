'use strict';
/* ───────────── 自製貼圖：照片裁切成貼圖、我的貼圖包 ─────────────
   和 app.js 共用全域函式（h、modal、api、toast…），在 app.js 之前載入，只在執行時呼叫 */

const STK = { list: null, loading: null, editing: false };
const STK_SIZE = 512;                       // 輸出的貼圖尺寸（正方形）
const STK_SHAPES = [['cut', '✨ 去背'], ['square', '方形'], ['round', '圓角'], ['circle', '圓形']];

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
  const mime = /\.webp$/.test(st.url) ? 'image/webp' : /\.png$/.test(st.url) ? 'image/png' : /\.gif$/.test(st.url) ? 'image/gif' : 'image/jpeg';
  return { url: st.url, name: 'sticker' + (st.url.match(/\.[a-z0-9]+$/)?.[0] || ''), size: 0, mime, w: st.w || STK_SIZE, h: st.h || STK_SIZE };
}
function sendCustomSticker(st) {
  if (!S.active) return false;
  return queueSend({ chatId: S.active, msgType: 'sticker', text: '', attachment: stickerAttachment(st) });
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
  items.push(h('button', { class: 'stk-tile stk-add', title: '一次匯入多張貼圖圖檔', onclick: () => { onDone(); pickStickerFiles(); } },
    icon('plus'), h('span', {}, '匯入貼圖')));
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
    if (!mine.length) items.push(h('div', { class: 'stk-note' }, '用照片做一張，或一次匯入多張現成的圖檔。'));
  }
  items.push(head('表情貼圖'));
  for (const em of STICKERS) {
    items.push(h('button', { onclick: () => {
      queueSend({ chatId: S.active, msgType: 'sticker', text: em });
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

// ── 一次匯入多張現成的貼圖圖檔：保留透明背景和比例，不裁切；會動的圖原檔上傳
const STK_MAX = 300;                        // 和 server.js 的 MAX_STICKERS 相同
const STK_ANIM_MAX = 5 * 1024 * 1024;       // 動態貼圖原檔上限

function pickStickerFiles() {
  const input = h('input', { type: 'file', accept: 'image/png,image/webp,image/gif,image/jpeg', multiple: true, class: 'hidden', onchange: () => {
    const files = [...input.files]; input.remove();
    if (files.length) importStickers(files);
  } });
  document.body.append(input);
  input.click();
}

// 看檔案內容判斷格式和是否會動（副檔名和 MIME 不一定準）
// 回傳動態圖的副檔名與 MIME；靜態圖回傳 null
function stickerAnimType(buf) {
  const b = new Uint8Array(buf), v = new DataView(buf);
  const tag = (i) => String.fromCharCode(b[i], b[i + 1], b[i + 2], b[i + 3]);
  if (b.length < 16) return null;
  if (tag(0) === 'GIF8') return { ext: '.gif', mime: 'image/gif' };
  if (tag(0) === 'RIFF' && tag(8) === 'WEBP') {
    return b.length > 20 && tag(12) === 'VP8X' && (b[20] & 2) ? { ext: '.webp', mime: 'image/webp' } : null;
  }
  if (b[0] === 0x89 && tag(1) === 'PNG\r') {     // APNG：acTL 區塊一定在 IDAT 之前
    for (let i = 8; i + 8 <= b.length; i += 12 + v.getUint32(i)) {
      if (tag(i + 4) === 'acTL') return { ext: '.png', mime: 'image/png' };
      if (tag(i + 4) === 'IDAT') break;
    }
  }
  return null;
}

async function importOneSticker(file) {
  const anim = stickerAnimType(await file.arrayBuffer());
  if (anim && file.size > STK_ANIM_MAX) throw new Error('動態貼圖超過 5MB');
  const { img, url } = await loadImageBlob(file);
  let blob = file, w = img.naturalWidth, hh = img.naturalHeight, type = anim;
  try {
    if (!w || !hh) throw new Error('這張圖片無法使用');
    if (!anim) {                                   // 靜態圖重新輸出：縮到 512 以內，順便去掉拍攝資訊
      const k = Math.min(1, STK_SIZE / Math.max(w, hh));
      w = Math.max(1, Math.round(w * k)); hh = Math.max(1, Math.round(hh * k));
      const out = h('canvas', { width: w, height: hh });
      const ctx = out.getContext('2d');
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, 0, 0, w, hh);
      blob = await stickerCanvasBlob(out);
      if (!blob) throw new Error('貼圖產生失敗');
      type = { ext: blob.type === 'image/webp' ? '.webp' : '.png', mime: blob.type };
    }
  } finally { URL.revokeObjectURL(url); }
  const up = await uploadXHR(new File([blob], 'sticker' + type.ext, { type: type.mime }));
  const { sticker, existed } = await api('POST', '/api/stickers', { url: up.url, w, h: hh });
  if (!existed) STK.list.unshift(sticker);
}

async function importStickers(files) {
  try { await loadStickers(true); } catch (e) { return toast(e.message); }
  const room = STK_MAX - STK.list.length;
  if (room <= 0) return toast(`貼圖最多 ${STK_MAX} 張，請先刪掉一些`);
  const skipped = Math.max(0, files.length - room);
  const todo = files.slice(0, room).reverse();     // 新的排在前面，倒著匯入才會照選取順序顯示
  let stop = false, done = 0;
  const failed = [];
  const label = h('p', { class: 'stk-tip' }), bar = h('progress', { class: 'stk-progress', max: todo.length, value: 0 });
  const step = (n) => { label.textContent = t(`匯入中 ${n} / ${todo.length}`); bar.value = n; };
  step(0);
  const close = modal('匯入貼圖', h('div', { class: 'stk-maker' }, label, bar), [{ label: '停止' }], () => { stop = true; }, 'stk-modal');
  for (const [i, f] of todo.entries()) {
    if (stop) break;
    try { await importOneSticker(f); done++; } catch (e) { failed.push([f.name, e.message]); }
    step(i + 1);
  }
  close();
  if (!failed.length && !skipped) return toast(`已匯入 ${done} 張貼圖`);
  modal('匯入貼圖', h('div', {},
    h('p', {}, `已匯入 ${done} 張貼圖`),
    skipped ? h('p', {}, `貼圖最多 ${STK_MAX} 張，有 ${skipped} 張沒有匯入`) : null,
    failed.length ? h('p', {}, `${failed.length} 張匯入失敗：`) : null,
    failed.length ? h('ul', { class: 'stk-fail' }, failed.reverse().map(([n, m]) => h('li', {}, h('b', { translate: 'no' }, n), ' ', h('span', {}, m)))) : null,
  ), [{ label: '確定', primary: true }], null, 'stk-modal');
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

// 畫好的貼圖 canvas → WebP（不支援 WebP 輸出的瀏覽器，例如舊版 Safari，改用 PNG）
function stickerCanvasBlob(out) {
  return new Promise((resolve) => out.toBlob((b) => {
    if (b && b.type === 'image/webp') return resolve(b);
    out.toBlob(resolve, 'image/png');
  }, 'image/webp', 0.9));
}
// 上傳並存進「我的貼圖」，andSend 時順便傳到目前的聊天室
async function saveStickerBlob(b, andSend) {
  if (!b) throw new Error('貼圖產生失敗');
  const ext = b.type === 'image/webp' ? '.webp' : '.png';
  const up = await uploadXHR(new File([b], 'sticker' + ext, { type: b.type }));
  await loadStickers().catch(() => (STK.list = STK.list || []));
  const { sticker, existed } = await api('POST', '/api/stickers', { url: up.url, w: STK_SIZE, h: STK_SIZE });
  if (!existed) STK.list.unshift(sticker);
  if (andSend && sendCustomSticker(sticker)) toast('已存進我的貼圖並傳送');
  else toast('已存進我的貼圖');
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
  const st = { zoom: 1, shape: 'round', border: true, ox: 0, oy: 0, cut: null, cutWhite: null, busy: false };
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
    if (st.shape === 'cut' && st.cut) return drawCutout(ctx, x0, y0, k, side);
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

  // 去背模式：主體四周描一圈白邊（貼紙感），不套形狀
  const drawCutout = (ctx, x0, y0, k, side) => {
    const dx = x0 + (st.ox - PAD) * k, dy = y0 + (st.oy - PAD) * k, dw = iw * scale() * k, dh = ih * scale() * k;
    ctx.save();
    ctx.beginPath(); ctx.rect(x0, y0, side, side); ctx.clip();
    ctx.imageSmoothingQuality = 'high';
    if (st.border) {
      const r = side * 0.03;
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,.22)'; ctx.shadowBlur = side * 0.02; ctx.shadowOffsetY = side * 0.006;
      ctx.drawImage(st.cutWhite, dx, dy, dw, dh);
      ctx.restore();
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2;
        ctx.drawImage(st.cutWhite, dx + Math.cos(a) * r, dy + Math.sin(a) * r, dw, dh);
      }
    }
    ctx.drawImage(st.cut, dx, dy, dw, dh);
    ctx.restore();
  };
  const runCut = async (point) => {
    if (st.busy) return;
    st.busy = true; drawStatus();
    try {
      st.cut = await removeBackground(img, iw, ih, point);
      st.cutWhite = silhouette(st.cut);
      st.shape = 'cut';
    } catch (e) {
      if (!st.cut) st.shape = st.prevShape || 'round';
      toast(e.message || '去背失敗');
    }
    st.busy = false; drawStatus(); drawSeg(); render();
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
  let tap = null;
  canvas.addEventListener('pointerdown', (e) => { canvas.setPointerCapture(e.pointerId); pts.set(e.pointerId, toCanvas(e)); pinch = null; tap = pts.size === 1 ? { p: toCanvas(e), t: Date.now() } : null; });
  canvas.addEventListener('pointermove', (e) => {
    if (!pts.has(e.pointerId)) return;
    const p = toCanvas(e);
    if (pts.size === 1) {
      const [x0, y0] = pts.get(e.pointerId);
      if (tap && Math.hypot(p[0] - tap.p[0], p[1] - tap.p[1]) > 8) tap = null;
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
  const up = (e) => {
    pts.delete(e.pointerId); pinch = null;
    // 去背模式下點一下照片：以那個點重新選取主體
    if (e.type === 'pointerup' && tap && st.shape === 'cut' && Date.now() - tap.t < 400) {
      const [x, y] = tap.p;
      runCut({ x: (x - st.ox) / (iw * scale()), y: (y - st.oy) / (ih * scale()) });
    }
    tap = null;
  };
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', up);
  canvas.addEventListener('wheel', (e) => { e.preventDefault(); const [x, y] = toCanvas(e); setZoom(st.zoom * (e.deltaY < 0 ? 1.08 : 1 / 1.08), x, y); }, { passive: false });

  const zoomIn = h('input', { type: 'range', min: '1', max: '5', step: '0.01', value: '1', 'aria-label': '縮放', oninput: () => setZoom(Number(zoomIn.value)) });
  const shapeSeg = h('div', { class: 'seg stk-seg' });
  const drawSeg = () => shapeSeg.replaceChildren(...STK_SHAPES.map(([id, name]) =>
    h('button', { class: st.shape === id ? 'on' : '', disabled: st.busy, onclick: () => {
      if (id === 'cut' && !st.cut) { st.prevShape = st.shape; st.shape = 'cut'; drawSeg(); return runCut(); }
      st.shape = id; drawSeg(); render(); drawStatus();
    } }, name)));
  drawSeg();
  const tipEl = h('p', { class: 'stk-tip' });
  const drawStatus = () => {
    tipEl.classList.toggle('busy', st.busy);
    tipEl.textContent = t(st.busy ? (BGR.seg ? '去背中…' : '第一次使用要下載去背模型（約 20MB），請稍候…')
      : st.shape === 'cut' ? '點一下照片裡想保留的主體，可以重新選取' : '拖曳移動照片，用滑桿或雙指縮放');
  };
  drawStatus();
  const borderIn = h('input', { type: 'checkbox', checked: st.border, onchange: () => { st.border = borderIn.checked; render(); } });

  const exportBlob = () => {
    const out = h('canvas', { width: STK_SIZE, height: STK_SIZE });
    drawSticker(out.getContext('2d'), 0, 0, STK_SIZE / SQ);
    return stickerCanvasBlob(out);
  };
  const save = async (andSend) => saveStickerBlob(await exportBlob(), andSend);

  const body = h('div', { class: 'stk-maker' },
    h('div', { class: 'stk-stage' }, canvas),
    tipEl,
    h('label', { class: 'stk-row' }, h('span', {}, '縮放'), zoomIn),
    h('div', { class: 'stk-row' }, h('span', {}, '形狀'), shapeSeg),
    h('label', { class: 'stk-row stk-check' }, borderIn, h('span', {}, '加白邊')),
    h('button', { class: 'btn stk-change', onclick: () => { close(); pickStickerPhoto(); } }, icon('image'), ' 換一張照片'));
  const actions = [{ label: '取消' }, { label: S.active ? '只儲存' : '儲存貼圖', primary: !S.active, onClick: () => save(false) }];
  if (S.active) actions.push({ label: '儲存並傳送', primary: true, onClick: () => save(true) });
  const close = modal('照片做貼圖', body, actions, () => URL.revokeObjectURL(src.url), 'stk-modal');
  render();
}
