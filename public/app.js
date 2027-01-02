'use strict';
/* ───────────── Lian 前端 ───────────── */

// ── 基礎工具
const $ = (s, r = document) => r.querySelector(s);
// 介面文字一律經過 t() 翻譯（i18n.js）；使用者輸入的內容請用 raw() 包起來，才不會被翻
const I18N_ATTRS = new Set(['title', 'placeholder', 'aria-label', 'alt']);
const raw = (s) => document.createTextNode(s == null ? '' : String(s));
function h(tag, attrs, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') for (const [sk, sv2] of Object.entries(v)) sk.startsWith('--') ? el.style.setProperty(sk, sv2) : (el.style[sk] = sv2);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (['value', 'checked', 'disabled', 'muted'].includes(k)) el[k] = v;
    else el.setAttribute(k, v === true ? '' : I18N_ATTRS.has(k) ? t(v) : v);
  }
  for (const c of children.flat(Infinity)) if (c != null && c !== false) el.append(c instanceof Node ? c : t(String(c)));
  return el;
}

const ICONS = {
  tasks: '<path d="m3 6 1.6 1.6L7.5 4.7"/><path d="m3 13 1.6 1.6 2.9-2.9"/><circle cx="5" cy="19.5" r="1"/><line x1="11" y1="6.5" x2="21" y2="6.5"/><line x1="11" y1="13.5" x2="21" y2="13.5"/><line x1="11" y1="19.5" x2="21" y2="19.5"/>',
  calendar: '<rect x="3" y="4" width="18" height="18" rx="3"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/>',
  volume: '<path d="M11 5 6 9H2v6h4l5 4V5z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M19 5a10 10 0 0 1 0 14"/>',
  phone: '<path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.57 2.81.7A2 2 0 0 1 22 16.92z"/>',
  phoneOff: '<path d="M10.68 13.31a16 16 0 0 0 3.41 2.6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.57 2.81.7a2 2 0 0 1 1.72 2v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.42 19.42 0 0 1-3.33-2.67m-2.67-3.34a19.79 19.79 0 0 1-3.07-8.63A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91"/><line x1="23" y1="1" x2="1" y2="23"/>',
  video: '<polygon points="23 7 16 12 23 17 23 7"/><rect x="1" y="5" width="15" height="14" rx="2" ry="2"/>',
  videoOff: '<path d="M16 16v1a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h2m5.66 0H14a2 2 0 0 1 2 2v3.34l1 1L23 7v10"/><line x1="1" y1="1" x2="23" y2="23"/>',
  micOff: '<line x1="1" y1="1" x2="23" y2="23"/><path d="M9 9v3a3 3 0 0 0 5.12 2.12M15 9.34V4a3 3 0 0 0-5.94-.6"/><path d="M17 16.95A7 7 0 0 1 5 12v-2m14 0v2a7 7 0 0 1-.11 1.23"/><line x1="12" y1="19" x2="12" y2="23"/><line x1="8" y1="23" x2="16" y2="23"/>',
  check: '<polyline points="20 6 9 17 4 12"/>',
  album: '<rect x="7" y="7" width="14" height="14" rx="2.5"/><path d="M17 3H5.5A2.5 2.5 0 0 0 3 5.5V17"/><circle cx="12" cy="12" r="1.4"/><polyline points="21 17 17.5 13.5 10 21"/>',
  camera: '<path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/>',
  mapPin: '<path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/>',
  hash: '<line x1="4" y1="9" x2="20" y2="9"/><line x1="4" y1="15" x2="20" y2="15"/><line x1="10" y1="3" x2="8" y2="21"/><line x1="16" y1="3" x2="14" y2="21"/>',
  image: '<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/>',
  lock: '<rect x="4" y="11" width="16" height="10" rx="2.5"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
  ban: '<circle cx="12" cy="12" r="10"/><line x1="4.93" y1="4.93" x2="19.07" y2="19.07"/>',
  flag: '<path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/><line x1="4" y1="22" x2="4" y2="15"/>',
  chat: '<path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/>',
  users: '<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
  settings: '<line x1="4" y1="21" x2="4" y2="14"/><line x1="4" y1="10" x2="4" y2="3"/><line x1="12" y1="21" x2="12" y2="12"/><line x1="12" y1="8" x2="12" y2="3"/><line x1="20" y1="21" x2="20" y2="16"/><line x1="20" y1="12" x2="20" y2="3"/><line x1="1" y1="14" x2="7" y2="14"/><line x1="9" y1="8" x2="15" y2="8"/><line x1="17" y1="16" x2="23" y2="16"/>',
  plus: '<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>',
  search: '<circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>',
  send: '<line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/>',
  clip: '<path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48"/>',
  smile: '<circle cx="12" cy="12" r="10"/><path d="M8 14s1.5 2 4 2 4-2 4-2"/><line x1="9" y1="9" x2="9.01" y2="9"/><line x1="15" y1="9" x2="15.01" y2="9"/>',
  mic: '<path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="23"/>',
  x: '<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>',
  reply: '<polyline points="9 17 4 12 9 7"/><path d="M20 18v-2a4 4 0 0 0-4-4H4"/>',
  forward: '<polyline points="15 17 20 12 15 7"/><path d="M4 18v-2a4 4 0 0 1 4-4h12"/>',
  more: '<circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/>',
  info: '<circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/>',
  back: '<polyline points="15 18 9 12 15 6"/>',
  pin: '<line x1="12" y1="17" x2="12" y2="22"/><path d="M5 17h14v-1.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V6h1a2 2 0 0 0 0-4H8a2 2 0 0 0 0 4h1v4.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24Z"/>',
  bell: '<path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/>',
  bellOff: '<path d="M13.73 21a2 2 0 0 1-3.46 0"/><path d="M18.63 13A17.89 17.89 0 0 1 18 8"/><path d="M6.26 6.26A5.86 5.86 0 0 0 6 8c0 7-3 9-3 9h14"/><path d="M18 8a6 6 0 0 0-9.33-5"/><line x1="1" y1="1" x2="23" y2="23"/>',
  file: '<path d="M13 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><polyline points="13 2 13 9 20 9"/>',
  share: '<path d="M4 12v7a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7"/><polyline points="16 6 12 2 8 6"/><line x1="12" y1="2" x2="12" y2="15"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/>',
  edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/>',
  trash: '<polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>',
  copy: '<rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="2"/>',
  qr: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 14h3v3h-3zM20 14v.01M14 20v.01M17 20h4v-3"/>',
  scan: '<path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2"/><line x1="7" y1="12" x2="17" y2="12"/>',
  userPlus: '<path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="8.5" cy="7" r="4"/><line x1="20" y1="8" x2="20" y2="14"/><line x1="23" y1="11" x2="17" y2="11"/>',
  palette: '<circle cx="13.5" cy="6.5" r="1"/><circle cx="17.5" cy="10.5" r="1"/><circle cx="8.5" cy="7.5" r="1"/><circle cx="6.5" cy="12.5" r="1"/><path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.93 0 1.6-.75 1.6-1.69 0-.43-.17-.84-.44-1.15-.27-.31-.44-.71-.44-1.15 0-.93.75-1.69 1.69-1.69H16c3.31 0 6-2.69 6-6 0-4.96-4.5-8.32-10-8.32z"/>',
  moon: '<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>',
  sun: '<circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/>',
  network: '<circle cx="12" cy="5" r="2.5"/><circle cx="5" cy="18" r="2.5"/><circle cx="19" cy="18" r="2.5"/><line x1="11" y1="7.3" x2="6.2" y2="15.8"/><line x1="13" y1="7.3" x2="17.8" y2="15.8"/><line x1="7.5" y1="18" x2="16.5" y2="18"/>',
  zoomIn: '<circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/><line x1="11" y1="8" x2="11" y2="14"/><line x1="8" y1="11" x2="14" y2="11"/>',
  zoomOut: '<circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/><line x1="8" y1="11" x2="14" y2="11"/>',
  maximize: '<path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3"/>',
  refresh: '<polyline points="23 4 23 10 17 10"/><polyline points="1 20 1 14 7 14"/><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/>',
  idcard: '<rect x="2" y="4" width="20" height="16" rx="3"/><circle cx="8.5" cy="11" r="2.5"/><path d="M4.5 17c.7-1.8 2.2-2.8 4-2.8s3.3 1 4 2.8"/><line x1="15" y1="10" x2="19" y2="10"/><line x1="15" y1="14" x2="18" y2="14"/>',
  group: '<circle cx="9" cy="8" r="3.5"/><circle cx="17" cy="9" r="2.5"/><path d="M2 20c0-3.3 3.1-6 7-6s7 2.7 7 6"/><path d="M16 14.2c3 .2 6 2.2 6 5.8"/>',
};
const aurora = () => h('div', { class: 'aurora', 'aria-hidden': 'true' }, h('i'), h('i'), h('i'));
const icon = (name) => { const s = h('span', { class: 'icon' }); s.innerHTML = `<svg viewBox="0 0 24 24">${ICONS[name]}</svg>`; return s; };
const iconBtn = (name, onclick, title, cls = '') => h('button', { class: 'icon-btn ' + cls, onclick, title, 'aria-label': title }, icon(name));

const EMOJIS = ('😀 😃 😄 😁 😆 😅 🤣 😂 🙂 😉 😊 😇 🥰 😍 🤩 😘 😋 😛 😜 🤪 😝 🤗 🤭 🤫 🤔 😐 😑 😶 😏 😒 🙄 😬 😌 😔 😪 😴 😷 🤒 🥵 🥶 😵 🤯 🥳 😎 🤓 😕 😟 🙁 😮 😯 😲 😳 🥺 😦 😧 😨 😰 😥 😢 😭 😱 😖 😣 😞 😓 😩 😫 🥱 😤 😡 😠 🤬 😈 💀 💩 🤡 👻 👽 🤖 😺 😸 😹 😻 😼 🙀 😿 😾 ' +
  '👋 🤚 ✋ 🖖 👌 🤌 ✌️ 🤞 🤟 🤘 🤙 👈 👉 👆 👇 👍 👎 ✊ 👊 👏 🙌 👐 🤲 🙏 💪 ❤️ 🧡 💛 💚 💙 💜 🖤 🤍 💔 💕 💞 💓 💗 💖 💘 💝 ✨ 🔥 💯 🎉 🎊 🎁 🎂 🍰 🍕 🍔 🍟 🍜 🍣 🍱 🧋 ☕ 🍺 🍻 🥂 🍷 ⚽ 🏀 🎮 🎵 🎶 📷 💡 📌 ✅ ❌ ⭐ 🌈 ☀️ 🌙 ⛅ 🌧️ ❄️ 🌸 🌹 🌻 🐶 🐱 🐰 🐻 🐼 🐨 🐯 🦁 🐷 🐸 🐵 🐧 🐥 🦄').split(' ');
const STICKERS = ['😆', '🥰', '😭', '😡', '🤔', '😴', '🥳', '😱', '🙏', '👍', '👌', '🎉', '❤️', '💯', '🔥', '🤣', '😎', '🤗', '🥺', '😤', '🐶', '🐱', '🐻', '🐼', '🐰', '🐧', '🦄', '🌈', '☕', '🍻', '🎂', '💪'];
const QUICK = ['👍', '❤️', '😂', '😮', '😢', '🙏'];
const THEMES = [
  // a：淺色主色、d：深色主色、b：霓光風的第二個漸層色
  { id: 'violet', name: '紫藍', a: '#6d3ef0', d: '#8b6cff', b: '#3b82f6' },
  { id: 'teal', name: '青綠', a: '#0f8b7d', d: '#1fa595', b: '#06b6d4' },
  { id: 'blue', name: '海藍', a: '#2563eb', d: '#3b82f6', b: '#14b8a6' },
  { id: 'green', name: '草綠', a: '#16a34a', d: '#22a356', b: '#84cc16' },
  { id: 'orange', name: '橙', a: '#ea6a1f', d: '#e8772f', b: '#ec4899' },
  { id: 'rose', name: '莓紅', a: '#e11d63', d: '#e5397a', b: '#f472b6' },
  { id: 'graphite', name: '石墨', a: '#334155', d: '#64748b', b: '#94a3b8' },
];
// 介面風格：三份獨立的樣式表，切換時直接換掉（theme-boot.js 在載入時先套用，避免閃一下）
const STYLES = [
  { id: 'clean', name: '清爽', css: '/style.css?v=27', bg: ['#ffffff', '#16191e'] },
  { id: 'neon', name: '霓光', css: '/theme-neon.css?v=31', bg: ['#f6f4fb', '#07080d'] },
  { id: 'paper', name: '紙本', css: '/theme-paper.css?v=29', bg: ['#f4efe4', '#171614'] },
];
const styleOf = () => STYLES.find((s) => s.id === S.settings.style) || STYLES[0];
const AV_COLORS = ['#f2994a', '#eb5757', '#e0609a', '#9b6be0', '#5b7cf0', '#2d9cdb', '#1fb5a6', '#27ae60', '#c99a2e', '#6b7a8f'];

// ── 狀態
const S = {
  token: localStorage.getItem('linkup.token'),
  me: null, config: {},
  chats: new Map(), msgs: new Map(), hasMore: new Map(), loading: new Set(),
  users: new Map(), friends: [], friendReq: { incoming: [], outgoing: [] }, blocked: new Set(), adminOpen: 0,
  circles: [], contacts: new Map(), circle: null, chatFilter: 'all', peopleKind: 'all', peopleTerm: '',
  active: null, view: 'chats', showInfo: false,
  typing: new Map(), replyTo: null, editing: null,
  ws: null, wsRetry: 0, connected: false, hadConnected: false,
  settings: Object.assign({ theme: 'auto', style: 'clean', palette: 'violet', font: 'm', enterSend: true, push: false, pushPreview: true, sound: true, soundType: 'ding' },
    JSON.parse(localStorage.getItem('linkup.settings') || '{}')),
  menu: null, listTab: 'chats', // 聊天列表顯示「聊天」或「活動與專案」
};
const R = {}; // DOM refs

// ── 共用函式
const pad = (n) => String(n).padStart(2, '0');
const hm = (t) => { const d = new Date(t); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const sameDay = (a, b) => new Date(a).toDateString() === new Date(b).toDateString();
function listTime(t) {
  const d = new Date(t), n = new Date();
  if (sameDay(t, n)) return hm(t);
  const y = new Date(n); y.setDate(n.getDate() - 1);
  if (sameDay(t, y)) return '昨天';
  if (d.getFullYear() === n.getFullYear()) return `${d.getMonth() + 1}/${d.getDate()}`;
  return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`;
}
function dayLabel(t) {
  const d = new Date(t), n = new Date();
  if (sameDay(t, n)) return '今天';
  const y = new Date(n); y.setDate(n.getDate() - 1);
  if (sameDay(t, y)) return '昨天';
  if (LANG === 'en') return d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
  return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日（${'日一二三四五六'[d.getDay()]}）`;
}
function presenceText(u) {
  if (!u) return '';
  if (u.online) return '線上';
  if (!u.lastSeen) return '離線';
  const diff = Date.now() - u.lastSeen;
  if (diff < 60e3) return '剛剛上線';
  if (diff < 3600e3) return `${Math.floor(diff / 60e3)} 分鐘前上線`;
  if (diff < 86400e3) return `${Math.floor(diff / 3600e3)} 小時前上線`;
  return `最後上線 ${listTime(u.lastSeen)}`;
}
const fmtSize = (b) => b < 1024 ? b + ' B' : b < 1048576 ? (b / 1024).toFixed(1) + ' KB' : (b / 1048576).toFixed(1) + ' MB';
const isJumbo = (t) => t.length <= 24 && /^(?:\p{Extended_Pictographic}|\p{Emoji_Modifier}|‍|️|\s)+$/u.test(t) && /\p{Extended_Pictographic}/u.test(t);

function toast(text, ms = 2600) {
  let box = $('.toasts');
  if (!box) { box = h('div', { class: 'toasts' }); document.body.append(box); }
  const t = h('div', { class: 'toast' }, text);
  box.append(t);
  setTimeout(() => t.remove(), ms);
  return t;
}

function avatar(src, name, seed, size = 40, online = false) {
  const el = h('div', { class: 'av', style: { width: size + 'px', height: size + 'px', fontSize: Math.round(size * 0.42) + 'px' } });
  if (src) el.append(h('img', { src, alt: '', loading: 'lazy' }));
  else {
    el.style.background = AV_COLORS[Math.abs(Number(seed) || 0) % AV_COLORS.length];
    el.append(Array.from((name || '?').trim())[0] || '?');
  }
  if (online) el.append(h('span', { class: 'dot' }));
  return el;
}

async function api(method, url, body, opts = {}) {
  const headers = { ...(opts.headers || {}) };
  if (S.token) headers.Authorization = 'Bearer ' + S.token;
  if (body !== undefined && !opts.raw) headers['Content-Type'] = 'application/json';
  const res = await fetch(url, { method, headers, body: opts.raw ? body : body !== undefined ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && S.token && !url.startsWith('/api/login')) { logout(true); throw new Error('登入已過期'); }
  if (!res.ok) throw new Error(data.error || `錯誤 ${res.status}`);
  return data;
}

function uploadXHR(file, onProgress) {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open('POST', '/api/upload');
    x.setRequestHeader('Authorization', 'Bearer ' + S.token);
    x.setRequestHeader('X-Filename', encodeURIComponent(file.name || 'file'));
    x.setRequestHeader('Content-Type', file.type || 'application/octet-stream');
    x.upload.onprogress = (e) => e.lengthComputable && onProgress?.(e.loaded / e.total);
    x.onload = () => {
      let d = {}; try { d = JSON.parse(x.responseText); } catch { /* ignore */ }
      x.status < 300 ? resolve(d) : reject(new Error(d.error || '上傳失敗'));
    };
    x.onerror = () => reject(new Error('上傳失敗'));
    x.send(file);
  });
}

