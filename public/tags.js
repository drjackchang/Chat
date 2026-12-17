'use strict';
/* ───────────── @ 提及與 # 標籤 ─────────────
 * @：群組裡打 @ 會跳出成員清單（含「所有人」），被提及的人就算關了通知也會收到推播，
 *    聊天清單顯示「有人提到你」，打開聊天室可以一鍵跳到那則訊息。@所有人 只通知這個群組。
 * #：訊息裡打 #標籤，或長按任何訊息「加標籤」，把重點訊息標起來；點標籤列出有這個標籤的訊息。
 *    「標籤」頁（標籤抽屜）列出所有聊天室用過的標籤，每個標籤下面標示用在哪些聊天室。
 * 伺服器 API 見 server.js 的「# 標籤」段落。
 */

const HASH_RE_SRC = '(^|[^\\p{L}\\p{N}_&#/])#([\\p{L}\\p{N}_]{1,30})';
const ALL_NAMES = ['所有人', 'All', 'Everyone'];
const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function cleanTagText(raw) {
  const v = String(raw || '').trim().replace(/^[#＃]+/, '').toLowerCase();
  return /^[\p{L}\p{N}_]{1,30}$/u.test(v) ? v : null;
}
const mentionsMe = (m) => !!m && m.senderId !== S.me.id && (m.mentionAll || (m.mentions || []).includes(S.me.id));

// ── 標籤清單（快取；伺服器通知有變動就重抓）
let tagCache = null, tagCacheAt = 0;
async function loadTags(force) {
  if (!force && tagCache && Date.now() - tagCacheAt < 60e3) return tagCache;
  try { ({ tags: tagCache } = await api('GET', '/api/tags')); tagCacheAt = Date.now(); } catch { tagCache = tagCache || []; }
  return tagCache;
}
function onTagsChanged(chatId) {
  tagCacheAt = 0;
  if (S.view === 'tags') renderTagsSide();
  if (S.showInfo && S.active === chatId) renderInfo();
}

// ── 訊息內容：網址、@提及、#標籤
function richText(m) {
  const text = m.text || '';
  const names = [];
  if (m.mentionAll) for (const n of ALL_NAMES) names.push([n, 0]);
  for (const uid of m.mentions || []) {
    const pub = uid === S.me.id ? S.me.displayName : S.users.get(uid)?.displayName;
    const nick = S.contacts?.get(uid)?.nickname;
    if (pub) names.push([pub, uid]);
    if (nick && nick !== pub) names.push([nick, uid]);
  }
  names.sort((a, b) => b[0].length - a[0].length);
  const url = 'https?:\\/\\/[^\\s<>"]+[^\\s<>".,;:!?)\\]\'」』）]';
  const src = `(${url})|${HASH_RE_SRC}` + (names.length ? `|@(${names.map((n) => escRe(n[0])).join('|')})` : '');
  const re = new RegExp(src, 'gu');
  const frag = document.createDocumentFragment();
  let last = 0, x;
  while ((x = re.exec(text))) {
    frag.append(text.slice(last, x.index));
    if (x[1]) frag.append(h('a', { href: x[1], target: '_blank', rel: 'noopener noreferrer' }, x[1]));
    else if (x[3]) {
      const tag = x[3].toLowerCase();
      frag.append(x[2], h('span', { class: 'hashtag', onclick: (e) => { e.stopPropagation(); openTagResults(tag, m.chatId); } }, '#' + x[3]));
    } else if (x[4]) {
      const uid = names.find((n) => n[0] === x[4])?.[1];
      const me = uid === 0 || uid === S.me.id;
      frag.append(h('span', {
        class: 'mention' + (me ? ' me' : ''),
        onclick: (e) => { e.stopPropagation(); if (uid && uid !== S.me.id) profileModal(userOf(uid)); },
      }, '@' + x[4]));
    }
    last = x.index + x[0].length;
  }
  frag.append(text.slice(last));
  return frag;
}
// 訊息下面的標籤（訊息裡已經寫了的 #標籤不重複顯示）
function tagChips(m) {
  const extra = (m.tags || []).filter((t) => !t.inline);
  if (!extra.length || m.deleted) return null;
  return h('div', { class: 'msg-tags' }, extra.map((t) => h('button', { class: 'tag-chip', onclick: () => openTagResults(t.tag, m.chatId) }, '#' + t.tag)));
}

// ── 送出時：找出被提及的人（只限這個群組的成員）
function mentionsFor(text, chat) {
  if (chat?.type !== 'group') return {};
  const out = new Set();
  const hit = (name) => {
    if (!name) return false;
    const re = new RegExp('@' + escRe(name) + '(?=$|[\\s,，、。.!！?？:：)）])', 'u');
    return re.test(text) || (S.picked?.has(name) && text.includes('@' + name));
  };
  for (const mem of chat.members) {
    if (mem.id === S.me.id) continue;
    const pub = S.users.get(mem.id)?.displayName, nick = S.contacts?.get(mem.id)?.nickname;
    if (hit(pub) || hit(nick)) out.add(mem.id);
  }
  const mentionAll = ALL_NAMES.some((n) => hit(n));
  return out.size || mentionAll ? { mentions: [...out], ...(mentionAll ? { mentionAll: true } : {}) } : {};
}

// ── 輸入框：打 @ 跳出成員、打 # 跳出用過的標籤
function setupSuggest(box) {
  R.suggest = h('div', { class: 'suggest hidden', role: 'listbox' });
  box.prepend(R.suggest);
  S.picked = new Set();
  R.input.addEventListener('click', updateSuggest);
  R.input.addEventListener('keyup', (e) => { if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) updateSuggest(); });
  R.input.addEventListener('blur', () => setTimeout(hideSuggest, 150));
}
function hideSuggest() { R.suggest?.classList.add('hidden'); if (R.suggest) R.suggest.items = []; }
function suggestToken() {
  const el = R.input;
  if (!el || el.selectionStart !== el.selectionEnd) return null;
  const before = el.value.slice(0, el.selectionStart);
  const m = before.match(/(^|[\s(（，,、])([@#＠＃])([^\s@#＠＃]{0,30})$/u);
  if (!m) return null;
  return { kind: m[2] === '@' || m[2] === '＠' ? '@' : '#', query: m[3], start: before.length - m[3].length - 1 };
}
async function updateSuggest() {
  if (!R.suggest) return;
  const tok = suggestToken();
  const chat = S.chats.get(S.active);
  if (!tok || (tok.kind === '@' && chat?.type !== 'group')) return hideSuggest();
  const q = tok.query.toLowerCase();
  let items = [];
  if (tok.kind === '@') {
    const allName = LANG === 'en' ? 'All' : '所有人';
    if (!q || ALL_NAMES.some((n) => n.toLowerCase().includes(q))) items.push({ insert: allName, label: '所有人', sub: '通知這個群組的所有成員', all: true });
    for (const mem of chat.members) {
      if (mem.id === S.me.id) continue;
      const u = userOf(mem.id), pub = S.users.get(mem.id)?.displayName || u.displayName;
      if (q && !u.displayName.toLowerCase().includes(q) && !pub.toLowerCase().includes(q)) continue;
      items.push({ insert: pub, label: u.displayName, sub: u.realName && u.realName !== u.displayName ? u.realName : '', user: u });
    }
  } else {
    const tags = await loadTags();
    if (suggestToken()?.query !== tok.query) return; // 抓清單的時候又打了字
    const here = (g) => g.chats.some((c) => c.chatId === S.active);
    items = tags.filter((g) => !q || g.tag.includes(q))
      .sort((a, b) => here(b) - here(a) || b.last - a.last)
      .map((g) => ({ insert: g.tag, label: g.tag, sub: t(`${g.count} 則訊息`) }));
    const typed = cleanTagText(tok.query);
    if (typed && !items.some((i) => i.insert === typed)) items.push({ insert: typed, label: typed, sub: '新標籤' });
  }
  items = items.slice(0, 8);
  if (!items.length) return hideSuggest();
  R.suggest.items = items; R.suggest.sel = 0; R.suggest.tok = tok;
  drawSuggest();
}
function drawSuggest() {
  const { items, sel } = R.suggest;
  R.suggest.replaceChildren(...items.map((it, i) => h('button', {
    class: 'suggest-item' + (i === sel ? ' on' : ''), role: 'option',
    onmousedown: (e) => e.preventDefault(),
    onclick: () => pickSuggest(i),
  },
  it.user ? avatar(it.user.avatar, it.user.displayName, it.user.id, 28) : h('span', { class: 'suggest-ic' }, it.all ? '@' : '#'),
  h('span', { class: 'suggest-txt' }, h('b', {}, it.label), it.sub ? h('small', {}, it.sub) : null))));
  R.suggest.classList.remove('hidden');
}
function pickSuggest(i) {
  const it = R.suggest.items[i], tok = R.suggest.tok;
  if (!it || !tok) return;
  const el = R.input, end = el.selectionStart;
  const mark = tok.kind === '@' ? '@' : '#';
  const ins = mark + it.insert + ' ';
  el.value = el.value.slice(0, tok.start) + ins + el.value.slice(end);
  const pos = tok.start + ins.length;
  el.setSelectionRange(pos, pos);
  if (tok.kind === '@') S.picked.add(it.insert);
  hideSuggest(); el.focus(); onInput();
}
// 輸入框按鍵：選單開著時，上下選、Enter/Tab 選定、Esc 關掉
function suggestKey(e) {
  if (!R.suggest || R.suggest.classList.contains('hidden') || !R.suggest.items?.length || e.isComposing) return false;
  const n = R.suggest.items.length;
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); R.suggest.sel = (R.suggest.sel + (e.key === 'ArrowDown' ? 1 : n - 1)) % n; drawSuggest(); return true; }
  if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); pickSuggest(R.suggest.sel); return true; }
  if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); hideSuggest(); return true; }
  return false;
}

