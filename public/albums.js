'use strict';
/* ───────────── Lian 相簿 ─────────────
 * 像 LINE：每個聊天室的成員可以建立相簿、一起加照片和影片。
 * - 聊天室資訊欄：「相簿」區，可以新增相簿、打開相簿
 * - 聊天裡的照片／影片：長按選單或看大圖時按「存到相簿」
 * - 聊天室外面：左邊（手機是底部）的「相簿」頁，列出所有聊天室的相簿
 * 伺服器 API 見 server.js 的「相簿」段落。
 */

const ALBUM_ACCEPT = 'image/*,video/*';
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
let albumSheet = null; // 目前開著的相簿畫面 { id, chatId, refresh, setTitle }

// 影片縮圖：#t=0.1 讓 iPhone 也會畫出第一個畫面（不加的話是空白）
const videoThumb = (url) => h('video', { src: url + '#t=0.1', preload: 'metadata', muted: true, playsinline: true });

function albumChatName(chatId) {
  const c = S.chats.get(chatId);
  return c ? chatMeta(c).name : '';
}
function albumCover(a, size) {
  const c = a.cover;
  const box = h('div', { class: 'album-cover', style: size ? { width: size + 'px', height: size + 'px' } : {} });
  if (!c) box.append(icon('image'));
  else if (c.type === 'video') box.append(videoThumb(c.url), h('span', { class: 'album-play' }, '▶'));
  else box.append(h('img', { src: c.url, alt: '', loading: 'lazy' }));
  return box;
}
function albumCard(a, size = 104) {
  return h('button', { class: 'album-card', onclick: () => openAlbum(a.id) },
    albumCover(a, size),
    h('b', {}, a.name),
    h('small', {}, t(`${a.count} 個項目`)));
}

// ── 聊天室資訊欄的「相簿」區
function chatAlbumsSection(chat) {
  const row = h('div', { class: 'album-row' }, h('div', { class: 'empty', style: { padding: '10px' } }, '載入中…'));
  const load = async () => {
    try {
      const { albums } = await api('GET', `/api/chats/${chat.id}/albums`);
      row.replaceChildren(
        h('button', { class: 'album-card add', onclick: () => newAlbumFlow(chat.id) },
          h('div', { class: 'album-cover', style: { width: '104px', height: '104px' } }, icon('plus')), h('b', {}, '新增相簿'), h('small', {}, ' ')),
        ...albums.map((a) => albumCard(a)));
    } catch (e) { row.replaceChildren(h('div', { class: 'empty', style: { padding: '10px' } }, e.message)); }
  };
  row.dataset.chatId = chat.id;
  row.reload = load;
  load();
  return row;
}

// ── 建立相簿：取名，然後可以馬上從手機或聊天室挑照片
function newAlbumFlow(chatId, seed) {
  const input = h('input', { class: 'input', placeholder: '相簿名稱', maxlength: 40 });
  const close = modal('新增相簿', h('div', {}, input,
    seed ? h('p', { class: 'muted', style: { marginTop: '10px' } }, t(`會一起加入 ${seed.messageIds?.length || seed.attachments?.length || 0} 個項目`)) : null), [
    { label: '取消' },
    { label: '建立', primary: true, onClick: async () => {
      const name = input.value.trim();
      if (!name) { toast('請輸入相簿名稱'); input.focus(); return false; }
      const { album } = await api('POST', `/api/chats/${chatId}/albums`, { name, ...(seed || {}) });
      toast(t(`已建立相簿「${album.name}」`));
      refreshAlbumViews(chatId);
      if (!seed) openAlbum(album.id);
    } },
  ]);
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) $('.modal-foot .btn.primary', input.closest('.modal'))?.click(); });
  setTimeout(() => input.focus(), 50);
  return close;
}