function saveSettings() { localStorage.setItem('linkup.settings', JSON.stringify(S.settings)); applySettings(); }
function applySettings() {
  const root = document.documentElement;
  const dark = S.settings.theme === 'dark' || (S.settings.theme === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  root.dataset.theme = dark ? 'dark' : 'light';
  root.dataset.font = S.settings.font;
  const th = THEMES.find((t) => t.id === S.settings.palette) || THEMES[0];
  const st = styleOf();
  root.dataset.style = st.id;
  const link = $('#style-sheet');
  if (link && link.getAttribute('href') !== st.css) link.setAttribute('href', st.css);
  // 霓光風兩種模式都用鮮豔的主色加漸層；其他風格深色模式用較亮的主色
  root.style.setProperty('--accent', st.id === 'neon' ? th.a : dark ? th.d : th.a);
  root.style.setProperty('--accent2', st.id === 'neon' ? th.b : 'var(--accent)');
  $('meta[name="theme-color"]')?.setAttribute('content', st.bg[dark ? 1 : 0]);
  // App：狀態列（時間、電量）和底部導覽列的圖示顏色跟著 Lian 的主題，不然手機是深色模式、Lian 用淺色時圖示會變白色看不到
  if (typeof setNativeBars === 'function') setNativeBars(dark, S.settings.theme === 'auto');
}
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applySettings);

const cacheUser = (u) => { if (u) S.users.set(u.id, { ...(S.users.get(u.id) || {}), ...u }); };
function userOf(id) {
  const u = S.users.get(id) || { id, displayName: '已刪除的帳號', gone: true };
  const nick = S.contacts?.get(id)?.nickname;
  return nick ? { ...u, displayName: nick, realName: u.displayName } : u;
}

// ── 聊天室資訊
function otherMember(c) { return c.members.find((m) => m.id !== S.me.id) || (c.type === 'direct' ? { id: 0 } : c.members[0]); }
function chatMeta(c) {
  if (c.type === 'note') return { name: '我的筆記', sub: '只有你看得到的私人空間', av: (s) => avatar(null, t('筆'), 2, s) };
  if (c.type === 'direct') {
    const u = userOf(otherMember(c).id);
    return { name: u.displayName, sub: presenceText(u), user: u, av: (s, dot = true) => avatar(u.avatar, u.displayName, u.id, s, dot && u.online) };
  }
  return { name: c.name, sub: `${c.members.length} 位成員`, count: c.members.length, av: (s) => avatar(c.avatar, c.name, c.id + 3, s) };
}
function preview(m, chat) {
  if (!m) return '';
  let t;
  if (m.removed) t = '訊息已被管理員移除';
  else if (m.deleted) t = '訊息已收回';
  else if (chat?.type === 'group' && isBlocked(m.senderId)) t = '已封鎖使用者的訊息';
  else if (m.type === 'text') return prefixed(m, chat, m.text);
  else t = { image: '[圖片]', video: '[影片]', audio: '[語音訊息]', sticker: '[貼圖]', file: `[檔案] ${m.attachment?.name || ''}`, location: m.type === 'location' ? locPreview(m) : '', call: m.type === 'call' ? callPreviewText(m) : '' }[m.type] || m.text;
  return prefixed(m, chat, window.t(t));
}
// 預覽前面加上「你：」或發話者名字；回傳的是已翻譯好的文字，畫面上請用 raw() 放進去
function prefixed(m, chat, text) {
  const sep = LANG === 'en' ? ': ' : '：';
  if (m.type === 'system' || !chat || chat.type === 'note') return text;
  if (m.senderId === S.me.id) return window.t('你：') + text;
  if (chat.type === 'group') return userOf(m.senderId).displayName + sep + text;
  return text;
}
function sortedChats() {
  return [...S.chats.values()]
    .filter((c) => c.type !== 'direct' || c.lastMessage || c.id === S.active)
    .sort((a, b) => (b.pinned - a.pinned) || ((b.lastMessage?.createdAt || b.createdAt) - (a.lastMessage?.createdAt || a.createdAt)));
}
function upsertChat(c) {
  if (!c) return;
  c.members.forEach(cacheUser);
  S.chats.set(c.id, c);
}

