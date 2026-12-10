'use strict';
/* ───────────── AI 做貼圖 ─────────────
 * 輸入文字描述 → 伺服器轉給管理員設定的 AI（例如 LM Studio 的 Gemma 畫 SVG，或圖片模型直接出圖）
 * → 在瀏覽器裡轉成 512×512 的貼圖（可加白邊）→ 存進「我的貼圖」。
 */
const AI_STYLE_OPTS = [['cute', '可愛卡通'], ['flat', '扁平圖示'], ['doodle', '手繪塗鴉']];
const AIS = { style: 'cute', last: '' };

function loadImg(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('AI 回傳的圖片無法顯示，換個描述再試一次'));
    img.src = url;
  });
}

// 把 AI 的結果排進 512×512 的貼圖，主體四周可描一圈白邊
function composeAiSticker(src, sw, sh, border) {
  const out = document.createElement('canvas');
  out.width = out.height = STK_SIZE;
  const ctx = out.getContext('2d');
  const M = Math.round(STK_SIZE * 0.06), box = STK_SIZE - M * 2;
  const k = Math.min(box / sw, box / sh);
  const w = Math.round(sw * k), hh = Math.round(sh * k);
  const x = Math.round((STK_SIZE - w) / 2), y = Math.round((STK_SIZE - hh) / 2);
  const art = document.createElement('canvas');
  art.width = w; art.height = hh;
  const actx = art.getContext('2d');
  actx.imageSmoothingQuality = 'high';
  actx.drawImage(src, 0, 0, w, hh);
  if (border) {
    const white = silhouette(art), r = STK_SIZE * 0.022;
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,.22)'; ctx.shadowBlur = STK_SIZE * 0.02; ctx.shadowOffsetY = STK_SIZE * 0.006;
    ctx.drawImage(white, x, y);
    ctx.restore();
    for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2; ctx.drawImage(white, x + Math.cos(a) * r, y + Math.sin(a) * r); }
  }
  ctx.drawImage(art, x, y);
  return out;
}

function aiStickerModal() {
  const st = { result: null, art: null, border: true, busy: false, closed: false };
  const desc = h('textarea', { class: 'input ai-desc', rows: 3, maxlength: 300, placeholder: '例如：一隻戴墨鏡的柴犬比讚，寫著「讚啦」' }, AIS.last);
  const styleSeg = h('div', { class: 'seg stk-seg' });
  const drawStyles = () => styleSeg.replaceChildren(...AI_STYLE_OPTS.map(([id, name]) =>
    h('button', { class: AIS.style === id ? 'on' : '', onclick: () => { AIS.style = id; drawStyles(); } }, name)));
  drawStyles();
  const stage = h('div', { class: 'stk-stage ai-stage' }, h('div', { class: 'ai-empty' }, '✨'));
  const status = h('p', { class: 'stk-tip' }, '描述你想要的貼圖：角色、表情、動作，也可以指定要寫的字。');
  const borderIn = h('input', { type: 'checkbox', checked: st.border, onchange: () => { st.border = borderIn.checked; draw(); } });
  const genBtn = h('button', { class: 'btn primary ai-gen', onclick: () => generate() }, '✨ 產生');

  const draw = () => {
    if (!st.art) return;
    st.result = composeAiSticker(st.art.src, st.art.w, st.art.h, st.border);
    st.result.className = 'ai-result';
    stage.replaceChildren(st.result);
  };
  const setBusy = (b) => { st.busy = b; genBtn.disabled = b; desc.disabled = b; status.classList.toggle('busy', b); };

  const generate = async () => {
    const prompt = desc.value.trim();
    if (!prompt) { desc.focus(); return toast('請輸入貼圖描述'); }
    if (st.busy) return;
    AIS.last = prompt;
    setBusy(true);
    const started = Date.now();
    let phase = 'wait';
    const tick = () => {
      const sec = Math.round((Date.now() - started) / 1000);
      status.textContent = t(phase === 'think' ? `AI 正在構思…（${sec} 秒）` : `AI 正在畫…（${sec} 秒）`);
    };
    let shownPartial = '';
    // 畫到一半的預覽（伺服器每秒更新一次）
    const showPartial = async (svg) => {
      if (!svg || svg === shownPartial) return;
      shownPartial = svg;
      const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
      try {
        const img = await loadImg(url);
        if (!st.busy || st.closed) return;
        const c = composeAiSticker(img, 512, 512, false);
        c.className = 'ai-result drawing';
        stage.replaceChildren(c);
      } catch { /* 還不完整，下一次再畫 */ } finally { URL.revokeObjectURL(url); }
    };
    tick();
    const timer = setInterval(tick, 1000);
    try {
      const { id } = await api('POST', '/api/ai/sticker', { prompt, style: AIS.style });
      let job;
      while (!st.closed) {
        await new Promise((r) => setTimeout(r, 1500));
        job = await api('GET', '/api/ai/sticker/' + id);
        if (job.status !== 'running') break;
        phase = job.chars ? 'draw' : job.thinking ? 'think' : phase;
        tick();
        showPartial(job.partial);
        if (Date.now() - started > 6 * 60e3) throw new Error('AI 伺服器太久沒有回應，請稍後再試');
      }
      if (st.closed) return;
      if (job.status === 'error') throw new Error(job.error);
      if (job.svg) {
        const url = URL.createObjectURL(new Blob([job.svg], { type: 'image/svg+xml' }));
        try { const img = await loadImg(url); st.art = { src: img, w: 512, h: 512 }; } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
      } else {
        // 圖片模型出的圖通常有背景，自動去背
        const img = await loadImg(job.image);
        status.textContent = t('去背中…');
        let src = img, w = img.naturalWidth, hh = img.naturalHeight;
        try { src = await removeBackground(img, w, hh); w = src.width; hh = src.height; } catch { /* 去背失敗就用原圖 */ }
        st.art = { src, w, h: hh };
      }
      draw();
      genBtn.textContent = t('🔄 重新產生');
      status.textContent = t('喜歡就儲存；不滿意可以改描述或重新產生。');
    } catch (e) {
      status.textContent = t(e.message);
      toast(e.message);
    } finally {
      clearInterval(timer);
      setBusy(false);
    }
  };

  const save = async (andSend) => {
    if (!st.result) { toast('先產生一張貼圖'); return false; }
    await saveStickerBlob(await stickerCanvasBlob(st.result), andSend);
  };
  const body = h('div', { class: 'stk-maker ai-maker' },
    desc,
    h('div', { class: 'stk-row' }, h('span', {}, '風格'), styleSeg),
    genBtn, status, stage,
    h('label', { class: 'stk-row stk-check' }, borderIn, h('span', {}, '加白邊')));
  const actions = [{ label: '取消' }, { label: S.active ? '只儲存' : '儲存貼圖', primary: !S.active, onClick: () => save(false) }];
  if (S.active) actions.push({ label: '儲存並傳送', primary: true, onClick: () => save(true) });
  modal('AI 做貼圖', body, actions, () => { st.closed = true; }, 'stk-modal');
  setTimeout(() => desc.focus(), 50);
}