// ── 長按訊息 →「加標籤」
async function tagEditor(m) {
  const chat = S.chats.get(m.chatId);
  let cur = m;
  const list = h('div', { class: 'tag-cur' });
  const sugg = h('div', { class: 'tag-sugg' });
  const input = h('input', { class: 'input', placeholder: '輸入標籤，例如 重要、會議、待辦', maxlength: 31, onkeydown: (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); add(input.value); } } });
  const canRemove = (tg) => !tg.inline && [tg.by, cur.senderId, chat?.createdBy].includes(S.me.id) || S.me.role === 'admin';
  const draw = () => {
    const tags = cur.tags || [];
    list.replaceChildren(...(tags.length ? tags.map((tg) => h('span', { class: 'tag-chip big' }, '#' + tg.tag,
      canRemove(tg) && !tg.inline ? h('button', { class: 'tag-x', title: '拿掉標籤', onclick: () => remove(tg.tag) }, '×') : null)) : [h('span', { class: 'muted' }, '這則訊息還沒有標籤')]));
  };
  const drawSugg = async () => {
    const tags = await loadTags();
    const have = new Set((cur.tags || []).map((x) => x.tag));
    const here = (g) => g.chats.some((c) => c.chatId === m.chatId);
    const opts = tags.filter((g) => !have.has(g.tag)).sort((a, b) => here(b) - here(a) || b.last - a.last).slice(0, 12);
    sugg.replaceChildren(...(opts.length ? [h('div', { class: 'section-title' }, '常用標籤'), h('div', { class: 'tag-row' }, opts.map((g) => h('button', { class: 'tag-chip', onclick: () => add(g.tag) }, '#' + g.tag)))] : []));
  };
  const add = async (raw) => {
    const tag = cleanTagText(raw);
    if (!tag) return toast('標籤只能用文字、數字或底線，最多 30 字');
    try { ({ message: cur } = await api('POST', `/api/messages/${m.id}/tags`, { tag })); input.value = ''; draw(); drawSugg(); }
    catch (e) { toast(e.message); }
  };
  const remove = async (tag) => {
    try { ({ message: cur } = await api('DELETE', `/api/messages/${m.id}/tags/${encodeURIComponent(tag)}`)); draw(); drawSugg(); }
    catch (e) { toast(e.message); }
  };
  draw(); drawSugg();
  modal('加標籤', h('div', { class: 'tag-editor' },
    h('p', { class: 'muted' }, '標記重點訊息，聊天室成員都看得到；點標籤就能找到所有標了這個標籤的訊息。'),
    list,
    h('div', { class: 'tag-add' }, h('span', { class: 'tag-hash' }, '#'), input, h('button', { class: 'btn primary', onclick: () => add(input.value) }, '加入')),
    sugg), [{ label: '完成', primary: true }], null, 'tag-modal');
  setTimeout(() => input.focus(), 50);
}