// ── 啟動
async function boot() {
  applySettings();
  if (!NATIVE && 'serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
  try { S.config = await api('GET', '/api/config'); } catch { S.config = {}; }
  if (!S.token) return renderAuth();
  try { const { user } = await api('GET', '/api/me'); S.me = user; cacheUser(user); }
  catch { return renderAuth(); }
  Lock.onBoot();
  await startApp();
}
async function startApp() {
  renderShell();
  // 讓伺服器知道推播要用哪種語言
  if (S.me.lang !== LANG) api('PATCH', '/api/me', { lang: LANG }).then(({ user }) => { S.me = user; }).catch(() => {});
  await Promise.all([loadChats(), loadFriends(), loadCircles(), loadContacts(), loadBlocks()]);
  if (S.me.role === 'admin') api('GET', '/api/admin/overview').then((o) => { S.adminOpen = o.openReports; if (o.openReports) toast(`有 ${o.openReports} 則檢舉待處理`); if (S.view === 'settings') renderSide(); }).catch(() => {});
  renderRailCircles();
  renderSide();
  connectWS();
  openChatFromUrl();
  openQrFromUrl();
  openPendingNativeChat();
  checkIncomingShare();
  syncPush();
}
async function loadChats() {
  const { chats } = await api('GET', '/api/chats');
  S.chats.clear();
  chats.forEach(upsertChat);
  updateBadges();
}
async function loadFriends() {
  const [{ friends }, { incoming, outgoing }] = await Promise.all([api('GET', '/api/friends'), api('GET', '/api/friends/requests')]);
  S.friends = friends;
  S.friendReq = { incoming, outgoing };
  [...friends, ...incoming, ...outgoing].forEach(cacheUser);
  updateBadges();
}
function logout(expired, message) {
  Lock.reset();
  STK.list = null; STK.editing = false;
  if (CALL.cur) hangUp();
  if (S.token && !expired) {
    const tok = S.token;
    disablePush(tok).finally(() => fetch('/api/logout', { method: 'POST', headers: { Authorization: 'Bearer ' + tok } }).catch(() => {}));
  }
  localStorage.removeItem('linkup.token');
  S.token = null; S.me = null; S.active = null;
  S.chats.clear(); S.msgs.clear(); S.circles = []; S.contacts = new Map(); S.circle = null; S.blocked = new Set(); S.adminOpen = 0;
  if (S.ws) { S.ws.onclose = null; S.ws.close(); S.ws = null; }
  renderAuth();
  if (message) toast(message, 5000);
  else if (expired) toast('登入已過期，請重新登入');
}

// ── 登入 / 註冊
function renderAuth() {
  let mode = 'login';
  const root = $('#root');
  const err = h('div', { class: 'err' });
  const f = {
    username: h('input', { class: 'input', placeholder: '例如 amy_chen', autocomplete: 'username', autocapitalize: 'off' }),
    displayName: h('input', { class: 'input', placeholder: '朋友會看到的名字' }),
    password: h('input', { class: 'input', type: 'password', placeholder: '至少 6 個字元', autocomplete: 'current-password' }),
    inviteCode: h('input', { class: 'input', placeholder: '向管理員索取' }),
    terms: h('input', { type: 'checkbox' }),
  };
  const regOnly = [
    h('label', { class: 'field' }, h('span', {}, '顯示名稱'), f.displayName),
    S.config.requireInvite ? h('label', { class: 'field' }, h('span', {}, '邀請碼'), f.inviteCode) : null,
  ].filter(Boolean);
  const termsRow = h('label', { class: 'check-row terms-row' }, f.terms, h('span', {}, '我已閱讀並同意',
    h('a', { href: legalUrl('terms'), target: '_blank', rel: 'noopener' }, '服務條款'), '與', h('a', { href: legalUrl('privacy'), target: '_blank', rel: 'noopener' }, '隱私權政策'),
    '，並了解本服務不容許任何令人反感的內容或騷擾行為。'));
  const submit = h('button', { class: 'btn primary', type: 'submit' }, '登入');
  const tabs = h('div', { class: 'tabs' });
  const setMode = (m) => {
    mode = m; err.textContent = '';
    tabs.replaceChildren(
      h('button', { type: 'button', class: m === 'login' ? 'on' : '', onclick: () => setMode('login') }, '登入'),
      S.config.allowRegister !== false ? h('button', { type: 'button', class: m === 'register' ? 'on' : '', onclick: () => setMode('register') }, '註冊') : null,
    );
    [...regOnly, termsRow].forEach((el) => el.classList.toggle('hidden', m !== 'register'));
    submit.textContent = t(m === 'login' ? '登入' : '建立帳號');
    f.password.autocomplete = m === 'login' ? 'current-password' : 'new-password';
  };
  const form = h('form', {
    onsubmit: async (e) => {
      e.preventDefault(); err.textContent = ''; submit.disabled = true;
      try {
        const body = { username: f.username.value.trim(), password: f.password.value };
        if (mode === 'register') {
          if (!f.terms.checked) throw new Error('請先閱讀並同意服務條款與隱私權政策');
          Object.assign(body, { displayName: f.displayName.value.trim(), inviteCode: f.inviteCode.value.trim(), acceptTerms: true });
        }
        const r = await api('POST', mode === 'login' ? '/api/login' : '/api/register', body);
        S.token = r.token; localStorage.setItem('linkup.token', r.token);
        S.me = r.user; cacheUser(r.user);
        await startApp();
      } catch (ex) { err.textContent = t(ex.message); }
      finally { submit.disabled = false; }
    },
  },
    h('label', { class: 'field' }, h('span', {}, 'ID'), f.username),
    ...regOnly,
    h('label', { class: 'field' }, h('span', {}, '密碼'), f.password),
    termsRow, err, submit);
  root.replaceChildren(aurora(), h('div', { class: 'auth' }, h('div', { class: 'auth-card' },
    h('div', { class: 'auth-logo' }, h('img', { src: '/icon-192.png', alt: '' }), h('h1', {}, S.config.name || 'Lian')),
    h('p', { class: 'auth-sub' }, '你的資料，存在你自己的伺服器上。'),
    tabs, form,
    h('div', { class: 'auth-legal' }, h('a', { href: legalUrl('privacy'), target: '_blank', rel: 'noopener' }, '隱私權政策'), '・', h('a', { href: legalUrl('terms'), target: '_blank', rel: 'noopener' }, '服務條款')))));
  setMode('login');
  f.username.focus();
}

// ── 主框架
function renderShell() {
  R.railMe = h('button', { class: 'me', title: '個人選單', 'aria-haspopup': 'menu', onclick: railMenu });
  R.chatsBadge = h('span', { class: 'badge hidden' });
  R.peopleBadge = h('span', { class: 'badge hidden' });
  R.conn = h('div', { class: 'conn', title: '連線狀態' });
  R.railBtns = {
    chats: h('button', { class: 'rail-btn', title: '聊天', onclick: () => setView('chats') }, icon('chat'), R.chatsBadge, h('em', {}, '聊天')),
    people: h('button', { class: 'rail-btn', title: '人脈', onclick: () => setView('people') }, icon('network'), R.peopleBadge, h('em', {}, '人脈')),
    albums: h('button', { class: 'rail-btn', title: '相簿', onclick: () => setView('albums') }, icon('album'), h('em', {}, '相簿')),
    tags: h('button', { class: 'rail-btn', title: '標籤', onclick: () => setView('tags') }, icon('hash'), h('em', {}, '標籤')),
    settings: h('button', { class: 'rail-btn', title: '設定', onclick: () => setView('settings') }, icon('settings'), h('em', {}, '設定')),
  };
  // 圈子自己捲動，上下還有內容時邊緣淡出；「新增圈子」固定在下面，不會被捲走
  R.railCircles = h('div', { class: 'rail-circles', onscroll: railFade });
  R.railAdd = h('button', { class: 'rail-circle add', title: '新增圈子', onclick: () => circleEditor() }, icon('plus'));
  new ResizeObserver(railFade).observe(R.railCircles);
  R.rail = h('nav', { class: 'rail' },
    h('div', { class: 'rail-logo', title: 'Lian' }, h('img', { src: '/icon-192.png', alt: '' })),
    R.railBtns.chats, R.railBtns.people, R.railBtns.albums, R.railBtns.tags,
    h('div', { class: 'rail-sep' }), R.railCircles, R.railAdd,
    h('div', { class: 'spacer' }), R.conn, R.railBtns.settings, R.railMe);
  R.side = h('aside', { class: 'side island' });
  R.main = h('main', { class: 'main island' });
  R.info = h('aside', { class: 'info island hidden' });
  R.shell = h('div', { class: 'shell' }, R.rail, R.side, listResizer(), R.main, R.info);
  $('#root').replaceChildren(aurora(), R.shell);
  renderRail();
  renderWelcome();
}
function renderRail() {
  R.railMe.replaceChildren(avatar(S.me.avatar, S.me.displayName, S.me.id, 40, true));
  for (const [k, b] of Object.entries(R.railBtns)) b.classList.toggle('active', S.view === k);
}
function railFade() {
  const el = R.railCircles;
  el.classList.toggle('more-up', el.scrollTop > 2);
  el.classList.toggle('more-down', el.scrollHeight - el.clientHeight - el.scrollTop > 2);
}
// 點頭像：深淺色、介面風格、個人設定。手機的分頁列直接進設定，裡面一樣可以調
function railMenu() {
  if (matchMedia('(max-width: 760px)').matches) return setView('settings');
  const set = (k, v) => { S.settings[k] = v; saveSettings(); renderRail(); if (S.view === 'settings') renderSide(); };
  const dark = document.documentElement.dataset.theme === 'dark', r = R.railMe.getBoundingClientRect();
  const styles = STYLES.map((s) => {
    const b = menuItem(s.name, 'palette', () => set('style', s.id));
    if (s === styleOf()) b.append(h('span', { class: 'menu-on' }, icon('check')));
    return b;
  });
  showMenu(r.right + 12, r.bottom, [
    menuItem(dark ? '切換成淺色' : '切換成深色', dark ? 'sun' : 'moon', () => set('theme', dark ? 'light' : 'dark')),
    h('div', { class: 'menu-label' }, '介面風格'), ...styles,
    h('div', { class: 'menu-label' }, '帳號'), menuItem('個人設定', 'settings', () => setView('settings'))]);
}
function setView(v) {
  if (v === 'people' && S.active) { S.active = null; S.showInfo = false; R.shell.classList.remove('in-chat'); }
  S.view = v; renderRail(); renderSide();
  if (v === 'people') showNetworkInMain();
  else if (v !== 'people' && !S.active && $('.net', R.main)) renderWelcome();
}
function renderWelcome() {
  const hour = new Date().getHours();
  const greet = hour < 5 ? '夜深了' : hour < 11 ? '早安' : hour < 14 ? '午安' : hour < 18 ? '下午好' : '晚安';
  const online = peopleIds().filter((id) => userOf(id).online);
  const tile = (emoji, title, sub, fn) => h('button', { class: 'tile', onclick: fn }, h('span', { class: 'tile-emo' }, icon(emoji)), h('b', {}, title), h('small', {}, sub));
  R.main.replaceChildren(h('div', { class: 'welcome' }, h('div', { class: 'welcome-inner' },
    h('div', { class: 'hello' }, LANG === 'en' ? t(greet) + ',' : `${greet}，`),
    h('h1', { class: 'grad-text' }, S.me.displayName),
    h('p', { class: 'lead' }, online.length ? `${online.length} 位朋友現在在線上` : '你的對話，只存在你自己的伺服器。'),
    online.length ? h('div', { class: 'online-row' }, online.slice(0, 8).map((id) => { const u = userOf(id); return h('button', { title: u.displayName, onclick: () => openDirect(id) }, avatar(u.avatar, u.displayName, id, 46, true), h('small', {}, u.displayName)); })) : null,
    h('div', { class: 'tiles' },
      tile('network', '人脈網絡', '從圈子、公司、標籤找人', () => { setView('people'); openNetwork(); }),
      tile('group', '建立圈子', '把人分進不同的生活圈', () => circleEditor()),
      tile('userPlus', '加好友', '掃 QR code 或用 ID 搜尋', findPeopleModal),
      tile('edit', '我的筆記', '只有你看得到的空間', openNote)),
    h('p', { class: 'tip' }, '小技巧：拖曳檔案即可傳送・Ctrl+V 貼上圖片・雙擊訊息按愛心'))));
}
function updateBadges() {
  let n = 0;
  for (const c of S.chats.values()) if (!c.muted) n += c.unread;
  if (!R.chatsBadge) return;
  R.chatsBadge.textContent = n > 99 ? '99+' : n;
  R.chatsBadge.classList.toggle('hidden', !n);
  document.title = (n ? `(${n}) ` : '') + (S.config.name || 'Lian');
  setAppBadge(n);
  const req = S.friendReq.incoming.length;
  R.peopleBadge.textContent = req > 99 ? '99+' : req;
  R.peopleBadge.classList.toggle('hidden', !req);
  R.peopleBadge.title = t(`${req} 個好友邀請`);
}
function setConn(ok) { S.connected = ok; R.conn?.classList.toggle('ok', ok); R.conn && (R.conn.title = t(ok ? '已連線' : '連線中斷，重新連線中…')); }

// ── 側邊欄
function renderSide() {
  if (!R.side) return;
  if (S.view === 'chats') {
    R.sideSearch = h('input', { class: 'input', placeholder: '搜尋聊天室或訊息', oninput: onSideSearch });
    R.sideList = h('div', { class: 'side-body' });
    R.side.replaceChildren(
      h('div', { class: 'side-head' }, h('h2', {}, '聊天'), h('div', {},
        iconBtn('calendar', () => eventModal(), '建立活動或專案'), iconBtn('group', newGroupModal, '建立群組'), iconBtn('userPlus', findPeopleModal, '加好友'))),
      h('div', { class: 'side-search' }, icon('search'), R.sideSearch),
      R.listTabs = h('div', { class: 'seg list-tabs' }),
      R.chatFilters = h('div', { class: 'filter-row' + (S.listTab === 'events' ? ' hidden' : '') }),
      R.sideList);
    renderChatFilters();
    renderChatList();
  } else if (S.view === 'people') {
    renderPeople();
  } else if (S.view === 'albums') {
    renderAlbumsSide();
  } else if (S.view === 'tags') {
    renderTagsSide();
  } else {
    renderSettings();
  }
}

let sideSearchTimer, sideSearchResults = null;
function onSideSearch() {
  clearTimeout(sideSearchTimer);
  const term = R.sideSearch.value.trim();
  sideSearchResults = null;
  renderChatList();
  if (term.length < 2) return;
  sideSearchTimer = setTimeout(async () => {
    try {
      const { results } = await api('GET', '/api/search?q=' + encodeURIComponent(term));
      if (R.sideSearch.value.trim() !== term) return;
      sideSearchResults = results; renderChatList();
    } catch { /* ignore */ }
  }, 300);
}

function highlight(text, term) {
  if (!term) return text;
  const i = text.toLowerCase().indexOf(term.toLowerCase());
  if (i < 0) return text;
  const start = Math.max(0, i - 20);
  return [start ? '…' : '', text.slice(start, i), h('mark', {}, text.slice(i, i + term.length)), text.slice(i + term.length)];
}

function renderChatList() {
  if (S.view !== 'chats' || !R.sideList) return;
  const term = R.sideSearch?.value.trim().toLowerCase() || '';
  renderListTabs();
  const inEvents = S.listTab === 'events';
  // 搜尋時聊天和活動一起找
  let list = term ? sortedChats().filter((c) => (inEvents || chatPassesFilter(c)) && chatMeta(c).name.toLowerCase().includes(term))
    : sortedChats().filter((c) => inEvents ? c.event : !c.event && chatPassesFilter(c));
  const items = inEvents && !term ? eventListItems(list) : list.map((c) => {
    if (c.event) return eventItem(c);
    const meta = chatMeta(c);
    const typers = [...(S.typing.get(c.id)?.keys() || [])];
    const pv = c.locked
      ? h('div', { class: 'preview' }, '已上鎖')
      : typers.length
      ? h('div', { class: 'preview typing' }, c.type === 'group' ? `${userOf(typers[0]).displayName} 正在輸入…` : '正在輸入…')
      : c.id !== S.active && getDraft(c.id)
        ? h('div', { class: 'preview' }, h('span', { class: 'draft-tag' }, '草稿：'), getDraft(c.id).replace(/\s+/g, ' '))
        : h('div', { class: 'preview' }, c.mentionId && c.id !== S.active ? h('span', { class: 'mention-flag' }, '有人提到你') : null,
          raw(preview(c.lastMessage, c)) || (c.type === 'note' ? '記下想法、存放檔案與連結' : ''));
    return h('div', {
      class: 'chat-item' + (c.id === S.active ? ' active' : ''),
      onclick: () => openChat(c.id),
      oncontextmenu: (e) => { e.preventDefault(); chatItemMenu(c, e.clientX, e.clientY); },
    },
      meta.av(48),
      h('div', { class: 'mid' },
        h('div', { class: 'row' },
          h('div', { class: 'name' }, meta.name, meta.count ? h('span', { class: 'count' }, ` ${meta.count}`) : null),
          c.type === 'direct' ? circleDots(otherMember(c).id) : null,
          c.locked ? h('span', { class: 'flag' }, icon('lock')) : null,
          c.muted ? h('span', { class: 'flag' }, icon('bellOff')) : null,
          c.pinned ? h('span', { class: 'flag' }, icon('pin')) : null,
          h('span', { class: 'time' }, c.lastMessage ? listTime(c.lastMessage.createdAt) : '')),
        h('div', { class: 'row' }, pv,
          c.unread ? h('span', { class: 'unread' + (c.muted ? ' muted' : '') }, c.unread > 99 ? '99+' : c.unread) : null)));
  });
  const out = [];
  if (term && items.length) out.push(h('div', { class: 'section-title' }, '聊天室'));
  out.push(...items);
  if (sideSearchResults?.length) {
    out.push(h('div', { class: 'section-title' }, '訊息'));
    for (const m of sideSearchResults) {
      const c = S.chats.get(m.chatId);
      if (!c) continue;
      out.push(h('div', { class: 'search-hit', onclick: () => openChat(c.id, m.id) },
        h('div', { class: 'meta' }, `${chatMeta(c).name} · ${userOf(m.senderId).displayName} · ${listTime(m.createdAt)}`),
        h('div', {}, highlight(m.text, R.sideSearch.value.trim()))));
    }
  }
  if (!out.length) out.push(h('div', { class: 'empty' }, term ? '找不到結果' : inEvents ? '還沒有活動或專案。點右上角的日曆圖示，開始第一個吧！' : (S.circle || S.chatFilter === 'unread') ? '這個篩選下沒有聊天' : '還沒有聊天，去「人脈」找朋友聊聊吧！'));
  R.sideList.replaceChildren(...out);
}

function chatItemMenu(c, x, y) {
  showMenu(x, y, [
    menuItem(c.pinned ? '取消釘選' : '釘選聊天室', 'pin', () => patchChat(c.id, { pinned: !c.pinned })),
    menuItem(c.muted ? '開啟通知' : '關閉通知', c.muted ? 'bell' : 'bellOff', () => patchChat(c.id, { muted: !c.muted })),
    menuItem(c.locked ? '取消上鎖' : '上鎖', 'lock', () => Lock.toggleChat(c)),
    c.unread ? menuItem('標為已讀', 'check', () => markRead(c.id, true)) : null,
  ]);
}
async function patchChat(id, body) {
  try { const { chat } = await api('PATCH', `/api/chats/${id}`, body); upsertChat(chat); refreshChat(id); }
  catch (e) { toast(e.message); }
}

// ── 好友：送出邀請，對方同意才成為好友（對方也邀請過你的話會直接成為好友）
const isFriend = (uid) => S.friends.some((f) => f.id === uid);
/** 'friends'｜'outgoing'（我邀請了對方）｜'incoming'（對方邀請我）｜null */
function friendStatus(uid) {
  if (isFriend(uid)) return 'friends';
  if (S.friendReq.outgoing.some((u) => u.id === uid)) return 'outgoing';
  if (S.friendReq.incoming.some((u) => u.id === uid)) return 'incoming';
  return null;
}
const directChatWith = (uid) => [...S.chats.values()].find((c) => c.type === 'direct' && otherMember(c).id === uid);
async function friendAction(fn, okText) {
  try { await fn(); await loadFriends(); refreshPeopleViews(); if (okText) toast(okText); return true; }
  catch (e) { toast(e.message); return false; }
}
async function addFriend(u) {
  let status;
  const ok = await friendAction(async () => { ({ status } = await api('POST', '/api/friends', { userId: u.id })); });
  if (ok) toast(status === 'friends' ? t(`你和 ${u.displayName} 已經是好友了`) : t(`已送出好友邀請給 ${u.displayName}，對方同意後就是好友`));
  return ok;
}
const acceptFriend = (u) => friendAction(() => api('POST', `/api/friends/requests/${u.id}/accept`), t(`你和 ${u.displayName} 已經是好友了`));
const declineFriend = (u) => friendAction(() => api('POST', `/api/friends/requests/${u.id}/decline`), t('已拒絕好友邀請'));
const cancelFriendRequest = (u) => friendAction(() => api('DELETE', `/api/friends/requests/${u.id}`), t('已取消好友邀請'));
function openNote() {
  const note = [...S.chats.values()].find((c) => c.type === 'note');
  if (note) openChat(note.id);
}
async function openDirect(userId) {
  try {
    const { chat } = await api('POST', '/api/chats', { type: 'direct', userId });
    upsertChat(chat);
    S.view = 'chats'; renderRail(); renderSide();
    openChat(chat.id);
  } catch (e) { toast(e.message); }
}
// ── 設定
function renderSettings() {
  const me = S.me;
  const nameIn = h('input', { class: 'input', value: me.displayName, maxlength: 30 });
  const statusIn = h('input', { class: 'input', value: me.statusMsg, maxlength: 80, placeholder: '分享你的心情…' });
  const avatarIn = h('input', { type: 'file', accept: 'image/*', class: 'hidden', onchange: async () => {
    const file = avatarIn.files[0]; if (!file) return;
    try {
      const small = await resizeImage(file, 512);
      const att = await uploadXHR(small);
      const { user } = await api('PATCH', '/api/me', { avatar: att.url });
      S.me = user; cacheUser(user); renderRail(); renderSettings(); toast('頭像已更新');
    } catch (e) { toast(e.message); }
  } });
  const seg = (key, opts) => h('div', { class: 'seg' }, opts.map(([v, label]) =>
    h('button', { class: S.settings[key] === v ? 'on' : '', onclick: () => { S.settings[key] = v; saveSettings(); renderRail(); renderSettings(); } }, label)));
  const toggle = (key, label, sub, onChange) => h('label', { class: 'toggle-row' },
    h('div', { class: 'row-label' }, label, sub ? h('small', {}, sub) : null),
    h('span', { class: 'switch' }, h('input', { type: 'checkbox', checked: !!S.settings[key], onchange: async (e) => {
      S.settings[key] = e.target.checked;
      if (onChange && (await onChange(e.target.checked)) === false) { S.settings[key] = false; e.target.checked = false; }
      saveSettings();
      if (onChange) renderSettings();
    } }), h('span')));

  R.side.replaceChildren(
    h('div', { class: 'side-head' }, h('h2', {}, '設定')),
    h('div', { class: 'side-body settings' },
      h('div', { class: 'card' },
        h('div', { class: 'profile-hero' },
          h('div', { title: '更換頭像', onclick: () => avatarIn.click() }, avatar(me.avatar, me.displayName, me.id, 64)),
          h('div', {}, h('div', { style: { fontWeight: 700, fontSize: '1.1em' } }, me.displayName), h('div', { class: 'id' }, LANG === 'en' ? `ID: ${me.username}` : `ID：${me.username}`), h('div', { class: 'id' }, '點擊頭像即可更換'))),
        avatarIn,
        h('label', { class: 'field' }, h('span', {}, '顯示名稱'), nameIn),
        h('label', { class: 'field' }, h('span', {}, '狀態消息'), statusIn),
        h('button', { class: 'btn primary', onclick: async () => {
          try {
            const { user } = await api('PATCH', '/api/me', { displayName: nameIn.value, statusMsg: statusIn.value });
            S.me = user; cacheUser(user); renderRail(); renderSettings(); toast('已儲存');
          } catch (e) { toast(e.message); }
        } }, '儲存個人資料')),
      pushSettingsCard(toggle),
      Lock.settingsCard(),
      h('div', { class: 'card' }, h('h4', {}, '外觀'),
        h('div', { class: 'field' }, h('span', {}, '語言 Language'), h('div', { class: 'seg' }, [['auto', '跟隨裝置'], ['zh', '繁體中文'], ['en', 'English']].map(([v, label]) =>
          h('button', { class: (S.settings.lang || 'auto') === v ? 'on' : '', onclick: () => {
            if ((S.settings.lang || 'auto') === v) return;
            S.settings.lang = v; saveSettings();
            location.reload();   // 換語言後重新載入，所有畫面一次換好
          } }, v === 'zh' ? raw(label) : label)))),
        h('div', { class: 'field' }, h('span', {}, '介面風格'), seg('style', STYLES.map((s) => [s.id, s.name]))),
        h('div', { class: 'field' }, h('span', {}, '主題'), seg('theme', [['auto', '跟隨系統'], ['light', '淺色'], ['dark', '深色']])),
        h('div', { class: 'field' }, h('span', {}, '配色'), h('div', { class: 'palettes' }, THEMES.map((t) =>
          h('button', { class: 'palette' + (S.settings.palette === t.id ? ' on' : ''), onclick: () => { S.settings.palette = t.id; saveSettings(); renderSettings(); } },
            h('i', { style: { background: styleOf().id === 'neon' ? `linear-gradient(135deg, ${t.a}, ${t.b})` : t.a } }), t.name)))),
        h('div', { class: 'field', style: { marginBottom: 0 } }, h('span', {}, '字體大小'), seg('font', [['s', '小'], ['m', '中'], ['l', '大']]))),
      h('div', { class: 'card' }, h('h4', {}, '聊天'),
        toggle('enterSend', '按 Enter 送出', '關閉後使用 Ctrl/⌘ + Enter 送出')),
      storageSettingsCard(),
      ...safetySettingsCards(),
      h('div', { class: 'card' }, h('h4', {}, '帳號'),
        h('div', { class: 'btn-row' },
          h('button', { class: 'btn', onclick: changePasswordModal }, '變更密碼'),
          h('button', { class: 'btn', onclick: () => logout() }, icon('logout'), ' 登出')),
        h('button', { class: 'link-row danger', onclick: deleteAccountModal }, icon('trash'), h('span', {}, '刪除帳號'), h('em', {}, '永久刪除所有資料'))),
      h('div', { class: 'empty', style: { padding: '10px' } }, `${S.config.name || 'Lian'} · 自架伺服器 · ${location.host}`)));
}
function changePasswordModal() {
  const oldP = h('input', { class: 'input', type: 'password', autocomplete: 'current-password' });
  const newP = h('input', { class: 'input', type: 'password', autocomplete: 'new-password' });
  modal('變更密碼', [h('label', { class: 'field' }, h('span', {}, '目前密碼'), oldP), h('label', { class: 'field' }, h('span', {}, '新密碼'), newP)], [
    { label: '取消' },
    { label: '變更', primary: true, onClick: async () => { await api('PATCH', '/api/me', { oldPassword: oldP.value, newPassword: newP.value }); toast('密碼已變更'); } },
  ]);
}

// ── 群組
function friendPicker(excludeIds = [], preselected = []) {
  const chosen = new Set(preselected);
  const candidates = S.friends.filter((f) => !excludeIds.includes(f.id));
  const filterIn = h('input', { class: 'input', placeholder: '搜尋好友' });
  const list = h('div', { class: 'pick-list' });
  const draw = () => {
    const t = filterIn.value.trim().toLowerCase();
    const shown = candidates.filter((f) => !t || personMatch(f.id, t).ok);
    list.replaceChildren(...(shown.length ? shown.map((f) => {
      const u = userOf(f.id);
      return h('label', { class: 'pick-item' },
        h('input', { type: 'checkbox', checked: chosen.has(u.id), onchange: (e) => e.target.checked ? chosen.add(u.id) : chosen.delete(u.id) }),
        avatar(u.avatar, u.displayName, u.id, 36), h('span', { class: 'n' }, u.displayName), circleDots(u.id));
    }) : [h('div', { class: 'empty' }, candidates.length ? '沒有符合的好友' : '沒有可以加入的好友，請先加好友')]));
  };
  filterIn.addEventListener('input', draw);
  draw();
  return { el: [filterIn, list], chosen };
}
function newGroupModal() {
  const nameIn = h('input', { class: 'input', placeholder: '例如：週末登山團', maxlength: 40 });
  const picker = friendPicker();
  modal('建立群組', [h('label', { class: 'field' }, h('span', {}, '群組名稱'), nameIn), h('span', { style: { fontSize: '.85em', color: 'var(--muted)', fontWeight: 600 } }, '邀請成員'), picker.el], [
    { label: '取消' },
    { label: '建立', primary: true, onClick: async () => {
      const { chat } = await api('POST', '/api/chats', { type: 'group', name: nameIn.value, memberIds: [...picker.chosen] });
      upsertChat(chat); S.view = 'chats'; renderRail(); renderSide(); openChat(chat.id);
    } },
  ]);
  nameIn.focus();
}
function addMembersModal(chat) {
  const picker = friendPicker(chat.members.map((m) => m.id));
  modal('邀請成員', picker.el, [
    { label: '取消' },
    { label: '邀請', primary: true, onClick: async () => {
      if (!picker.chosen.size) return;
      const r = await api('POST', `/api/chats/${chat.id}/members`, { userIds: [...picker.chosen] });
      upsertChat(r.chat); refreshChat(chat.id);
    } },
  ]);
}

// ── 開啟聊天室
async function openChat(id, jumpId) {
  const chat = S.chats.get(id);
  if (!chat) return;
  if (!(await Lock.enter(chat))) return;
  if (S.active !== id) { S.replyTo = null; S.editing = null; }
  const mentionId = chat.mentionId;
  S.active = id;
  if (S.view !== 'chats') { S.view = 'chats'; renderRail(); renderSide(); } else renderChatList();
  syncListTab(chat);
  R.shell.classList.add('in-chat');
  renderMain();
  if (!S.msgs.has(id)) await loadMessages(id);
  else { renderMessages({ keep: 'bottom' }); syncActive(); }
  if (jumpId) jumpTo(jumpId);
  showMentionJump(!jumpId && mentionId);
  markRead(id);
  if (S.showInfo) renderInfo();
  if (matchMedia('(pointer: fine)').matches) R.input?.focus();
}
// Android 返回鍵：關掉最上層的東西（選單、圖片、對話框、表情面板、搜尋、資訊欄），再來是離開聊天室、回到聊天列表。
// 都沒有可以關的就回傳 false，App 退到背景。通話中不處理，避免誤觸。
function handleBack() {
  if (typeof S === 'undefined' || !S.me) return false;
  if ($('.call-ov')) return true;
  if (Lock.up()) return Lock.back();
  if (S.menu) { closeMenu(); return true; }
  const lb = $('.lightbox'); if (lb) { lb.remove(); return true; }
  const ovs = document.querySelectorAll('.overlay');
  if (ovs.length) {
    const ov = ovs[ovs.length - 1];
    const x = ov.querySelector('.modal-head .icon-btn');
    if (x) x.click(); else ov.remove();
    return true;
  }
  const picker = R.composer && $('.picker', R.composer); if (picker) { picker.remove(); return true; }
  if (R.searchBar && !R.searchBar.classList.contains('hidden')) { toggleSearch(); return true; }
  if (S.showInfo) { toggleInfo(); return true; }
  if (S.active) { closeChat(); return true; }
  if (S.view !== 'chats') { setView('chats'); return true; }
  return false;
}
function closeChat() {
  S.active = null; S.showInfo = false;
  R.shell.classList.remove('in-chat');
  R.info.classList.add('hidden');
  if (typeof ChatBg !== 'undefined') ChatBg.clear();
  if (S.view === 'people') showNetworkInMain(); else renderWelcome();
  renderChatList();
}
// 電腦版：拖曳聊天清單和聊天室中間的分隔線調整寬度，記在這台裝置；雙擊恢復預設
const LIST_W_KEY = 'lian-list-w';
function applyListWidth(w) {
  const root = document.documentElement;
  if (!w) { root.classList.remove('list-w'); root.style.removeProperty('--list-w'); return; }
  const max = Math.max(280, Math.min(640, innerWidth - 520));
  w = Math.round(Math.max(260, Math.min(max, w)));
  root.style.setProperty('--list-w', w + 'px'); root.classList.add('list-w');
  return w;
}
applyListWidth(Number(localStorage.getItem(LIST_W_KEY)) || 0);
addEventListener('resize', () => { const w = Number(localStorage.getItem(LIST_W_KEY)); if (w) applyListWidth(w); });
function listResizer() {
  const bar = h('div', { class: 'list-resizer', title: '拖曳調整聊天清單寬度（雙擊恢復）', role: 'separator', 'aria-orientation': 'vertical' });
  bar.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const startX = e.clientX, startW = R.side.getBoundingClientRect().width;
    bar.setPointerCapture(e.pointerId); bar.classList.add('dragging'); document.documentElement.classList.add('list-dragging');
    let w = startW;
    const move = (ev) => { w = applyListWidth(startW + ev.clientX - startX); };
    const up = () => {
      bar.removeEventListener('pointermove', move); bar.removeEventListener('pointerup', up); bar.removeEventListener('pointercancel', up);
      bar.classList.remove('dragging'); document.documentElement.classList.remove('list-dragging');
      try { localStorage.setItem(LIST_W_KEY, String(w)); } catch { /* ignore */ }
    };
    bar.addEventListener('pointermove', move); bar.addEventListener('pointerup', up); bar.addEventListener('pointercancel', up);
  });
  bar.addEventListener('dblclick', () => { applyListWidth(0); try { localStorage.removeItem(LIST_W_KEY); } catch { /* ignore */ } });
  return bar;
}
// 關閉聊天（像 LINE）：離開這個聊天室，對方再傳訊息也不會被自動標成已讀
function leaveChat() {
  if (!S.active) return;
  closeChat();
  toast('已關閉聊天，新訊息不會自動已讀');
}
async function loadMessages(chatId, older = false) {
  if (S.loading.has(chatId)) return;
  S.loading.add(chatId);
  try {
    const cur = S.msgs.get(chatId) || [];
    const before = older && cur.length ? cur[0].id : '';
    const { messages, hasMore } = await api('GET', `/api/chats/${chatId}/messages?limit=50${before ? '&before=' + before : ''}`);
    const merged = older ? [...messages, ...cur] : messages;
    S.msgs.set(chatId, merged);
    S.hasMore.set(chatId, hasMore);
    if (S.active === chatId) renderMessages({ keep: older ? 'prepend' : 'bottom' });
  } catch (e) { toast(e.message); }
  finally { S.loading.delete(chatId); }
}
async function jumpTo(id) {
  const chatId = S.active;
  for (let i = 0; i < 30; i++) {
    const list = S.msgs.get(chatId) || [];
    if (list.some((m) => m.id === id)) break;
    if (!S.hasMore.get(chatId)) return toast('找不到這則訊息');
    await loadMessages(chatId, true);
  }
  const el = R.msgList?.querySelector(`[data-id="${id}"]`);
  if (!el) return;
  el.scrollIntoView({ block: 'center', behavior: 'smooth' });
  el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash');
}
function markRead(chatId, force = false) {
  const c = S.chats.get(chatId);
  if (!c || !c.lastMessage || Lock.up()) return;
  if (!force && (document.visibilityState !== 'visible' || S.active !== chatId)) return;
  const me = c.members.find((m) => m.id === S.me.id);
  if (c.unread || (me && me.lastReadId < c.lastMessage.id)) {
    wsSend({ type: 'read', chatId, messageId: c.lastMessage.id });
    c.unread = 0; c.mentionId = null;
    if (me) me.lastReadId = c.lastMessage.id;
    updateBadges(); renderChatList();
  }
}
document.addEventListener('visibilitychange', () => { if (S.active) markRead(S.active); if (!document.hidden) checkUpdate(true); });