// ── 存到相簿：選一本（或建立新的）
async function saveToAlbum(chatId, payload) {
  let albums = [];
  try { ({ albums } = await api('GET', `/api/chats/${chatId}/albums`)); } catch (e) { return toast(e.message); }
  const add = async (a) => {
    try {
      const r = await api('POST', `/api/albums/${a.id}/items`, payload);
      toast(t(`已存到相簿「${a.name}」`));
      close(); refreshAlbumViews(chatId, a.id);
      return r;
    } catch (e) { toast(e.message); }
  };
  const list = h('div', { class: 'pick-list' },
    h('div', { class: 'pick-item', onclick: () => { close(); newAlbumFlow(chatId, payload); } },
      h('div', { class: 'album-cover', style: { width: '44px', height: '44px' } }, icon('plus')), h('span', { class: 'n' }, '建立新相簿')),
    albums.map((a) => h('div', { class: 'pick-item', onclick: () => add(a) },
      albumCover(a, 44), h('span', { class: 'n' }, a.name), h('small', { class: 'muted' }, String(a.count)))));
  const close = modal('存到相簿', list);
}
function saveMessageToAlbum(m) { saveToAlbum(m.chatId, { messageIds: [m.id] }); }

// ── 相簿畫面
async function openAlbum(id) {
  let album, items = [];
  try { ({ album, items } = await api('GET', `/api/albums/${id}`)); } catch (e) { return toast(e.message); }
  const grid = h('div', { class: 'media-grid album-grid' });
  const sub = h('p', { class: 'album-sub' });
  const fileIn = h('input', { type: 'file', accept: ALBUM_ACCEPT, multiple: true, class: 'hidden', onchange: () => {
    const files = [...fileIn.files]; fileIn.value = '';
    if (files.length) uploadToAlbum(album, files);
  } });
  const tools = h('div', { class: 'album-tools' },
    h('button', { class: 'btn primary small', onclick: () => fileIn.click() }, icon('plus'), '從手機加入'),
    h('button', { class: 'btn small', onclick: () => pickFromChat(album) }, icon('chat'), '從聊天室加入'),
    iconBtn('more', (e) => {
      const r = e.currentTarget.getBoundingClientRect();
      showMenu(r.left - 150, r.bottom + 4, [
        menuItem('整本打包下載', 'download', () => packModal({ albumId: album.id })),
        menuItem('重新命名', 'edit', () => renameAlbum(album)),
        S.chats.has(album.chatId) ? menuItem('打開聊天室', 'chat', () => { close(); openChat(album.chatId); }) : null,
        album.createdBy === S.me.id || S.me.role === 'admin' ? menuItem('刪除相簿', 'trash', () => deleteAlbum(album, close), true) : null,
      ]);
    }, '更多'));
  const draw = () => {
    sub.textContent = t(`${albumChatName(album.chatId)}・${items.length} 個項目`);
    grid.replaceChildren(...items.map((it) => {
      const a = it.attachment;
      const cell = it.type === 'video'
        ? h('div', { class: 'album-cell' }, videoThumb(a.url), h('span', { class: 'album-play' }, '▶'))
        : h('div', { class: 'album-cell' }, h('img', { src: a.url, alt: '', loading: 'lazy' }));
      cell.onclick = () => (it.type === 'video' ? videoBox(a) : lightbox(a));
      cell.oncontextmenu = (e) => { e.preventDefault(); itemMenu(it, e.clientX, e.clientY); };
      longPress(cell, (x, y) => itemMenu(it, x, y));
      return cell;
    }));
    if (!items.length) grid.replaceChildren(h('div', { class: 'empty album-empty' }, '相簿裡還沒有照片或影片，按「從手機加入」或「從聊天室加入」'));
  };
  const itemMenu = (it, x, y) => showMenu(x, y, [
    menuItem('下載', 'download', () => downloadFile(it.attachment)),
    menuItem('分享到其他 App', 'share', () => shareFile(it.attachment)),
    it.addedBy === S.me.id || album.createdBy === S.me.id || S.me.role === 'admin'
      ? menuItem('從相簿移除', 'trash', async () => {
        if (!(await confirmBox('要把這個項目從相簿移除嗎？聊天裡的原始訊息不受影響。'))) return;
        try { await api('DELETE', `/api/albums/${album.id}/items/${it.id}`); refresh(); refreshAlbumViews(album.chatId); } catch (e) { toast(e.message); }
      }, true) : null,
  ]);
  const refresh = async () => {
    try { ({ album, items } = await api('GET', `/api/albums/${album.id}`)); setTitle(album.name); draw(); }
    catch { close(); }
  };
  const close = modal(album.name, h('div', {}, sub, tools, grid, fileIn), [], () => { if (albumSheet?.id === album.id) albumSheet = null; }, 'wide album-modal');
  const head = $$('.album-modal .modal-head h3').pop();
  const setTitle = (s) => { if (head) head.textContent = s; };
  albumSheet = { id: album.id, chatId: album.chatId, refresh };
  draw();
}