// ── 點標籤：列出有這個標籤的訊息（在聊天室裡點 → 先看這個聊天室；也可以看全部）
async function openTagResults(tag, chatId) {
  let scope = chatId && S.chats.has(chatId) ? chatId : null;
  const body = h('div', { class: 'tag-results' });
  const scopeBar = h('div', { class: 'tag-scope' });
  const draw = async () => {
    scopeBar.replaceChildren(
      h('button', { class: 'scope-chip' + (scope ? ' on' : ''), disabled: !chatId, onclick: () => { scope = chatId; draw(); } }, chatId && S.chats.has(chatId) ? chatMeta(S.chats.get(chatId)).name : '這個聊天室'),
      h('button', { class: 'scope-chip' + (!scope ? ' on' : ''), onclick: () => { scope = null; draw(); } }, '所有聊天室'));
    if (!chatId) scopeBar.firstChild.remove();
    body.replaceChildren(h('div', { class: 'empty' }, '載入中…'));
    let messages = [];
    try { ({ messages } = await api('GET', `/api/tags/messages?tag=${encodeURIComponent(tag)}${scope ? '&chatId=' + scope : ''}`)); } catch (e) { return body.replaceChildren(h('div', { class: 'empty' }, e.message)); }
    if (!messages.length) return body.replaceChildren(h('div', { class: 'empty' }, '沒有標了這個標籤的訊息'));
    body.replaceChildren(...messages.map((m) => {
      const u = userOf(m.senderId), c = S.chats.get(m.chatId);
      let txt = m.text;
      if (m.type !== 'text') { const d = document.createElement('div'); d.innerHTML = preview(m, c); txt = d.textContent; }
      return h('button', { class: 'tag-hit', onclick: () => { close(); openChat(m.chatId, m.id); } },
        avatar(u.avatar, u.displayName, u.id, 34),
        h('div', { class: 'tag-hit-mid' },
          h('div', { class: 'tag-hit-meta' }, h('b', {}, u.displayName), !scope && c ? h('span', { class: 'tag-hit-chat' }, chatMeta(c).name) : null, h('span', {}, `${listTime(m.createdAt)} ${hm(m.createdAt)}`)),
          h('div', { class: 'tag-hit-text' }, txt.length > 140 ? txt.slice(0, 140) + '…' : txt)));
    }));
  };
  const close = modal('#' + tag, h('div', {}, scopeBar, body), [], null, 'wide tag-results-modal');
  draw();
}