// ── 伺服器更新後，舊畫面自動換成新版（App 從背景回來、或重新連線時檢查）
async function checkUpdate(fromBackground) {
  if (!S.config?.version || S.updating) return;
  let v;
  try { v = (await api('GET', '/api/config')).version; } catch { return; }
  if (!v || v === S.config.version) return;
  const busy = CALL.cur || R.input?.value.trim() || document.querySelector('.modal-ov, .stk-modal');
  if (!busy && fromBackground) { S.updating = true; location.reload(); return; }
  if (S.updateShown) return;
  S.updateShown = true;
  const bar = h('button', { class: 'update-bar', onclick: () => { S.updating = true; location.reload(); } }, '✨ Lian 有新版本，點這裡更新');
  document.body.append(bar);
}
window.addEventListener('focus', () => { if (S.active) markRead(S.active); });

// ── 聊天主畫面
function renderMain() {
  const chat = S.chats.get(S.active);
  R.headAv = h('div');
  R.headName = h('div', { class: 'n' });
  R.headSub = h('div', { class: 's' });
  R.eventBar = h('div');
  R.pinBar = h('div');
  R.searchBar = h('div', { class: 'search-bar hidden' });
  R.msgList = h('div', { class: 'messages', onscroll: onMsgScroll });
  // 停在最底部時，圖片、影片、貼圖載入後內容變高，仍然保持在最新一則
  const stickOnLoad = () => { if (S.msgStick) R.msgList.scrollTop = R.msgList.scrollHeight; };
  R.msgList.addEventListener('load', stickOnLoad, true);
  R.msgList.addEventListener('loadedmetadata', stickOnLoad, true);
  R.msgRO?.disconnect();
  R.msgRO = keepScrollOnResize(R.msgList);
  R.media = new Map();
  R.typingInd = h('div', { class: 'typing-ind' });
  R.newBtn = h('button', { class: 'new-btn hidden', onclick: () => { R.msgList.scrollTop = R.msgList.scrollHeight; R.newBtn.classList.add('hidden'); } }, '↓ 新訊息');
  R.composer = composerBlocker(chat) || buildComposer(chat);
  const head = h('div', { class: 'chat-head' },
    iconBtn('back', closeChat, '返回', 'back-btn'),
    R.headAv,
    h('div', { class: 'title', onclick: toggleInfo }, R.headName, R.headSub),
    chat?.type === 'direct' && !chat.peerGone ? iconBtn('phone', () => startCall(chat.id, false), '語音通話', 'call-head-btn') : null,
    chat?.type === 'direct' && !chat.peerGone ? iconBtn('video', () => startCall(chat.id, true), '視訊通話', 'call-head-btn') : null,
    iconBtn('search', toggleSearch, '搜尋訊息'),
    iconBtn('info', toggleInfo, '聊天室資訊'),
    iconBtn('x', () => leaveChat(), '關閉聊天（新訊息不會自動已讀）', 'close-chat-btn'));
  R.mentionBtn = h('button', { class: 'mention-btn hidden' }, '@ 有人提到你');
  R.main.replaceChildren(head, R.eventBar, R.pinBar, R.searchBar, R.msgList, R.typingInd, R.newBtn, R.mentionBtn, R.composer);
  // 拖放上傳
  let dragDepth = 0; let hint = null;
  R.main.ondragenter = (e) => { if (!e.dataTransfer?.types.includes('Files')) return; e.preventDefault(); if (dragDepth++ === 0) { hint = h('div', { class: 'drop-hint' }, '放開以傳送檔案'); R.main.append(hint); } };
  R.main.ondragover = (e) => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault(); };
  R.main.ondragleave = () => { if (--dragDepth <= 0) { dragDepth = 0; hint?.remove(); } };
  R.main.ondrop = (e) => { e.preventDefault(); dragDepth = 0; hint?.remove(); sendFiles([...e.dataTransfer.files]); };
  renderChatHeader();
  if (R.input?.value) { autoGrow(); updateSendBtn(); }
  renderMessages({ keep: 'bottom' });
  if (typeof ChatBg !== 'undefined' && chat) ChatBg.apply(R.main, chat.id);
}
function renderChatHeader() {
  const chat = S.chats.get(S.active);
  if (!chat || !R.headName) return;
  const meta = chatMeta(chat);
  R.headAv.replaceChildren(meta.av(40));
  R.headName.replaceChildren(meta.name, meta.count ? h('span', { style: { color: 'var(--muted)', fontWeight: 500 } }, ` ${meta.count}`) : '', (chat.type === 'direct' && circleChips(otherMember(chat).id, 3)) || '');
  const typers = [...(S.typing.get(chat.id)?.keys() || [])];
  R.headSub.className = 's' + (typers.length ? ' typing' : '');
  R.headSub.textContent = t(typers.length ? (chat.type === 'group' ? `${typers.map((id) => userOf(id).displayName).join('、')} 正在輸入…` : '正在輸入…') : meta.sub);
  R.typingInd.replaceChildren(...(typers.length ? [h('span', { class: 'dots' }, h('span'), h('span'), h('span')), t(chat.type === 'group' ? `${userOf(typers[0]).displayName} 正在輸入` : '對方正在輸入')] : []));
  renderEventBar();
  const pm = chat.pinnedMessage;
  R.pinBar.replaceChildren(...(pm && !pm.deleted ? [h('div', { class: 'pin-bar', onclick: () => jumpTo(pm.id) },
    icon('pin'), h('div', { class: 't' }, h('b', {}, userOf(pm.senderId).displayName + (LANG === 'en' ? ': ' : '：')), raw(preview(pm))),
    iconBtn('x', (e) => { e.stopPropagation(); patchChat(chat.id, { pinnedMessageId: null }); }, '取消置頂'))] : []));
}
// 摺疊／展開、分割畫面、鍵盤開關時訊息區大小會變：原本在最底就維持在最底，
// 否則讓畫面最上面那則訊息留在原來的位置，不會跳到別處。
function keepScrollOnResize(el) {
  let atBottom = true, anchor = null, anchorTop = 0, raf = 0, w = 0, h = 0;
  const note = () => {
    // 大小剛改變、還沒調整完時的捲動是版面變動造成的，不是使用者捲的，不記錄
    if (el.clientWidth !== w || el.clientHeight !== h) return;
    atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    anchor = null;
    if (atBottom) return;
    const top = el.getBoundingClientRect().top;
    for (const m of el.children) {
      const r = m.getBoundingClientRect();
      if (r.bottom > top) { anchor = m; anchorTop = r.top - top; break; }
    }
  };
  el.addEventListener('scroll', () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(note); }, { passive: true });
  const ro = new ResizeObserver(() => {
    w = el.clientWidth; h = el.clientHeight;
    if (atBottom) el.scrollTop = el.scrollHeight;
    else if (anchor?.isConnected) el.scrollTop += anchor.getBoundingClientRect().top - el.getBoundingClientRect().top - anchorTop;
  });
  ro.observe(el);
  return ro;
}
// 日期標籤會黏在訊息區頂端（像 LINE）：只在捲動時浮出來，停下約 1 秒就淡出，不會一直蓋住訊息。
// 黏住的標籤加上 stuck；同時黏住好幾個（往上捲過好幾天）時只留最新那個。
let dayRaf = 0, dayTimer = 0;
function updateStuckDays() {
  const el = R.msgList;
  if (!el) return;
  let last = null;
  for (const d of el.querySelectorAll('.day')) {
    const next = d.nextElementSibling;
    const stuck = !!next && next.getBoundingClientRect().top < d.getBoundingClientRect().bottom - 2;
    d.classList.toggle('stuck', stuck);
    d.classList.remove('covered');
    if (stuck) { last?.classList.add('covered'); last = d; }
  }
}
function onDayScroll() {
  const el = R.msgList;
  el.classList.add('scrolling');
  clearTimeout(dayTimer);
  dayTimer = setTimeout(() => el.classList.remove('scrolling'), 1200);
  cancelAnimationFrame(dayRaf);
  dayRaf = requestAnimationFrame(updateStuckDays);
}