// 手機長按（選單）；移動或太快放開就不算
function longPress(el, fn) {
  let tm = 0, sx = 0, sy = 0;
  el.addEventListener('touchstart', (e) => {
    const p = e.touches[0]; sx = p.clientX; sy = p.clientY;
    tm = setTimeout(() => { tm = 0; el.dataset.lp = '1'; fn(sx, sy); }, 500);
  }, { passive: true });
  el.addEventListener('touchmove', (e) => { const p = e.touches[0]; if (Math.hypot(p.clientX - sx, p.clientY - sy) > 10) clearTimeout(tm); }, { passive: true });
  el.addEventListener('touchend', () => clearTimeout(tm));
  // 長按後放開不要再觸發點擊（打開大圖）
  el.addEventListener('click', (e) => { if (el.dataset.lp) { delete el.dataset.lp; e.stopImmediatePropagation(); e.preventDefault(); } }, true);
}

// 影片：全螢幕播放，下面一樣有下載／分享／關閉
function videoBox(att) {
  const lb = h('div', { class: 'lightbox', onclick: (e) => { if (e.target === lb) lb.remove(); } },
    h('video', { src: att.url, controls: true, autoplay: true, playsinline: true, class: 'lb-video', ...VIDEO_ATTRS }),
    h('div', { class: 'lb-bar' },
      lbBtn('download', '下載', () => downloadFile(att)),
      lbBtn('share', '分享', () => shareFile(att)),
      lbBtn('x', '關閉', () => lb.remove())));
  document.body.append(lb);
}

// 副檔名判斷影片：有些手機選到的檔案沒有帶 MIME
const isVideoFile = (f) => f.type.startsWith('video/') || (!f.type && /\.(mp4|mov|m4v|webm|3gp|mkv)$/i.test(f.name));

// 大影片切成小段依序上傳，斷線時同一段最多重試 5 次
async function uploadVideoParts(file, onProgress) {
  const { id, partSize } = await api('POST', '/api/upload/start', { name: file.name, size: file.size, mime: file.type });
  const sendPart = (at) => new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open('POST', `/api/upload/${id}/part?at=${at}`);
    x.setRequestHeader('Authorization', 'Bearer ' + S.token);
    x.setRequestHeader('Content-Type', 'application/octet-stream');
    x.upload.onprogress = (e) => onProgress?.((at + e.loaded) / file.size);
    x.onload = () => {
      if (x.status < 300) return resolve();
      let d = {}; try { d = JSON.parse(x.responseText); } catch { /* ignore */ }
      reject(Object.assign(new Error(d.error || '上傳失敗'), { fatal: [400, 401, 403, 404, 413].includes(x.status) && d.error !== '上傳中斷' }));
    };
    x.onerror = x.ontimeout = () => reject(new Error('上傳失敗'));
    x.timeout = 120000;
    x.send(file.slice(at, at + partSize));
  });
  try {
    for (let at = 0; at < file.size; at += partSize) {
      for (let tries = 1; ; tries++) {
        try { await sendPart(at); break; } catch (e) {
          if (e.fatal || tries >= 5) throw e;
          await new Promise((r) => setTimeout(r, 1000 * 2 ** (tries - 1)));
        }
      }
    }
    return await api('POST', `/api/upload/${id}/finish`, {});
  } catch (e) { api('DELETE', `/api/upload/${id}`).catch(() => {}); throw e; }
}