// ── 標籤抽屜（左邊／手機底部的「標籤」頁）
async function renderTagsSide() {
  const filter = h('input', { class: 'input', placeholder: '搜尋標籤', oninput: () => draw() });
  const body = h('div', { class: 'side-body tags-side' }, h('div', { class: 'empty' }, '載入中…'));
  R.side.replaceChildren(h('div', { class: 'side-head' }, h('h2', {}, '標籤')), h('div', { class: 'side-search' }, icon('search'), filter), body);
  const tags = await loadTags(true);
  if (S.view !== 'tags') return;
  const draw = () => {
    const q = cleanTagText(filter.value) || filter.value.trim().replace(/^#/, '').toLowerCase();
    const list = tags.filter((g) => !q || g.tag.includes(q)).map((g) => ({ ...g, chats: g.chats.filter((c) => S.chats.has(c.chatId)) })).filter((g) => g.chats.length);
    if (!list.length) {
      return body.replaceChildren(h('div', { class: 'empty tags-empty' },
        h('p', {}, q ? '沒有符合的標籤' : '還沒有標籤'),
        q ? null : h('p', { class: 'muted' }, '在訊息裡打 #標籤，或長按訊息選「加標籤」，重要的訊息就會整理到這裡。')));
    }
    body.replaceChildren(...list.map((g) => h('div', { class: 'tag-card' },
      h('button', { class: 'tag-card-head', onclick: () => openTagResults(g.tag) },
        h('span', { class: 'tag-card-name' }, '#' + g.tag), h('span', { class: 'tag-card-n' }, t(`${g.count} 則`))),
      h('div', { class: 'tag-card-chats' }, g.chats.map((c) => h('button', { class: 'tag-in', onclick: () => openTagResults(g.tag, c.chatId) },
        chatMeta(S.chats.get(c.chatId)).av(20, false), h('span', {}, chatMeta(S.chats.get(c.chatId)).name), h('em', {}, String(c.count))))))));
  };
  draw();
}

// ── 聊天室資訊欄的「標籤」區
function chatTagsSection(chat) {
  const box = h('div', { class: 'tag-row info-tags' }, h('span', { class: 'muted' }, '載入中…'));
  api('GET', `/api/tags?chatId=${chat.id}`).then(({ tags }) => {
    box.replaceChildren(...(tags.length
      ? tags.map((g) => h('button', { class: 'tag-chip', onclick: () => openTagResults(g.tag, chat.id) }, '#' + g.tag, h('em', {}, String(g.count))))
      : [h('span', { class: 'muted' }, '還沒有標籤。長按訊息選「加標籤」，或在訊息裡打 #標籤。')]));
  }).catch(() => box.replaceChildren());
  return box;
}

// ── 打開聊天室時，有人提到你：右上角顯示「@ 有人提到你」，點一下跳過去
function showMentionJump(id) {
  if (!R.mentionBtn) return;
  if (!id) return R.mentionBtn.classList.add('hidden');
  R.mentionBtn.onclick = () => { R.mentionBtn.classList.add('hidden'); jumpTo(id); };
  R.mentionBtn.classList.remove('hidden');
}