function onMsgScroll() {
  const el = R.msgList;
  onDayScroll();
  if (el.scrollTop < 120 && S.hasMore.get(S.active) && !S.loading.has(S.active)) loadMessages(S.active, true);
  S.msgStick = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  if (S.msgStick) R.newBtn.classList.add('hidden');
}

function renderMessages({ keep = 'auto' } = {}) {
  const el = R.msgList;
  const chat = S.chats.get(S.active);
  if (!el || !chat) return;
  const list = S.msgs.get(chat.id);
  const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  const prevH = el.scrollHeight, prevTop = el.scrollTop;
  const frag = document.createDocumentFragment();
  R.mediaUsed = new Set();
  if (!list) frag.append(h('div', { class: 'loading-more' }, '載入中…'));
  else {
    if (S.hasMore.get(chat.id)) frag.append(h('div', { class: 'loading-more' }, '向上捲動載入更多'));
    if (!list.length) frag.append(h('div', { class: 'empty' }, chat.type === 'note' ? '這是只屬於你的空間。\n可以存放筆記、連結、照片和檔案。' : '還沒有訊息，打聲招呼吧。'));
    let prev = null;
    S.lastMineId = list.findLast?.((x) => x.senderId === S.me.id && !x.deleted)?.id ?? null;
    for (const m of list) {
      if (!prev || !sameDay(prev.createdAt, m.createdAt)) frag.append(h('div', { class: 'day' }, h('span', {}, dayLabel(m.createdAt))));
      frag.append(msgEl(m, prev, chat));
      prev = m;
    }
    frag.append(...pendingEls(chat.id));
  }
  el.replaceChildren(frag);
  for (const k of R.media?.keys() || []) if (!R.mediaUsed.has(k)) R.media.delete(k);
  if (keep === 'bottom' || (keep === 'auto' && atBottom)) {
    el.scrollTop = el.scrollHeight;
    S.msgStick = true;
    R.newBtn?.classList.add('hidden');
    // 手機剛開畫面時版面可能還在變（鍵盤、安全區、圖片），之後再對齊幾次最底部
    if (keep === 'bottom') for (const ms of [50, 300, 800]) setTimeout(() => { if (S.msgStick && R.msgList === el) el.scrollTop = el.scrollHeight; }, ms);
  } else if (keep === 'prepend') el.scrollTop = el.scrollHeight - prevH + prevTop;
  else el.scrollTop = prevTop;
  requestAnimationFrame(updateStuckDays);
}

// 重畫訊息列表時沿用已經載入的圖片、影片、語音元素：不重新載入、高度不會先縮再撐開，
// 畫面就不會在傳訊、收訊時跳一下；正在播放的影片或語音也不會被打斷
function mediaNode(m, make) {
  const key = m.id + '|' + (m.attachment?.url || '');
  R.mediaUsed?.add(key);
  let n = R.media?.get(key);
  if (!n) { n = make(); R.media?.set(key, n); }
  return n;
}
// 載入前就先佔好圖片、影片的大小，不然載入後把訊息往上推，畫面會跳
function sized(el, a) {
  if (a?.w && a?.h) { el.style.aspectRatio = `${a.w} / ${a.h}`; el.style.width = `min(320px, 62vw, ${Math.round(380 * a.w / a.h)}px)`; }
  return el;
}
function linkify(text) {
  const frag = document.createDocumentFragment();
  const re = /https?:\/\/[^\s<>"]+[^\s<>".,;:!?)\]'」』）]/g;
  let last = 0, m;
  while ((m = re.exec(text))) {
    frag.append(text.slice(last, m.index), h('a', { href: m[0], target: '_blank', rel: 'noopener noreferrer' }, m[0]));
    last = m.index + m[0].length;
  }
  frag.append(text.slice(last));
  return frag;
}

// ── 網址預覽卡片：文字訊息裡的第一個網址，由伺服器抓標題、說明、縮圖（同一個網址只問一次）
const LINK_RE = /https?:\/\/[^\s<>"]+[^\s<>".,;:!?)\]'」』）]/;
const linkCache = new Map();
function getPreview(url) {
  let p = linkCache.get(url);
  if (!p) {
    p = api('GET', '/api/link-preview?url=' + encodeURIComponent(url)).then((r) => r.preview, () => null);
    p.then((v) => { p.value = v; p.done = true; });
    linkCache.set(url, p);
  }
  return p;
}
function linkCard(m) {
  if (m.type !== 'text' || m.deleted) return null;
  const url = LINK_RE.exec(m.text || '')?.[0];
  if (!url) return null;
  const slot = h('div', { class: 'link-slot' });
  const fill = (d) => {
    if (!d || !(d.title || d.image)) return;
    const list = R.msgList;
    const atBottom = list && list.contains(slot) && list.scrollHeight - list.scrollTop - list.clientHeight < 80;
    const img = d.image ? h('img', { src: d.image, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' }) : null;
    if (img) img.onerror = () => img.parentNode?.remove();
    slot.replaceChildren(h('a', { class: 'link-card', href: url, target: '_blank', rel: 'noopener noreferrer' },
      img ? h('div', { class: 'link-img' }, img) : null,
      h('div', { class: 'link-txt' },
        d.title ? h('div', { class: 'link-title' }, d.title) : null,
        d.description ? h('div', { class: 'link-desc' }, d.description) : null,
        h('div', { class: 'link-site' }, d.siteName || new URL(url).hostname))));
    if (atBottom) list.scrollTop = list.scrollHeight;
  };
  const p = getPreview(url);
  if (p.done) fill(p.value); else p.then(fill);
  return slot;
}

function msgEl(m, prev, chat) {
  if (m.type === 'system') return h('div', { class: 'sys', 'data-id': m.id }, m.text);
  const mine = m.senderId === S.me.id;
  const grouped = prev && prev.type !== 'system' && prev.senderId === m.senderId && m.createdAt - prev.createdAt < 5 * 60e3 && sameDay(prev.createdAt, m.createdAt);
  const u = userOf(m.senderId);
  const showAv = !mine && chat.type === 'group';

  let bubble;
  if (m.removed) bubble = h('div', { class: 'bubble deleted' }, '此訊息已被管理員移除');
  else if (m.deleted) bubble = h('div', { class: 'bubble deleted' }, mine ? '你已收回訊息' : '對方已收回訊息');
  else if (!mine && chat.type === 'group' && isBlocked(m.senderId) && !S.revealed?.has(m.id)) bubble = h('div', { class: 'bubble deleted blocked', title: '點一下顯示', onclick: () => { (S.revealed ||= new Set()).add(m.id); renderMessages(); } }, '已封鎖使用者的訊息・點一下顯示');
  else if (isExpired(m)) bubble = expiredBubble(m);
  else if (m.type === 'location') bubble = locationBubble(m);
  else if (m.type === 'call') bubble = callBubble(m, chat);
  else if (m.type === 'sticker' && m.attachment) bubble = h('div', { class: 'bubble sticker custom' },
    h('img', { src: m.attachment.url, alt: '貼圖', loading: 'lazy', draggable: 'false', width: 160, height: 160 }));
  else if (m.type === 'sticker') bubble = h('div', { class: 'bubble sticker' }, m.text);
  else if (m.type === 'image') {
    const a = m.attachment;
    const img = mediaNode(m, () => sized(h('img', { src: a.url, alt: a.name, loading: 'lazy', onclick: () => lightbox(a, m) }), a));
    bubble = h('div', { class: 'bubble media' }, m.replyTo ? quoteEl(m.replyTo) : null, img);
  } else if (m.type === 'video') bubble = h('div', { class: 'bubble media' }, mediaNode(m, () => sized(h('video', { src: a(m).url, controls: true, preload: 'metadata', playsinline: true, ...VIDEO_ATTRS }), a(m))), isExpired(m) ? null : videoMore(a(m)));
  else if (m.type === 'audio') bubble = h('div', { class: 'bubble audio' }, mediaNode(m, () => h('audio', { src: a(m).url, controls: true, preload: 'metadata' })));
  else if (m.type === 'file' && a(m).event) bubble = h('div', { class: 'bubble' }, eventFileCard(a(m)));
  else if (m.type === 'file') {
    bubble = h('div', { class: 'bubble' }, h('a', { class: 'file-card', href: a(m).url, download: a(m).name },
      h('div', { class: 'fi' }, icon('file')),
      h('div', {}, h('div', { class: 'fn' }, a(m).name), h('div', { class: 'fs' }, fmtSize(a(m).size) + ' · 點擊下載'))));
  } else if (m.type !== 'text') {
    // 以後新增的訊息種類：舊版畫面不要顯示成一串程式碼
    bubble = h('div', { class: 'bubble deleted' }, '這則訊息需要更新 App 才能顯示');
  } else {
    const jumbo = !m.replyTo && isJumbo(m.text);
    bubble = h('div', { class: 'bubble' + (jumbo ? ' jumbo' : '') },
      m.replyTo ? quoteEl(m.replyTo) : null, richText(m), m.editedAt ? h('span', { class: 'edited' }, '(已編輯)') : null);
  }

  // 已讀
  let readEl = null;
  if (mine && chat.type !== 'note' && !m.deleted) {
    const n = chat.members.filter((x) => x.id !== S.me.id && x.lastReadId >= m.id).length;
    if (n) readEl = h('span', { class: 'read' }, chat.type === 'group' ? `已讀 ${n}` : '已讀');
    else if (m.id === S.lastMineId) readEl = h('span', { class: 'read sent' }, '已傳送');
  }
  const meta = h('div', { class: 'meta' }, readEl, h('span', {}, hm(m.createdAt)));

  // 表情反應
  let reacts = null;
  if (m.reactions.length) {
    const groups = new Map();
    for (const r of m.reactions) groups.set(r.emoji, [...(groups.get(r.emoji) || []), r.userId]);
    reacts = h('div', { class: 'reactions' }, [...groups].map(([emoji, ids]) => h('button', {
      class: 'reaction' + (ids.includes(S.me.id) ? ' me' : ''),
      title: ids.map((id) => userOf(id).displayName).join('、'),
      onclick: () => wsSend({ type: 'react', messageId: m.id, emoji }),
    }, emoji, ids.length > 1 ? h('span', {}, ids.length) : null)));
  }

  const actions = m.deleted ? null : h('div', { class: 'msg-actions' },
    iconBtn('smile', (e) => quickReact(m, e), '表情反應'),
    iconBtn('reply', () => setReply(m), '回覆'),
    iconBtn('more', (e) => { const r = e.currentTarget.getBoundingClientRect(); messageMenu(m, r.left, r.bottom + 4); }, '更多'));

  const line = h('div', { class: 'line' }, bubble, meta, actions);
  if (!m.deleted) {
    line.addEventListener('contextmenu', (e) => { e.preventDefault(); messageMenu(m, e.clientX, e.clientY); });
    let lp;
    line.addEventListener('touchstart', (e) => { const t = e.touches[0]; lp = setTimeout(() => { navigator.vibrate?.(15); messageMenu(m, t.clientX, t.clientY); }, 480); }, { passive: true });
    ['touchend', 'touchmove', 'touchcancel'].forEach((ev) => line.addEventListener(ev, () => clearTimeout(lp), { passive: true }));
    bubble.addEventListener('dblclick', () => wsSend({ type: 'react', messageId: m.id, emoji: '❤️' }));
  }

  return h('div', { class: `msg ${mine ? 'mine' : 'theirs'}${grouped ? ' grouped' : ''}`, 'data-id': m.id },
    showAv ? h('div', { class: 'av-col' }, grouped ? null : h('div', { style: { cursor: 'pointer' }, onclick: () => profileModal(u) }, avatar(u.avatar, u.displayName, u.id, 34))) : null,
    h('div', { class: 'body' },
      showAv && !grouped ? h('div', { class: 'sender' }, u.displayName) : null,
      line, linkCard(m), tagChips(m), reacts));
}
const a = (m) => m.attachment || {};
function quoteEl(r) {
  const txt = r.deleted ? '訊息已收回' : ({ image: '[圖片]', video: '[影片]', audio: '[語音訊息]', sticker: '[貼圖]', file: `[檔案] ${r.name}`, location: '[位置]', call: '[通話]' }[r.type] || r.text);
  return h('span', { class: 'quote', onclick: (e) => { e.stopPropagation(); jumpTo(r.id); } }, h('b', {}, userOf(r.senderId).displayName), txt);
}

// ── 訊息操作
function menuItem(label, ic, fn, danger) {
  return h('button', { class: 'menu-item' + (danger ? ' danger' : ''), onclick: () => { closeMenu(); fn(); } }, icon(ic), label);
}
function showMenu(x, y, content) {
  closeMenu();
  const m = h('div', { class: 'menu' }, content);
  document.body.append(m);
  // 手機上要避開狀態列和底部的手勢列／導覽鍵：Android App 的 WebView 常常回報 0 的安全區，
  // 所以觸控螢幕底部至少留 80px，選單最下面的「收回」「刪除」才按得到
  const ins = safeInsets(), touch = matchMedia('(pointer: coarse)').matches;
  const top = Math.max(8, ins.top + 8), bottom = Math.max(touch ? 80 : 8, ins.bottom + 16);
  m.style.maxHeight = Math.max(160, innerHeight - top - bottom) + 'px';
  const r = m.getBoundingClientRect();
  m.style.left = Math.max(8, Math.min(x, innerWidth - r.width - 8)) + 'px';
  m.style.top = Math.max(top, Math.min(y, innerHeight - r.height - bottom)) + 'px';
  S.menu = m;
  setTimeout(() => document.addEventListener('pointerdown', onDocDown), 0);
}
function safeInsets() {
  const p = h('div', { style: { position: 'fixed', visibility: 'hidden', paddingTop: 'env(safe-area-inset-top)', paddingBottom: 'env(safe-area-inset-bottom)' } });
  document.body.append(p);
  const cs = getComputedStyle(p), r = { top: parseFloat(cs.paddingTop) || 0, bottom: parseFloat(cs.paddingBottom) || 0 };
  p.remove();
  return r;
}
function onDocDown(e) { if (S.menu && !S.menu.contains(e.target)) closeMenu(); }
function closeMenu() { S.menu?.remove(); S.menu = null; document.removeEventListener('pointerdown', onDocDown); }
// Esc 跟 Android 返回鍵一樣一層一層關：選單、圖片、對話框、表情、搜尋、資訊欄，最後是關閉聊天
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || e.isComposing || e.defaultPrevented) return;
  if (R.searchBar && e.target?.closest?.('.search-bar')) return; // 搜尋框自己處理 Esc
  const wasActive = S.active;
  if (handleBack() && wasActive && !S.active) toast('已關閉聊天，新訊息不會自動已讀');
});