async function uploadToAlbum(album, files) {
  const maxMB = S.config.maxUploadMB || 50, videoMB = S.config.maxVideoMB || maxMB;
  const atts = [], failed = [];
  const tt = toast(t(`上傳中 0／${files.length}…`), 24 * 3600e3);
  for (let [i, file] of files.entries()) {
    const name = file.name, video = isVideoFile(file), limit = video ? videoMB : maxMB;
    const progress = (p) => { tt.textContent = t(`上傳中 ${i + 1}／${files.length}… ${Math.round(p * 100)}%`); };
    try {
      if (file.size > limit * 1048576) throw new Error(`「${name}」超過 ${limit}MB 上限`);
      let extra = {}, att;
      if (video) {
        extra = await videoDims(file).catch(() => ({}));
        // 小影片一次傳完；大影片分段
        att = await (file.size > 20 * 1048576 && S.config.maxVideoMB ? uploadVideoParts : uploadXHR)(file, progress);
      } else if (/^image\/(jpeg|png|webp|gif|avif)$/.test(file.type)) {
        if (file.type !== 'image/gif') file = await resizeImage(file, 2560);
        extra = await imageDims(file).catch(() => ({}));
        att = await uploadXHR(file, progress);
      } else throw new Error(`「${name}」不是照片或影片`);
      atts.push({ ...att, ...extra, mime: file.type || (video ? 'video/mp4' : att.mime), type: video ? 'video' : 'image' });
    } catch (e) { failed.push(e.message); }      // 一個失敗不影響其他的
  }
  try {
    for (let i = 0, added = 0; i < atts.length; i += 100) {
      const r = await api('POST', `/api/albums/${album.id}/items`, { attachments: atts.slice(i, i + 100) });
      added += r.added;
      if (i + 100 >= atts.length) toast(t(`已加入 ${added} 個項目`));
    }
    if (atts.length) refreshAlbumViews(album.chatId, album.id);
  } catch (e) { failed.push(e.message); }
  tt.remove();
  for (const m of failed.slice(0, 3)) toast(m, 6000);
}

// 從聊天室挑照片、影片（可以一次選很多張）
async function pickFromChat(album) {
  let messages = [];
  try { ({ messages } = await api('GET', `/api/chats/${album.chatId}/media`)); } catch (e) { return toast(e.message); }
  const vis = messages.filter((m) => m.type === 'image' || m.type === 'video');
  const picked = new Set();
  const btn = { label: '加入', primary: true, onClick: async () => {
    if (!picked.size) { toast('請先選擇照片或影片'); return false; }
    const r = await api('POST', `/api/albums/${album.id}/items`, { messageIds: [...picked] });
    toast(t(`已加入 ${r.added} 個項目`));
    refreshAlbumViews(album.chatId, album.id);
  } };
  const grid = h('div', { class: 'media-grid album-grid pick' }, vis.map((m) => {
    const cell = h('div', { class: 'album-cell', onclick: () => {
      if (picked.has(m.id)) picked.delete(m.id); else picked.add(m.id);
      cell.classList.toggle('on', picked.has(m.id));
      const b = $$('.album-pick-modal .modal-foot .btn.primary').pop();
      if (b) b.textContent = picked.size ? t(`加入 ${picked.size} 個`) : t('加入');
    } }, m.type === 'video'
      ? [videoThumb(m.attachment.url), h('span', { class: 'album-play' }, '▶')]
      : h('img', { src: m.attachment.url, alt: '', loading: 'lazy' }),
    h('span', { class: 'album-check' }, icon('check')));
    return cell;
  }));
  modal('從聊天室加入', vis.length ? grid : h('div', { class: 'empty' }, '這個聊天室還沒有照片或影片'), [{ label: '取消' }, btn], null, 'wide album-modal album-pick-modal');
}

function renameAlbum(album) {
  const input = h('input', { class: 'input', value: album.name, maxlength: 40 });
  modal('重新命名相簿', input, [{ label: '取消' }, { label: '儲存', primary: true, onClick: async () => {
    await api('PATCH', `/api/albums/${album.id}`, { name: input.value });
    refreshAlbumViews(album.chatId, album.id);
  } }]);
  input.select();
}
async function deleteAlbum(album, closeSheet) {
  if (!(await confirmBox(`要刪除相簿「${album.name}」嗎？相簿裡的照片會一起刪除，聊天裡的原始訊息不受影響。`))) return;
  try { await api('DELETE', `/api/albums/${album.id}`); toast('已刪除相簿'); closeSheet(); refreshAlbumViews(album.chatId); }
  catch (e) { toast(e.message); }
}

