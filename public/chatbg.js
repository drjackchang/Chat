// 聊天室背景：每台裝置自己設定（像 LINE），存在這台裝置的 IndexedDB，不會上傳到伺服器，對方也看不到。
// 每個聊天室可以有自己的背景；沒設定的聊天室用「所有聊天室」的背景，再沒有就是主題原本的樣子。
// 存的值：{ type: 'none' }（不用背景）、{ type: 'preset', id }、{ type: 'image', blob }
const ChatBg = (() => {
  const PRESETS = [
    { id: 'sky', name: '晴空', css: 'linear-gradient(170deg, #bcd8f2 0%, #e4eefa 55%, #f3f7fc 100%)' },
    { id: 'mint', name: '薄荷', css: 'linear-gradient(170deg, #bfe6d6 0%, #e3f4ec 60%, #f4faf7 100%)' },
    { id: 'peach', name: '蜜桃', css: 'linear-gradient(170deg, #f8cdbd 0%, #fbe4da 55%, #fdf3ee 100%)' },
    { id: 'lilac', name: '紫藤', css: 'linear-gradient(170deg, #d6c8f0 0%, #ebe3f8 60%, #f6f2fc 100%)' },
    { id: 'sand', name: '奶茶', css: 'linear-gradient(170deg, #e6d6bf 0%, #f2e9dc 60%, #f9f5ef 100%)' },
    { id: 'night', name: '夜空', css: 'linear-gradient(170deg, #1d2a44 0%, #2b3a5c 55%, #3a4a6e 100%)', dark: true },
    { id: 'forest', name: '森林', css: 'linear-gradient(170deg, #1f3a32 0%, #2c4f43 60%, #3b6255 100%)', dark: true },
    { id: 'dots', name: '點點', css: 'radial-gradient(color-mix(in srgb, var(--accent) 28%, transparent) 1.6px, transparent 1.7px) 0 0 / 18px 18px, color-mix(in srgb, var(--accent) 8%, var(--bg))' },
  ];
  const DB = 'lian-chatbg', STORE = 'bg';
  let dbp = null;
  const urls = new Map(); // key → objectURL（圖片背景），重複打開同一個聊天室不用再讀一次
  function db() {
    if (!dbp) dbp = new Promise((resolve, reject) => {
      const r = indexedDB.open(DB, 1);
      r.onupgradeneeded = () => r.result.createObjectStore(STORE);
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
    return dbp;
  }
  async function tx(mode, fn) {
    const d = await db();
    return new Promise((resolve, reject) => {
      const t = d.transaction(STORE, mode);
      const req = fn(t.objectStore(STORE));
      t.oncomplete = () => resolve(req?.result);
      t.onerror = () => reject(t.error);
    });
  }
  const get = (k) => tx('readonly', (s) => s.get(k)).catch(() => undefined);
  const put = (k, v) => tx('readwrite', (s) => s.put(v, k));
  const del = (k) => tx('readwrite', (s) => s.delete(k));
  const allKeys = () => tx('readonly', (s) => s.getAllKeys()).catch(() => []);
  const keyOf = (chatId) => `${S.me.id}:${chatId}`;
  const ALL = () => `${S.me.id}:*`;
  function dropUrl(k) { const u = urls.get(k); if (u) URL.revokeObjectURL(u); urls.delete(k); }

  // 找出這個聊天室要用的背景：自己的設定 → 所有聊天室的設定 → 沒有
  async function resolve(chatId) {
    for (const k of [keyOf(chatId), ALL()]) {
      const v = await get(k);
      if (v) return { k, v };
    }
    return null;
  }
  function cssOf(found) {
    if (!found || found.v.type === 'none') return null;
    if (found.v.type === 'preset') {
      const p = PRESETS.find((x) => x.id === found.v.id);
      return p ? { css: p.css, dark: !!p.dark } : null;
    }
    if (found.v.type === 'image' && found.v.blob) {
      if (!urls.has(found.k)) urls.set(found.k, URL.createObjectURL(found.v.blob));
      return { css: `url("${urls.get(found.k)}") center / cover no-repeat`, dark: !!found.v.dark };
    }
    return null;
  }
  // 背景畫在整個聊天區（.main），訊息列表、輸入中提示那一條都一致；手機頂端狀態列那一段維持標題列的顏色
  function paint(el, bg) {
    el.style.background = bg ? `linear-gradient(var(--bar-strip, var(--sheet, var(--panel))), var(--bar-strip, var(--sheet, var(--panel)))) top / 100% env(safe-area-inset-top, 0px) no-repeat, ${bg.css}` : '';
    el.classList.toggle('has-bg', !!bg);
    el.classList.toggle('bg-dark', !!bg?.dark);
  }
  // 打開聊天室時套用；讀取是非同步的，回來時已經換到別的聊天室就不動
  async function apply(el, chatId) {
    if (!el || !S.me) return;
    try {
      const bg = cssOf(await resolve(chatId));
      if (el.isConnected && S.active === chatId) paint(el, bg);
    } catch { /* 讀不到就維持主題原本的背景 */ }
  }
  const refresh = () => { if (S.active && R.main) apply(R.main, S.active); };
  const clear = () => { if (R.main) paint(R.main, null); };

  // 照片縮到長邊 1800px 存成 JPEG，避免存太大；順便算平均亮度，深色照片讓時間、日期文字改用淺色
  async function prepare(file) {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, 1800 / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
    const ctx = c.getContext('2d');
    ctx.drawImage(bmp, 0, 0, c.width, c.height);
    bmp.close?.();
    const s = document.createElement('canvas'); s.width = 16; s.height = 16;
    const sc = s.getContext('2d'); sc.drawImage(c, 0, 0, 16, 16);
    const px = sc.getImageData(0, 0, 16, 16).data;
    let lum = 0; for (let i = 0; i < px.length; i += 4) lum += 0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2];
    lum /= px.length / 4;
    const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.86));
    if (!blob) throw new Error('無法讀取這張照片');
    return { type: 'image', blob, dark: lum < 110 };
  }

  async function save(chatId, val, forAll) {
    if (forAll) {
      // 套用到所有聊天室：清掉各聊天室自己的設定，統一用這個
      const mine = (await allKeys()).filter((k) => String(k).startsWith(`${S.me.id}:`));
      for (const k of mine) { await del(k); dropUrl(k); }
      if (val) await put(ALL(), val);
    } else {
      dropUrl(keyOf(chatId));
      await put(keyOf(chatId), val || { type: 'none' });
    }
    refresh();
  }

  async function open(chat) {
    const found = await resolve(chat.id).catch(() => null);
    const cur = found?.v ? (found.v.type === 'preset' ? found.v.id : found.v.type) : 'none';
    const allBox = h('input', { type: 'checkbox' });
    let close = null;
    const pick = async (val) => {
      try { await save(chat.id, val, allBox.checked); close?.(); toast(allBox.checked ? '已套用到所有聊天室' : '已更換背景'); }
      catch (e) { toast(e.message || '無法儲存背景'); }
    };
    const fileIn = h('input', { type: 'file', accept: 'image/*', class: 'hidden', onchange: async () => {
      const f = fileIn.files[0]; fileIn.value = '';
      if (!f) return;
      try { await pick(await prepare(f)); } catch (e) { toast(e.message || '無法讀取這張照片'); }
    } });
    const tile = (label, style, on, fn, extra) => h('button', { class: 'bg-tile' + (on ? ' on' : ''), onclick: fn },
      h('span', { class: 'sw', style }, extra || null), h('span', { class: 'l' }, t(label)));
    const body = h('div', { class: 'bg-picker' },
      h('div', { class: 'bg-grid' },
        tile('從相簿選擇', {}, cur === 'image', () => fileIn.click(), icon('image')),
        tile('不使用', { background: 'var(--bg)' }, cur === 'none', () => pick(null)),
        PRESETS.map((p) => tile(p.name, { background: p.css }, cur === p.id, () => pick({ type: 'preset', id: p.id })))),
      h('label', { class: 'bg-all' }, allBox, h('span', {}, t('套用到所有聊天室'))),
      h('p', { class: 'bg-note' }, t('背景只存在這台裝置，對方看不到。')),
      fileIn);
    close = modal('聊天背景', body, [], null, 'bg-modal');
  }
  return { apply, open, refresh, clear };
})();