function quickReact(m, e) {
  const r = e.currentTarget.getBoundingClientRect();
  showMenu(r.left, r.top - 60, h('div', { class: 'menu-reacts', style: { border: 0, margin: 0, padding: 0 } },
    QUICK.map((em) => h('button', { onclick: () => { wsSend({ type: 'react', messageId: m.id, emoji: em }); closeMenu(); } }, em))));
}
function messageMenu(m, x, y) {
  const chat = S.chats.get(m.chatId);
  const mine = m.senderId === S.me.id;
  const pinned = chat.pinnedMessage?.id === m.id;
  showMenu(x, y, [
    h('div', { class: 'menu-reacts' }, QUICK.map((em) => h('button', { onclick: () => { wsSend({ type: 'react', messageId: m.id, emoji: em }); closeMenu(); } }, em))),
    menuItem('回覆', 'reply', () => setReply(m)),
    m.type === 'location' ? menuItem('複製位置', 'copy', () => copyLocation(m)) : null,
    m.type === 'text' ? menuItem('複製', 'copy', () => navigator.clipboard.writeText(m.text).then(() => toast('已複製'))) : null,
    m.type !== 'call' && !isExpired(m) ? menuItem('轉傳', 'forward', () => forwardModal(m)) : null,
    chat.type !== 'note' ? menuItem(pinned ? '取消置頂' : '置頂訊息', 'pin', () => patchChat(chat.id, { pinnedMessageId: pinned ? null : m.id })) : null,
    m.type !== 'call' ? menuItem('加標籤', 'hash', () => tagEditor(m)) : null,
    m.type === 'sticker' && m.attachment && !hasSticker(m.attachment.url) ? menuItem('加入我的貼圖', 'plus', () => addStickerFromUrl(m.attachment)) : null,
    (m.type === 'image' || m.type === 'video') && !isExpired(m) ? menuItem('存到相簿', 'album', () => saveMessageToAlbum(m)) : null,
    m.type === 'image' && !isExpired(m) ? menuItem('做成貼圖', 'image', () => stickerFromMessage(m.attachment)) : null,
    m.attachment && !isExpired(m) ? menuItem('下載', 'download', () => downloadFile(m.attachment)) : null,
    m.attachment && m.type !== 'sticker' && !isExpired(m) ? menuItem('分享到其他 App', 'share', () => shareFile(m.attachment)) : null,
    mine && m.type === 'text' ? menuItem('編輯', 'edit', () => startEdit(m)) : null,
    mine ? menuItem('收回', 'trash', async () => { if (await confirmBox('要收回這則訊息嗎？所有人都將看不到內容。')) wsSend({ type: 'unsend', messageId: m.id }); }, true) : null,
    !mine && m.senderId && chat.type !== 'note' ? menuItem('檢舉', 'flag', () => reportModal({ messageId: m.id, userId: m.senderId }), true) : null,
    !mine && m.senderId && chat.type === 'group' && !isBlocked(m.senderId) ? menuItem(`封鎖 ${userOf(m.senderId).displayName}`, 'ban', () => blockUserFlow(m.senderId), true) : null,
    S.me.role === 'admin' && !mine && chat.type !== 'note' ? menuItem('移除訊息（管理員）', 'shield', async () => {
      if (await confirmBox('以管理員身分移除這則訊息？所有人都會看到「此訊息已被管理員移除」。')) api('DELETE', `/api/admin/messages/${m.id}`).then(() => toast('已移除')).catch((e) => toast(e.message));
    }, true) : null,
  ]);
}
function forwardModal(m) {
  const list = h('div', { class: 'pick-list' }, sortedChats().map((c) => {
    const meta = chatMeta(c);
    return h('div', { class: 'pick-item', onclick: () => {
      wsSend({ type: 'send', chatId: c.id, msgType: m.type, text: m.text, attachment: m.attachment });
      toast(`已轉傳到「${meta.name}」`); close();
    } }, meta.av(36, false), h('span', { class: 'n' }, meta.name));
  }));
  const close = modal('轉傳到…', list);
}
function setReply(m) {
  S.editing = null; S.replyTo = m;
  renderReplyBar(); R.input?.focus();
}
function startEdit(m) {
  S.replyTo = null; S.editing = m;
  R.input.value = m.text; autoGrow(); renderReplyBar(); updateSendBtn(); R.input.focus();
}
function renderReplyBar() {
  const m = S.replyTo || S.editing;
  if (!R.replyBar) return;
  if (!m) return R.replyBar.replaceChildren(), R.replyBar.classList.add('hidden');
  R.replyBar.classList.remove('hidden');
  R.replyBar.replaceChildren(
    icon(S.editing ? 'edit' : 'reply'),
    h('div', { class: 't' }, h('b', {}, S.editing ? '編輯訊息' : `回覆 ${userOf(m.senderId).displayName}`), raw(preview(m))),
    iconBtn('x', () => { if (S.editing) { R.input.value = getDraft(S.active); autoGrow(); updateSendBtn(); } S.replyTo = null; S.editing = null; renderReplyBar(); }, '取消'));
}

// ── 輸入區
// 照片、影片只開相簿（Android App 會改用系統的相片挑選器），其他檔案開檔案管理。
// capture：直接開相機拍照或錄影（手機上有效；電腦瀏覽器會忽略，改開選檔）
function pickFiles(accept, capture) {
  if (accept) R.fileIn.setAttribute('accept', accept); else R.fileIn.removeAttribute('accept');
  if (capture) R.fileIn.setAttribute('capture', 'environment'); else R.fileIn.removeAttribute('capture');
  R.fileIn.multiple = !capture;
  R.fileIn.click();
}
// 手機（觸控）才顯示「拍照」「錄影」，電腦上用不到相機拍攝
const canCapture = () => NATIVE || matchMedia('(pointer: coarse)').matches;
// 輸入框旁的相機鈕（像 LINE）：拍完直接傳出。
// iPhone 的相機本身可以切換照片／影片；Android 一次只能開其中一種，所以先問要拍照還是錄影。
function openCamera(e) {
  const android = (typeof ANDROID !== 'undefined' && ANDROID) || /Android/i.test(navigator.userAgent);
  if (!android) return pickFiles('image/*,video/*', true);
  const r = e.currentTarget.getBoundingClientRect();
  showMenu(r.left, r.top, [
    menuItem('拍照', 'camera', () => pickFiles('image/*', true)),
    menuItem('錄影', 'video', () => pickFiles('video/*', true)),
  ]);
  if (S.menu) S.menu.style.top = Math.max(8, r.top - S.menu.offsetHeight - 6) + 'px';
}
function composerBlocker(chat) {
  if (chat?.type !== 'direct') return null;
  if (chat.peerGone) return h('div', { class: 'composer-blocked' }, '對方已刪除帳號，無法再傳送訊息');
  const peer = otherMember(chat).id;
  if (!isBlocked(peer)) return null;
  return h('div', { class: 'composer-blocked' }, icon('ban'), h('span', {}, '你已封鎖這位使用者'),
    h('button', { class: 'btn', onclick: async () => { try { await setBlocked(peer, false); toast('已解除封鎖'); } catch (e) { toast(e.message); } } }, '解除封鎖'));
}
function buildComposer() {
  R.replyBar = h('div', { class: 'reply-bar hidden' });
  R.input = h('textarea', { rows: 1, placeholder: '輸入訊息', oninput: onInput, onkeydown: onKey, onpaste: onPaste });
  R.input.value = getDraft(S.active);
  R.fileIn = h('input', { type: 'file', multiple: true, class: 'hidden', onchange: () => { sendFiles([...R.fileIn.files]); R.fileIn.value = ''; } });
  // 按下送出時不要把焦點從輸入框搶走，鍵盤才不會收起來
  R.sendBtn = h('button', { class: 'send-btn', onclick: onSendClick, onmousedown: (e) => e.preventDefault(), onpointerdown: (e) => { if (document.activeElement === R.input) e.preventDefault(); }, title: '送出' });
  R.row = h('div', { class: 'composer-row' },
    iconBtn('clip', (e) => {
      const r = e.currentTarget.getBoundingClientRect();
      showMenu(r.left, r.top, [
        canCapture() ? menuItem('拍照', 'camera', () => pickFiles('image/*', true)) : null,
        canCapture() ? menuItem('錄影', 'video', () => pickFiles('video/*', true)) : null,
        menuItem('Lian 相簿', 'album', () => sendFromAlbums(S.active)),
        menuItem('檔案', 'file', () => pickFiles('')),
        menuItem('分享位置', 'mapPin', () => shareLocation()),
      ]);
      // 選單開在迴紋針上方，項目多寡不同也不會蓋住按鈕
      if (S.menu) S.menu.style.top = Math.max(8, r.top - S.menu.offsetHeight - 6) + 'px';
    }, '傳送檔案或位置'),
    R.camBtn = canCapture() ? iconBtn('camera', openCamera, '拍照或錄影', 'cam-btn') : null,
    R.galBtn = iconBtn('image', () => pickFiles('image/*,video/*'), '傳送照片或影片', 'gal-btn'),
    R.input,
    iconBtn('smile', togglePicker, '表情與貼圖'),
    R.sendBtn, R.fileIn);
  const box = h('div', { class: 'composer' }, R.replyBar, R.row);
  setupSuggest(box);
  renderReplyBar(); updateSendBtn();
  return box;
}
// 高度跟著內容長；scrollHeight 會捨去小數（Android 常差不到 1px），多留 2px，沒超過上限就不顯示捲軸
function autoGrow() {
  const el = R.input;
  el.style.height = 'auto';
  const want = el.scrollHeight + 2;
  el.style.height = Math.min(want, 160) + 'px';
  el.style.overflowY = want > 160 ? 'auto' : 'hidden';
}
function updateSendBtn() {
  const empty = !R.input.value.trim();
  // 打字時把相機鈕收起來，輸入框寬一點（像 LINE）
  R.camBtn?.classList.toggle('hidden', !empty);
  R.galBtn?.classList.toggle('hidden', !empty);
  R.sendBtn.replaceChildren(icon(empty && !S.editing ? 'mic' : S.editing ? 'check' : 'send'));
  R.sendBtn.title = t(empty && !S.editing ? '錄製語音' : '送出');
}
let lastTyping = 0;
function onInput() {
  autoGrow(); updateSendBtn(); updateSuggest();
  if (!S.editing) setDraft(S.active, R.input.value);
  if (R.input.value && Date.now() - lastTyping > 2500 && S.chats.get(S.active)?.type !== 'note') {
    lastTyping = Date.now(); wsSend({ type: 'typing', chatId: S.active });
  }
}
function onKey(e) {
  if (suggestKey(e)) return;
  if (e.key !== 'Enter' || e.isComposing) return;
  const send = S.settings.enterSend ? !e.shiftKey : (e.ctrlKey || e.metaKey);
  if (send) { e.preventDefault(); sendText(); }
}
function onPaste(e) {
  const files = [...(e.clipboardData?.files || [])];
  if (files.length) { e.preventDefault(); sendFiles(files); }
}
function onSendClick() { if (!R.input.value.trim() && !S.editing) startRecording(); else sendText(); }
function sendText() {
  const text = R.input.value.replace(/\s+$/, '');
  if (!text.trim()) return;
  if (S.editing) { if (!wsReady()) return; wsSend({ type: 'edit', messageId: S.editing.id, text }); }
  else queueSend({ chatId: S.active, msgType: 'text', text, replyTo: S.replyTo?.id, ...mentionsFor(text, S.chats.get(S.active)) });
  S.picked?.clear(); hideSuggest();
  if (!S.editing) setDraft(S.active, '');
  R.input.value = S.editing ? getDraft(S.active) : ''; S.replyTo = null; S.editing = null;
  autoGrow(); updateSendBtn(); renderReplyBar(); lastTyping = 0;
}
// 每個聊天室打到一半的字（草稿），離開聊天室或關掉 App 再回來都還在
function draftKey() { return 'lian-drafts-' + (S.me?.id || ''); }
function loadDrafts() {
  if (S.drafts?.key === draftKey()) return S.drafts.map;
  let map = {};
  try { map = JSON.parse(localStorage.getItem(draftKey()) || '{}') || {}; } catch { /* ignore */ }
  S.drafts = { key: draftKey(), map };
  return map;
}
function getDraft(chatId) { return (chatId && loadDrafts()[chatId]) || ''; }
function setDraft(chatId, text) {
  if (!chatId) return;
  const map = loadDrafts();
  if (text.trim()) map[chatId] = text; else if (map[chatId]) delete map[chatId]; else return;
  try { localStorage.setItem(draftKey(), JSON.stringify(map)); } catch { /* ignore */ }
}
function wsReady() {
  if (S.ws?.readyState === WebSocket.OPEN) return true;
  wsKick();
  toast('連線中斷，正在重新連線…'); return false;
}

// ── 待送訊息：斷線時先排隊、顯示「傳送中」，連上就送出；伺服器用 cid 擋重複
function outboxKey() { return 'lian-outbox-' + (S.me?.id || ''); }
function outbox() {
  if (S.outbox?.key === outboxKey()) return S.outbox.list;
  let list = [];
  try { list = JSON.parse(localStorage.getItem(outboxKey()) || '[]') || []; } catch { /* ignore */ }
  // 放太久（例如一天前關掉 App）的就不送了
  list = list.filter((x) => Date.now() - x.at < 24 * 3600e3);
  S.outbox = { key: outboxKey(), list };
  return list;
}
function saveOutbox() { try { localStorage.setItem(outboxKey(), JSON.stringify(outbox())); } catch { /* ignore */ } }
function newCid() { return Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10); }
function queueSend(payload) {
  if (!payload.chatId) return false;
  const item = { cid: newCid(), at: Date.now(), payload };
  outbox().push(item); saveOutbox();
  if (S.active === payload.chatId) renderMessages({ keep: 'bottom' });
  if (S.ws?.readyState === WebSocket.OPEN) sendQueued(item); else wsKick();
  return true;
}
function sendQueued(item) {
  item.tries = (item.tries || 0) + 1;
  wsSend({ type: 'send', ...item.payload, cid: item.cid });
}
function flushOutbox() { for (const item of outbox()) sendQueued(item); }
function outboxDone(cid) {
  const list = outbox(), i = list.findIndex((x) => x.cid === cid);
  if (i < 0) return null;
  const [item] = list.splice(i, 1); saveOutbox();
  return item;
}
function pendingEls(chatId) {
  return outbox().filter((x) => x.payload.chatId === chatId).map((x) => {
    const p = x.payload, att = p.attachment;
    let bubble;
    if (p.msgType === 'image' && att?.url) bubble = h('div', { class: 'bubble media' }, sized(h('img', { src: att.url, alt: att.name || '' }), att));
    else if (p.msgType === 'sticker' && att?.url) bubble = h('div', { class: 'bubble sticker custom' }, h('img', { src: att.url, alt: '貼圖', width: 160, height: 160 }));
    else if (p.msgType === 'sticker') bubble = h('div', { class: 'bubble sticker' }, p.text);
    else if (p.msgType === 'text') bubble = h('div', { class: 'bubble' }, linkify(p.text));
    else bubble = h('div', { class: 'bubble' }, ({ video: '[影片]', audio: '[語音訊息]', file: `[檔案] ${att?.name || ''}`, location: '[位置]' }[p.msgType] || ''));
    const cancel = h('button', { class: 'pending-cancel', title: '取消傳送', onclick: () => { outboxDone(x.cid); renderMessages(); } }, '取消');
    return h('div', { class: 'msg mine pending', 'data-cid': x.cid },
      h('div', { class: 'body' }, h('div', { class: 'line' }, bubble,
        h('div', { class: 'meta' }, h('span', { class: 'read sent' }, '傳送中…'), cancel))));
  });
}

function togglePicker() {
  const ex = $('.picker', R.composer);
  if (ex) return ex.remove();
  let tab = 'emoji';
  const grid = h('div', { class: 'picker-grid' });
  const tabs = h('div', { class: 'tabs' });
  const draw = () => {
    tabs.replaceChildren(
      h('button', { class: tab === 'emoji' ? 'on' : '', onclick: () => { tab = 'emoji'; draw(); } }, '表情符號'),
      h('button', { class: tab === 'sticker' ? 'on' : '', onclick: () => { tab = 'sticker'; draw(); } }, '貼圖'));
    grid.className = 'picker-grid' + (tab === 'sticker' ? ' stickers' : '');
    if (tab === 'sticker') return grid.replaceChildren(...stickerPickerItems(() => picker.remove(), () => { if (picker.isConnected && tab === 'sticker') draw(); }));
    STK.editing = false;
    grid.replaceChildren(...EMOJIS.map((em) => h('button', { onclick: () => {
      const i = R.input.selectionStart ?? R.input.value.length;
      R.input.value = R.input.value.slice(0, i) + em + R.input.value.slice(R.input.selectionEnd ?? i);
      R.input.selectionStart = R.input.selectionEnd = i + em.length;
      onInput(); R.input.focus();
    } }, em)));
  };
  const picker = h('div', { class: 'picker' }, tabs, grid);
  draw();
  R.composer.append(picker);
  setTimeout(() => {
    const off = (e) => { if (!picker.contains(e.target) && !e.target.closest('.composer-row .icon-btn')) { picker.remove(); document.removeEventListener('pointerdown', off); } };
    document.addEventListener('pointerdown', off);
  }, 0);
}