// ── 聊天室外面的「相簿」頁：所有聊天室的相簿，依聊天室分組
async function renderAlbumsSide() {
  const body = h('div', { class: 'side-body albums-side' }, h('div', { class: 'empty' }, '載入中…'));
  R.side.replaceChildren(h('div', { class: 'side-head' }, h('h2', {}, '相簿')), body);
  let albums = [];
  try { ({ albums } = await api('GET', '/api/albums')); } catch (e) { return body.replaceChildren(h('div', { class: 'empty' }, e.message)); }
  if (S.view !== 'albums') return;
  if (!albums.length) {
    return body.replaceChildren(h('div', { class: 'empty albums-empty' },
      h('p', {}, '還沒有相簿'),
      h('p', { class: 'muted' }, '在聊天室按右上角的資訊 → 相簿 →「新增相簿」，或在聊天裡長按照片選「存到相簿」。')));
  }
  const groups = new Map();
  for (const a of albums) { if (!groups.has(a.chatId)) groups.set(a.chatId, []); groups.get(a.chatId).push(a); }
  body.replaceChildren(...[...groups].map(([chatId, list]) => h('section', { class: 'albums-group' },
    h('div', { class: 'section-title albums-chat', onclick: () => S.chats.has(chatId) && openChat(chatId) }, albumChatName(chatId) || '聊天室'),
    h('div', { class: 'album-wall' }, list.map((a) => albumCard(a, 0))))));
}

// ── 迴紋針 →「Lian 相簿」：從自己看得到的任何相簿挑照片、影片，直接傳到目前的聊天室
async function sendFromAlbums(chatId) {
  if (!chatId) return;
  let albums = [];
  try { ({ albums } = await api('GET', '/api/albums')); } catch (e) { return toast(e.message); }
  albums = albums.filter((a) => a.count > 0);
  const body = h('div', { class: 'album-send' });
  const picked = new Map(); // item id → item
  const sendBtn = () => $$('.album-send-modal .modal-foot .btn.primary').pop();
  const updateBtn = () => { const b = sendBtn(); if (b) b.textContent = picked.size ? t(`傳送 ${picked.size} 個`) : t('傳送'); };
  const showList = () => {
    picked.clear(); updateBtn();
    if (!albums.length) return body.replaceChildren(h('div', { class: 'empty' }, '還沒有放了照片的相簿。可以在聊天室資訊 → 相簿建立，或長按聊天裡的照片「存到相簿」。'));
    // 這個聊天室的相簿排前面
    const list = [...albums].sort((x, y) => (y.chatId === chatId) - (x.chatId === chatId));
    body.replaceChildren(h('div', { class: 'album-wall album-send-wall' }, list.map((a) => h('button', { class: 'album-card', onclick: () => showAlbum(a) },
      albumCover(a, 0), h('b', {}, a.name), h('small', {}, a.chatId === chatId ? t(`${a.count} 個項目`) : t(`${albumChatName(a.chatId) || '聊天室'}・${a.count} 個項目`))))));
  };
  const showAlbum = async (a) => {
    let items = [];
    body.replaceChildren(h('div', { class: 'empty' }, '載入中…'));
    try { ({ items } = await api('GET', `/api/albums/${a.id}`)); } catch (e) { toast(e.message); return showList(); }
    picked.clear(); updateBtn();
    const grid = h('div', { class: 'media-grid album-grid pick' }, items.map((it) => {
      const cell = h('div', { class: 'album-cell', onclick: () => {
        if (picked.has(it.id)) picked.delete(it.id); else picked.set(it.id, it);
        cell.classList.toggle('on', picked.has(it.id)); updateBtn();
      } }, it.type === 'video'
        ? [videoThumb(it.attachment.url), h('span', { class: 'album-play' }, '▶')]
        : h('img', { src: it.attachment.url, alt: '', loading: 'lazy' }),
      h('span', { class: 'album-check' }, icon('check')));
      return cell;
    }));
    body.replaceChildren(
      h('button', { class: 'album-send-back', onclick: showList }, icon('back'), h('span', {}, a.name)),
      items.length ? grid : h('div', { class: 'empty' }, '這個相簿是空的'));
  };
  modal('從 Lian 相簿傳送', body, [{ label: '取消' }, { label: '傳送', primary: true, onClick: () => {
    if (!picked.size) { toast('請先選擇照片或影片'); return false; }
    for (const it of picked.values()) queueSend({ chatId, msgType: it.type === 'video' ? 'video' : 'image', attachment: it.attachment });
  } }], null, 'wide album-modal album-send-modal');
  showList();
}

// 相簿有變動（自己或別人）：更新開著的相簿、資訊欄、相簿頁
function refreshAlbumViews(chatId, albumId) {
  if (albumSheet && (!albumId || albumSheet.id === albumId)) albumSheet.refresh();
  for (const row of $$('.album-row')) if (Number(row.dataset.chatId) === chatId) row.reload?.();
  if (S.view === 'albums') renderAlbumsSide();
}