// ── 檔案
function imageDims(file) {
  return new Promise((res) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { res({ w: img.naturalWidth, h: img.naturalHeight }); URL.revokeObjectURL(url); };
    img.onerror = () => { res({}); URL.revokeObjectURL(url); };
    img.src = url;
  });
}
function videoDims(file) {
  return new Promise((res) => {
    const url = URL.createObjectURL(file);
    const v = document.createElement('video');
    const done = (d) => { clearTimeout(timer); res(d); URL.revokeObjectURL(url); v.removeAttribute('src'); };
    const timer = setTimeout(() => done({}), 5000);
    v.preload = 'metadata'; v.muted = true;
    v.onloadedmetadata = () => done(v.videoWidth && v.videoHeight ? { w: v.videoWidth, h: v.videoHeight } : {});
    v.onerror = () => done({});
    v.src = url;
  });
}
async function resizeImage(file, max) {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return file;
  const { w, h: hh } = await imageDims(file);
  if (!w || (w <= max && hh <= max)) return file;
  const scale = max / Math.max(w, hh);
  const c = document.createElement('canvas');
  c.width = Math.round(w * scale); c.height = Math.round(hh * scale);
  const bmp = await createImageBitmap(file);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.88));
  return new File([blob], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' });
}
async function sendFiles(files) {
  const chatId = S.active;
  const maxMB = S.config.maxUploadMB || 50;
  for (let file of files) {
    if (file.size > maxMB * 1048576) { toast(`「${file.name}」超過 ${maxMB}MB 上限`); continue; }
    const t = toast(`上傳中 ${file.name}…`, 600000);
    try {
      let type = 'file', extra = {};
      if (/^image\/(jpeg|png|webp|gif|avif)$/.test(file.type)) {
        type = 'image';
        if (file.type !== 'image/gif') file = await resizeImage(file, 2560);
        extra = await imageDims(file);
      } else if (file.type.startsWith('video/')) { type = 'video'; extra = await videoDims(file); }
      else if (file.type.startsWith('audio/')) type = 'audio';
      const att = await uploadXHR(file, (p) => { t.textContent = window.t(`上傳中 ${file.name}… ${Math.round(p * 100)}%`); });
      queueSend({ chatId, msgType: type, attachment: { ...att, ...extra, mime: file.type } });
    } catch (e) { toast(e.message); }
    finally { t.remove(); }
  }
}

// ── 語音訊息
let rec = null;
async function startRecording() {
  if (!navigator.mediaDevices?.getUserMedia) return toast('瀏覽器不支援錄音（需 HTTPS）');
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); }
  catch { return toast('無法使用麥克風'); }
  const chunks = [];
  const mr = new MediaRecorder(stream);
  const started = Date.now();
  const time = h('span', { class: 't' }, '0:00');
  const timer = setInterval(() => { const s = Math.floor((Date.now() - started) / 1000); time.textContent = `${Math.floor(s / 60)}:${pad(s % 60)}`; }, 250);
  const finish = (send) => {
    clearInterval(timer);
    rec.cancelled = !send;
    mr.stop(); stream.getTracks().forEach((t) => t.stop());
  };
  mr.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  mr.onstop = () => {
    bar.remove(); R.row.classList.remove('hidden');
    if (rec?.cancelled) { rec = null; return; }
    rec = null;
    const type = mr.mimeType || 'audio/webm';
    const ext = type.includes('mp4') ? 'm4a' : type.includes('ogg') ? 'ogg' : 'webm';
    sendFiles([new File(chunks, `語音訊息.${ext}`, { type })]);
  };
  const bar = h('div', { class: 'rec-bar' },
    iconBtn('trash', () => finish(false), '取消'),
    h('span', { class: 'rec-dot' }), time, h('span', { style: { color: 'var(--muted)', fontSize: '.85em' } }, '錄音中…'),
    h('button', { class: 'send-btn', onclick: () => finish(true), title: '傳送' }, icon('send')));
  rec = { mr };
  R.row.classList.add('hidden');
  R.composer.append(bar);
  mr.start();
}

// ── 聊天內搜尋
function toggleSearch() {
  const bar = R.searchBar;
  if (!bar.classList.contains('hidden')) { bar.classList.add('hidden'); bar.replaceChildren(); return; }
  bar.classList.remove('hidden');
  const results = h('div', { class: 'search-results hidden' });
  let timer;
  const input = h('input', { class: 'input', placeholder: '在此聊天室中搜尋…', oninput: () => {
    clearTimeout(timer);
    const v = input.value.trim();
    if (!v) return results.classList.add('hidden');
    timer = setTimeout(async () => {
      const { results: rs } = await api('GET', `/api/search?chatId=${S.active}&q=${encodeURIComponent(v)}`);
      results.classList.remove('hidden');
      results.replaceChildren(...(rs.length ? rs.map((m) => h('div', { class: 'search-hit', onclick: () => { results.classList.add('hidden'); jumpTo(m.id); } },
        h('div', { class: 'meta' }, `${userOf(m.senderId).displayName} · ${listTime(m.createdAt)} ${hm(m.createdAt)}`),
        h('div', {}, highlight(m.text, v)))) : [h('div', { class: 'empty', style: { padding: '14px' } }, '沒有符合的訊息')]));
    }, 250);
  }, onkeydown: (e) => { if (e.key === 'Escape') toggleSearch(); } });
  bar.replaceChildren(input, results);
  input.focus();
}

// ── 資訊面板
function toggleInfo() { S.showInfo = !S.showInfo; renderInfo(); }
async function renderInfo() {
  const chat = S.chats.get(S.active);
  if (!S.showInfo || !chat) { R.info.classList.add('hidden'); return; }
  R.info.classList.remove('hidden');
  if (patchEventInfo(chat)) return;
  const old = R.info.querySelector('.info-body'), keepTop = old && R.info.dataset.chat === String(chat.id) ? old.scrollTop : 0;
  const typing = !!document.activeElement?.matches?.('.ev-task-add input') && R.info.dataset.chat === String(chat.id);
  R.info.dataset.chat = chat.id;
  const meta = chatMeta(chat);
  const media = h('div', { class: 'media-grid' });
  const files = h('div');
  const body = h('div', { class: 'info-body' },
    h('div', { class: 'info-hero' },
      chat.type === 'group'
        ? h('div', { style: { cursor: 'pointer', display: 'inline-block' }, title: '更換群組圖片', onclick: () => pickGroupAvatar(chat) }, meta.av(88))
        : meta.av(88),
      h('div', { class: 'n' }, meta.name),
      h('div', { class: 's' }, chat.type === 'direct' ? (meta.user.statusMsg || meta.sub) : meta.sub)),
    h('div', { class: 'info-actions' },
      infoAction(chat.pinned ? '已釘選' : '釘選', 'pin', chat.pinned, () => patchChat(chat.id, { pinned: !chat.pinned })),
      chat.type !== 'note' ? infoAction(chat.muted ? '已靜音' : '通知', chat.muted ? 'bellOff' : 'bell', chat.muted, () => patchChat(chat.id, { muted: !chat.muted })) : null,
      chat.type === 'direct' ? infoAction('人脈卡', 'idcard', false, () => contactCard(otherMember(chat).id)) : null,
      infoAction(chat.locked ? '已上鎖' : '上鎖', 'lock', chat.locked, () => Lock.toggleChat(chat)),
      infoAction('搜尋', 'search', false, toggleSearch),
      typeof ChatBg !== 'undefined' ? infoAction('背景', 'image', false, () => ChatBg.open(chat)) : null,
      chat.type === 'group' ? infoAction('邀請', 'userPlus', false, () => addMembersModal(chat)) : null,
      chat.type === 'group' && !chat.event ? infoAction('改名', 'edit', false, () => renameGroup(chat)) : null,
      chat.type === 'group' && !chat.event ? infoAction('活動／專案', 'calendar', false, (e) => groupEventMenu(chat, e)) : null),
    chat.event ? eventInfo(chat) : null,
    chat.type === 'group' ? [
      h('div', { class: 'section-title' }, `成員 ${chat.members.length}`),
      chat.members.map((m) => { const u = userOf(m.id); return h('div', { class: 'chat-item', onclick: () => u.id !== S.me.id && profileModal(u) },
        avatar(u.avatar, u.displayName, u.id, 38, u.online), h('div', { class: 'mid' }, h('div', { class: 'name' }, u.displayName + (u.id === S.me.id ? t('（你）') : '')), h('div', { class: 'sub' }, presenceText(u))), eventAnswer(chat, u.id)); }),
    ] : null,
    h('div', { class: 'section-title' }, '相簿'), chatAlbumsSection(chat),
    chat.type !== 'note' ? h('div', { class: 'section-title' }, '標籤') : null, chat.type !== 'note' ? chatTagsSection(chat) : null,
    h('div', { class: 'section-title' }, '照片・影片'), media,
    h('div', { class: 'section-title' }, '檔案・語音'), files,
    h('button', { class: 'btn st-pack', onclick: () => packModal({ chatId: chat.id }, '打包聊天室的檔案') }, icon('download'), h('span', {}, '打包下載照片、影片、檔案')),
    chat.type === 'group' ? h('div', { style: { marginTop: '20px' } }, h('button', { class: 'btn danger', style: { width: '100%' }, onclick: async () => {
      if (!(await confirmBox(chat.event?.bill.mine ? `你的分帳還沒結清。確定要退出「${chat.name}」嗎？` : `確定要退出「${chat.name}」嗎？`))) return;
      try { await api('DELETE', `/api/chats/${chat.id}/members/me`); } catch (e) { toast(e.message); }
    } }, chat.event ? (evProject(chat.event) ? '退出專案' : '退出活動') : '退出群組')) : null);
  R.info.replaceChildren(h('div', { class: 'side-head' }, h('h2', { style: { fontSize: '1.1em' } }, '聊天室資訊'), iconBtn('x', toggleInfo, '關閉')), body);
  body.scrollTop = keepTop;
  if (typing) body.querySelector('.ev-task-add input')?.focus({ preventScroll: true });
  try {
    const { messages } = await api('GET', `/api/chats/${chat.id}/media`);
    const vis = messages.filter((m) => m.type === 'image' || m.type === 'video');
    const oth = messages.filter((m) => m.type === 'file' || m.type === 'audio');
    media.replaceChildren(...(vis.length ? vis.map((m) => m.type === 'image'
      ? h('div', { onclick: () => lightbox(m.attachment, m) }, h('img', { src: m.attachment.url, loading: 'lazy', alt: '' }))
      : h('div', { onclick: () => jumpTo(m.id) }, h('video', { src: m.attachment.url, preload: 'metadata', muted: true }))) : []));
    if (!vis.length) media.replaceWith(h('div', { class: 'empty', style: { padding: '10px' } }, '尚無照片或影片'));
    files.replaceChildren(...(oth.length ? oth.map((m) => h('a', { class: 'file-row', href: m.attachment.url, download: m.attachment.name },
      icon(m.type === 'audio' ? 'mic' : 'file'), h('div', { class: 'fn' }, m.attachment.name), h('span', { class: 'fs' }, fmtSize(m.attachment.size))))
      : [h('div', { class: 'empty', style: { padding: '10px' } }, '尚無檔案')]));
  } catch { /* ignore */ }
}
function infoAction(label, ic, on, fn) {
  return h('button', { class: on ? 'on' : '', onclick: fn }, h('span', { class: 'icon-wrap' }, icon(ic)), label);
}
function renameGroup(chat) {
  const input = h('input', { class: 'input', value: chat.name, maxlength: 40 });
  modal('變更群組名稱', input, [{ label: '取消' }, { label: '儲存', primary: true, onClick: () => patchChat(chat.id, { name: input.value }) }]);
  input.select();
}
function pickGroupAvatar(chat) {
  const inp = h('input', { type: 'file', accept: 'image/*' });
  inp.onchange = async () => {
    try { const f = await resizeImage(inp.files[0], 512); const att = await uploadXHR(f); await patchChat(chat.id, { avatar: att.url }); }
    catch (e) { toast(e.message); }
  };
  inp.click();
}
function refreshChat(id) {
  renderChatList(); updateBadges();
  if (S.active === id) { renderChatHeader(); if (S.showInfo) renderInfo(); }
}

// ── 對話框
function modal(title, body, actions = [], onClose, cls = '') {
  let closed = false;
  const close = () => { if (closed) return; closed = true; ov.remove(); onClose?.(); };
  const foot = actions.length ? h('div', { class: 'modal-foot' }, actions.map((ac) => h('button', {
    class: 'btn' + (ac.primary ? ' primary' : '') + (ac.danger ? ' danger' : ''),
    onclick: async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      try { if ((await ac.onClick?.()) !== false) close(); }
      catch (ex) { toast(ex.message); }
      finally { btn.disabled = false; } // onClick 回傳 false 代表視窗留著，按鈕要能再按
    },
  }, ac.label))) : null;
  const ov = h('div', { class: 'overlay', onpointerdown: (e) => { if (e.target === ov) close(); } },
    h('div', { class: 'modal ' + cls }, h('div', { class: 'modal-head' }, h('h3', {}, title), iconBtn('x', close, '關閉')), h('div', { class: 'modal-body' }, body), foot));
  document.body.append(ov);
  return close;
}
function confirmBox(text) {
  return new Promise((resolve) => {
    let result = false;
    modal('確認', h('p', {}, text), [
      { label: '取消' },
      { label: '確定', danger: true, onClick: () => { result = true; } },
    ], () => resolve(result));
  });
}
// 看大圖：兩指縮放、放大後拖曳移動、點兩下放大／還原、電腦用滾輪縮放；點旁邊空白處或 ✕ 關閉
// msg：從聊天訊息打開時傳入，可以「存到相簿」
function lightbox(att, msg) {
  const img = h('img', { src: att.url, alt: att.name, draggable: 'false' });
  const lb = h('div', { class: 'lightbox', onclick: (e) => { if (e.target === lb && !moved) lb.remove(); } },
    img,
    h('div', { class: 'lb-bar' },
      lbBtn('download', '下載', () => downloadFile(att)),
      msg?.id && msg.chatId ? lbBtn('album', '存到相簿', () => { lb.remove(); saveMessageToAlbum(msg); }) : null,
      lbBtn('share', '分享', () => shareFile(att)),
      lbBtn('x', '關閉', () => lb.remove())));
  let s = 1, tx = 0, ty = 0, moved = false, lastTap = 0, start = null;
  const pts = new Map();
  const box = () => { const t = img.style.transform; img.style.transform = ''; const r = img.getBoundingClientRect(); img.style.transform = t; return r; };
  const apply = (anim) => {
    img.style.transition = anim ? 'transform .2s ease' : '';
    img.style.transform = `translate(${tx}px, ${ty}px) scale(${s})`;
  };
  // 縮放時讓手指（或滑鼠）底下那一點留在原位
  const zoomAt = (ns, px, py, b = box()) => {
    ns = Math.min(6, Math.max(1, ns));
    const ux = (px - b.left - tx) / s, uy = (py - b.top - ty) / s;
    s = ns; tx = px - b.left - s * ux; ty = py - b.top - s * uy;
  };
  // 放大後不能把圖片拖到露出一大片空白；比畫面小的方向置中
  const clamp = (b = box()) => {
    if (s <= 1.01) { s = 1; tx = 0; ty = 0; return; }
    const w = b.width * s, hh = b.height * s;
    tx = w <= innerWidth ? (b.width - w) / 2 : Math.min(-b.left, Math.max(innerWidth - b.left - w, tx));
    ty = hh <= innerHeight ? (b.height - hh) / 2 : Math.min(-b.top, Math.max(innerHeight - b.top - hh, ty));
  };
  const mid = () => { const [a, c] = [...pts.values()]; return { x: (a.x + c.x) / 2, y: (a.y + c.y) / 2, d: Math.hypot(a.x - c.x, a.y - c.y) }; };
  const begin = () => { start = { s, tx, ty, b: box(), ...(pts.size >= 2 ? mid() : [...pts.values()][0]) }; };
  lb.addEventListener('pointerdown', (e) => {
    if (e.target.closest('.lb-bar')) return;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pts.size === 1) moved = false;
    lb.setPointerCapture?.(e.pointerId);
    begin();
  });
  lb.addEventListener('pointermove', (e) => {
    if (!pts.has(e.pointerId) || !start) return;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pts.size >= 2) {
      const m = mid();
      s = start.s; tx = start.tx + (m.x - start.x); ty = start.ty + (m.y - start.y);
      zoomAt(start.s * (m.d / (start.d || 1)), m.x, m.y, start.b);
      moved = true;
    } else {
      const p = pts.get(e.pointerId);
      if (Math.hypot(p.x - start.x, p.y - start.y) > 8) moved = true;
      if (s > 1) { tx = start.tx + (p.x - start.x); ty = start.ty + (p.y - start.y); }
    }
    apply(false);
  });
  const end = (e) => {
    if (!pts.delete(e.pointerId)) return;
    if (pts.size) { begin(); return; }
    start = null;
    // 點兩下：放大到點的位置，已放大就還原
    if (!moved && e.target === img) {
      const now = Date.now();
      if (now - lastTap < 300) { if (s > 1) s = 1; else zoomAt(2.5, e.clientX, e.clientY); lastTap = 0; }
      else lastTap = now;
    }
    clamp(); apply(true);
  };
  lb.addEventListener('pointerup', end);
  lb.addEventListener('pointercancel', end);
  lb.addEventListener('wheel', (e) => { e.preventDefault(); zoomAt(s * Math.exp(-e.deltaY / 300), e.clientX, e.clientY); clamp(); apply(false); }, { passive: false });
  document.body.append(lb);
}

function lbBtn(ic, label, fn) {
  return h('button', { class: 'lb-btn', onclick: (e) => { e.stopPropagation(); fn(); } }, icon(ic), h('span', {}, label));
}
// 下載：原生 App 存到手機；瀏覽器用 <a download>
function downloadFile(att, quiet) {
  if (NATIVE) return nativeDownload(att.url, att.name);
  const a = h('a', { href: att.url, download: att.name || '' });
  document.body.append(a); a.click(); a.remove();
  if (!quiet) toast('開始下載');
}
// Android App 的 WebView 不支援播放器「⋮」裡的下載（按了沒反應），拿掉它，改用右上角的按鈕
const VIDEO_ATTRS = ANDROID ? { controlslist: 'nodownload' } : {};
// 聊天裡的影片：右上角的按鈕，開「下載、分享到其他 App」（觸控螢幕才顯示，電腦用訊息旁的「更多」）
function videoMore(att) {
  return h('button', { class: 'vid-more', title: '下載或分享', onclick: (e) => {
    e.stopPropagation();
    const r = e.currentTarget.getBoundingClientRect();
    showMenu(r.left, r.bottom + 4, [menuItem('下載', 'download', () => downloadFile(att)), menuItem('分享到其他 App', 'share', () => shareFile(att))]);
  } }, icon('share'));
}
// 分享到其他 App：原生 App 開系統分享選單；瀏覽器用系統的分享功能；不能分享檔案的瀏覽器改成下載
async function shareFile(att) {
  if (NATIVE && await nativeShareFile(att.url, att.name)) return;
  const name = att.name || att.url.split('/').pop();
  const can = (files) => { try { return !!navigator.canShare?.({ files }); } catch { return false; } };
  if (!can([new File(['x'], name, { type: att.mime || 'image/png' })])) {
    downloadFile(att, true);
    return toast('這個瀏覽器不能直接分享檔案，已改成下載，再從下載的檔案分享', 5000);
  }
  let tip = null;
  const slow = setTimeout(() => { tip = toast('準備檔案中…', 600000); }, 400);
  let file;
  try {
    const res = await fetch(att.url);
    if (!res.ok) throw new Error();
    const blob = await res.blob();
    file = new File([blob], name, { type: blob.type });
  } catch { return toast('無法分享'); }
  finally { clearTimeout(slow); tip?.remove(); }
  const go = () => navigator.share({ files: [file] });
  try { await go(); } catch (e) {
    if (e?.name === 'AbortError') return;
    if (e?.name !== 'NotAllowedError') return toast('無法分享');
    // 大檔案準備太久，瀏覽器會要求使用者再按一次才肯開分享選單
    modal('檔案準備好了', h('p', {}, '按「分享」選擇要傳到哪個 App。'), [{ label: '取消' },
      { label: '分享', primary: true, onClick: () => go().catch((er) => { if (er?.name !== 'AbortError') toast('無法分享'); }) }]);
    $$('.overlay').pop().style.zIndex = 160; // 要蓋在看大圖的畫面（150）上面
  }
}

// ── 通知
function ping() {
  if (!S.settings.sound) return;
  playSound(S.settings.soundType);
}
function notify(chat, m) {
  if (m.senderId === S.me.id || m.type === 'system' || chat.muted) return;
  const focused = document.visibilityState === 'visible' && document.hasFocus() && !Lock.up();
  if (focused && S.active === chat.id) return;
  ping();
  // 開了推播就交給 Service Worker 跳通知，避免重複
  if (pushActive() || !('Notification' in window) || Notification.permission !== 'granted' || focused) return;
  const n = chat.locked
    ? new Notification(S.config.name || 'Lian', { body: t('你有一則新訊息'), tag: 'chat-' + chat.id, icon: '/icon-192.png' })
    : new Notification(t(chatMeta(chat).name), { body: t(preview(m, chat)), tag: 'chat-' + chat.id, icon: userOf(m.senderId).avatar || '/icon-192.png' });
  n.onclick = () => { window.focus(); openChat(chat.id); n.close(); };
}

// ── WebSocket
function connectWS() {
  if (!S.token) return;
  const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws?token=${encodeURIComponent(S.token)}`);
  S.ws = ws;
  ws.onopen = async () => {
    S.wsRetry = 0; setConn(true);
    flushOutbox();
    callOnReconnect();
    if (S.hadConnected) {
      await loadChats().catch(() => {});
      S.msgs.clear();
      renderChatList();
      refreshPeople();
      if (S.active) { if (S.chats.has(S.active)) await loadMessages(S.active); else closeChat(); }
    }
    S.hadConnected = true;
    wsSend({ type: 'ping' });
    checkUpdate(false);
  };
  ws.onmessage = (e) => { S.lastRx = Date.now(); try { onEvent(JSON.parse(e.data)); } catch (err) { console.error(err); } };
  ws.onclose = (e) => {
    setConn(false);
    if (e.code === 4001) return logout(true);
    if (e.code === 4003) return logout(true, '此帳號已被停權，如有疑問請聯絡管理員');
    if (S.token) { clearTimeout(S.wsTimer); S.wsTimer = setTimeout(connectWS, Math.min(1000 * 2 ** S.wsRetry++, 15000)); }
  };
}
// 使用者要傳訊息卻斷線：不用等重試倒數，馬上重連
function wsKick() {
  if (!S.token) return;
  const ws = S.ws;
  if (ws && ws.readyState === WebSocket.CONNECTING) return;
  if (ws && ws.readyState === WebSocket.OPEN) return wsCheck();
  clearTimeout(S.wsTimer); S.wsRetry = 0;
  if (ws) { ws.onclose = null; ws.onmessage = null; ws.onopen = null; try { ws.close(); } catch { /* 已經斷了 */ } }
  connectWS();
}
function wsSend(obj) {
  if (S.ws?.readyState !== WebSocket.OPEN) return;
  S.ws.send(JSON.stringify(obj));
  if (obj.type === 'send') expectEcho();
}

// ── 連線健康檢查：手機從背景回來或換網路時，舊連線可能已經斷了卻還顯示「已連線」，
// 新訊息就收不到，要回聊天列表再進來才看得到。回到前景時確認連線，聊天室也補抓漏掉的訊息。
function restartWS() {
  const old = S.ws;
  if (old) { old.onclose = null; old.onmessage = null; old.onopen = null; try { old.close(); } catch { /* 已經斷了 */ } }
  S.ws = null;
  setConn(false);
  clearTimeout(S.wsTimer);
  connectWS();
}
function wsCheck() {
  if (!S.token) return;
  const ws = S.ws;
  if (!ws || ws.readyState >= WebSocket.CLOSING) return restartWS();
  if (ws.readyState !== WebSocket.OPEN) return;
  // 伺服器還不支援 ping（舊版）就沒辦法確認，直接重連最保險
  if (!S.pongSeen) return restartWS();
  const sent = Date.now();
  wsSend({ type: 'ping' });
  clearTimeout(S.pongTimer);
  S.pongTimer = setTimeout(() => { if (S.ws === ws && (S.lastPong || 0) < sent) restartWS(); }, 5000);
}
// 聊天室補抓最新訊息：只加上還沒有的、更新有改過的，不動已經往上載入的舊訊息
async function syncActive() {
  const id = S.active;
  if (!id || S.loading.has(id)) return;
  const cur = S.msgs.get(id);
  if (!cur) return loadMessages(id);
  let res;
  try { res = await api('GET', `/api/chats/${id}/messages?limit=50`); } catch { return; }
  if (S.active !== id || S.msgs.get(id) !== cur) return;
  const { messages, hasMore } = res;
  const last = cur.reduce((a, m) => Math.max(a, m.id), 0);
  if (messages.length && messages[0].id > last && hasMore) {
    // 漏掉太多，直接換成最新的一頁
    S.msgs.set(id, messages); S.hasMore.set(id, hasMore);
    renderMessages({ keep: 'bottom' }); markRead(id); return;
  }
  const byId = new Map(messages.map((m) => [m.id, m]));
  let changed = false;
  for (let i = 0; i < cur.length; i++) {
    const n = byId.get(cur[i].id);
    if (n && JSON.stringify(n) !== JSON.stringify(cur[i])) { cur[i] = n; changed = true; }
  }
  const add = messages.filter((m) => m.id > last);
  if (add.length) { cur.push(...add); changed = true; }
  if (!changed) return;
  const el = R.msgList;
  const atBottom = el ? el.scrollHeight - el.scrollTop - el.clientHeight < 80 : true;
  renderMessages({ keep: 'auto' });
  if (!atBottom && add.some((m) => m.senderId !== S.me.id)) R.newBtn?.classList.remove('hidden');
  markRead(id);
}
// 送出後幾秒內一定會收到伺服器傳回來的訊息；沒收到代表這條連線只能送、收不到，重連並補抓
function expectEcho() {
  const sent = Date.now();
  setTimeout(() => {
    if ((S.lastRx || 0) >= sent) return;
    restartWS();
    syncActive();
  }, 4000);
}
// 好友、邀請、圈子重新抓一次：斷線或在背景時對方同意了好友邀請，那個通知會漏掉，
// 要重開 App 才看得到新好友
function refreshPeople() {
  Promise.all([loadFriends(), loadContacts(), loadCircles()]).then(refreshPeopleViews).catch(() => {});
}
let hiddenAt = 0;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { hiddenAt = Date.now(); Lock.onHide(); return; }
  if (!S.token || !S.me) return;
  Lock.onReturn();
  // 離開超過 10 秒：確認連線；聊天室補抓訊息（連線正常也抓，避免漏）
  if (Date.now() - hiddenAt > 10000) { wsCheck(); refreshPeople(); }
  syncActive();
});
addEventListener('online', () => { if (S.token && S.me) { wsCheck(); syncActive(); } });
// 開著畫面時每 25 秒確認一次連線（例如 Wi-Fi 換到行動網路）
setInterval(() => { if (!document.hidden && S.pongSeen && S.ws?.readyState === WebSocket.OPEN) wsCheck(); }, 25000);

async function ensureChat(id) {
  if (S.chats.has(id)) return S.chats.get(id);
  try { const { chat } = await api('GET', `/api/chats/${id}`); upsertChat(chat); return chat; } catch { return null; }
}

let listRaf;
const scheduleList = () => { cancelAnimationFrame(listRaf); listRaf = requestAnimationFrame(() => { renderChatList(); updateBadges(); }); };

async function onEvent(ev) {
  if (ev.type?.startsWith('call_')) return onCallEvent(ev);
  switch (ev.type) {
    case 'message': {
      const m = ev.message;
      // 自己排隊的訊息送到了：拿掉「傳送中」，下面重畫時換成正式訊息
      if (ev.cid && m.senderId === S.me.id) outboxDone(ev.cid);
      const fresh = !S.chats.has(m.chatId);
      const chat = await ensureChat(m.chatId);
      if (!chat) return;
      const list = S.msgs.get(m.chatId);
      if (list && !list.some((x) => x.id === m.id)) list.push(m);
      if (!fresh) {
        chat.lastMessage = m;
        if (m.senderId && m.senderId !== S.me.id) chat.unread++;
        if (mentionsMe(m) && !chat.mentionId) chat.mentionId = m.id;
      }
      if (S.active === m.chatId) {
        const el = R.msgList;
        const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
        renderMessages({ keep: m.senderId === S.me.id ? 'bottom' : 'auto' });
        if (!atBottom && m.senderId !== S.me.id) R.newBtn.classList.remove('hidden');
        markRead(m.chatId);
      }
      const typers = S.typing.get(m.chatId);
      if (typers?.has(m.senderId)) { clearTimeout(typers.get(m.senderId)); typers.delete(m.senderId); if (S.active === m.chatId) renderChatHeader(); }
      notify(chat, m);
      scheduleList();
      break;
    }
    case 'message_update': {
      const m = ev.message;
      const list = S.msgs.get(m.chatId);
      if (list) { const i = list.findIndex((x) => x.id === m.id); if (i >= 0) list[i] = m; }
      for (const l of S.msgs.values()) for (const x of l) if (x.replyTo?.id === m.id) Object.assign(x.replyTo, { deleted: m.deleted, text: m.text });
      const chat = S.chats.get(m.chatId);
      if (chat?.lastMessage?.id === m.id) chat.lastMessage = m;
      if (S.active === m.chatId) renderMessages();
      scheduleList();
      break;
    }
    case 'read': {
      const chat = S.chats.get(ev.chatId);
      if (!chat) return;
      const mem = chat.members.find((x) => x.id === ev.userId);
      if (mem) mem.lastReadId = Math.max(mem.lastReadId, ev.lastReadId);
      if (ev.userId === S.me.id && chat.lastMessage && ev.lastReadId >= chat.lastMessage.id) { chat.unread = 0; scheduleList(); }
      if (S.active === ev.chatId) renderMessages();
      break;
    }
    case 'typing': {
      if (!S.typing.has(ev.chatId)) S.typing.set(ev.chatId, new Map());
      const map = S.typing.get(ev.chatId);
      clearTimeout(map.get(ev.userId));
      map.set(ev.userId, setTimeout(() => { map.delete(ev.userId); if (S.active === ev.chatId) renderChatHeader(); scheduleList(); }, 4000));
      if (S.active === ev.chatId) renderChatHeader();
      scheduleList();
      break;
    }
    case 'presence': {
      cacheUser({ id: ev.userId, online: ev.online, lastSeen: ev.lastSeen });
      if (S.view === 'chats') scheduleList();
      if (S.view === 'people') drawPeopleList();
      if (S.active) renderChatHeader();
      break;
    }
    case 'user': {
      cacheUser(ev.user);
      if (ev.user.id === S.me.id) { S.me = { ...S.me, ...ev.user }; renderRail(); }
      scheduleList();
      if (S.active) { renderChatHeader(); renderMessages(); }
      break;
    }
    case 'chat': {
      if (!ev.chat) return;
      upsertChat(ev.chat);
      refreshChat(ev.chat.id);
      if (S.billOpen?.id === ev.chat.id) S.billOpen.check(ev.chat);
      break;
    }
    case 'event_series': loadSeries(); break;
    case 'chat_removed': {
      S.chats.delete(ev.chatId); S.msgs.delete(ev.chatId);
      if (S.active === ev.chatId) closeChat(); else scheduleList();
      break;
    }
    case 'pong': S.lastPong = Date.now(); S.pongSeen = true; break;
    case 'error': toast(ev.message); break;
    case 'tags': onTagsChanged(ev.chatId); break;
    case 'sendFail': {
      const item = outboxDone(ev.cid);
      if (item && S.active === item.payload.chatId) renderMessages();
      toast(ev.message || '訊息無法傳送');
      break;
    }
    case 'storage': onStorageEvent(ev); break;
    case 'albums': refreshAlbumViews(ev.chatId, ev.albumId); break;
    case 'friends': {
      loadFriends().then(refreshPeopleViews).catch(() => {});
      if (ev.request) { cacheUser(ev.request); toast(t(`${ev.request.displayName} 想加你為好友`)); ping(); }
      if (ev.accepted) { cacheUser(ev.accepted); toast(t(`${ev.accepted.displayName} 同意了你的好友邀請`)); ping(); }
      if (ev.qrAdded) { cacheUser(ev.qrAdded); toast(t(`${ev.qrAdded.displayName} 掃描你的 QR code，成為好友了`)); ping(); }
      break;
    }
    case 'me': {
      S.me = { ...S.me, ...ev.user }; cacheUser(ev.user);
      if (S.view === 'settings') renderSide();
      break;
    }
    case 'admin_reports': {
      const more = ev.open > S.adminOpen;
      S.adminOpen = ev.open;
      if (more) toast('收到新的檢舉，請到管理後台處理');
      if (S.view === 'settings') renderSide();
      ADM.redrawTabs?.();
      break;
    }
    case 'user_deleted': {
      S.users.delete(ev.userId);
      await Promise.all([loadFriends(), loadCircles(), loadContacts(), loadChats()]).catch(() => {});
      for (const id of S.msgs.keys()) if (id !== S.active) S.msgs.delete(id);
      if (S.active) { if (S.chats.has(S.active)) { renderMain(); loadMessages(S.active); } else closeChat(); }
      renderSide();
      break;
    }
    case 'chat_reload': {
      S.msgs.delete(ev.chatId);
      if (S.active === ev.chatId) loadMessages(ev.chatId);
      break;
    }
  }
}

// 每分鐘刷新「幾分鐘前上線」等相對時間
setInterval(() => { if (S.me && S.active) renderChatHeader(); }, 60000);

boot();
