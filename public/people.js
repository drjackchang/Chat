'use strict';
/* ───────────── Lian 人脈：圈子 × 聯絡人卡 × 網絡圖 ─────────────
 * 同一個人可以同時屬於多個圈子（人際關係／交友圈），專案已經併入「活動與專案」，
 * 再加上公司、在哪認識、標籤、共同群組等「角度」，任何一個線索都能找到他。
 */

const KINDS = {
  relation: { label: '人際關係', short: '人際', icon: '人', desc: '家人、同事、同學、鄰居' },
  social: { label: '交友圈', short: '交友', icon: '友', desc: '興趣社團、運動夥伴、朋友圈' },
  // 舊資料：專案改到「活動與專案」，這裡只留著讓使用者一鍵搬過去
  project: { label: '專案', short: '專案', icon: '案', desc: '工作專案、活動籌備、短期任務' },
};
const CIRCLE_COLORS = ['#ef5a5a', '#f2994a', '#e6b422', '#27ae60', '#1fb5a6', '#2d9cdb', '#5b7cf0', '#9b6be0', '#e0609a', '#6b7a8f'];
// 圈子以名稱第一個字當成印章
const seal = (c) => Array.from(t(c?.name || '').trim())[0] || t('圈');
const CIRCLE_EMOJIS = ['🏠', '💼', '🍻', '🎓', '⛰️', '🎮', '📚', '🏃', '🎨', '🎵', '✈️', '🍜', '💡', '🚀', '🛠️', '📈', '❤️', '⚽', '🐾', '🌱', '🎬', '📷', '🧗', '🏸'];

// ── 資料
async function loadCircles() { const { circles } = await api('GET', '/api/circles'); S.circles = circles; }
async function loadContacts() {
  const { contacts } = await api('GET', '/api/contacts');
  S.contacts = new Map(contacts.map((c) => [c.contactId, c]));
}
const contactOf = (id) => S.contacts.get(id) || { contactId: id, nickname: '', company: '', metAt: '', note: '', tags: [], starred: false };
const circlesOf = (uid) => S.circles.filter((c) => c.memberIds.includes(uid));
const circleById = (id) => S.circles.find((c) => c.id === id);
const sharedGroups = (uid) => [...S.chats.values()].filter((c) => c.type === 'group' && c.members.some((m) => m.id === uid));
function peopleIds() {
  const ids = new Set(S.friends.map((f) => f.id));
  S.circles.forEach((c) => c.memberIds.forEach((i) => ids.add(i)));
  for (const c of S.chats.values()) if (c.type === 'direct') ids.add(otherMember(c).id);
  ids.delete(S.me.id);
  return [...ids];
}
function chatInCircle(chat, circle) {
  if (circle.chatId === chat.id) return true;
  if (chat.type === 'direct') return circle.memberIds.includes(otherMember(chat).id);
  if (chat.type === 'group') return chat.members.some((m) => circle.memberIds.includes(m.id));
  return false;
}
function replaceCircle(c) {
  const i = S.circles.findIndex((x) => x.id === c.id);
  if (i >= 0) S.circles[i] = c; else S.circles.push(c);
}
function refreshPeopleViews() {
  renderRailCircles();
  if (S.view === 'people') drawPeopleList();
  else if (S.view === 'chats') { renderChatFilters(); renderChatList(); }
  if (S.active) renderChatHeader();
  graphRefresh();
}

/** 用各種角度比對一個人：名字、暱稱、ID、公司、在哪認識、標籤、備註、圈子、共同群組 */
function personMatch(uid, term) {
  if (!term) return { ok: true };
  const t = term.toLowerCase().replace(/^#/, '');
  const u = userOf(uid), raw = S.users.get(uid) || {}, c = contactOf(uid);
  const checks = [['', u.displayName], ['本名', raw.displayName], ['ID', raw.username], ['公司', c.company],
    ['認識於', c.metAt], ['備註', c.note], ['狀態', raw.statusMsg]];
  for (const [label, v] of checks) if (v && v.toLowerCase().includes(t)) return { ok: true, why: label ? `${label}：${v}` : '' };
  for (const tag of c.tags) if (tag.toLowerCase().includes(t)) return { ok: true, why: `#${tag}` };
  for (const ci of circlesOf(uid)) if (ci.name.toLowerCase().includes(t)) return { ok: true, why: `圈子：${ci.name}` };
  for (const g of sharedGroups(uid)) if ((g.name || '').toLowerCase().includes(t)) return { ok: true, why: `群組：${g.name}` };
  return { ok: false };
}

// ── 小元件
function circleChips(uid, max = 3) {
  const cs = circlesOf(uid);
  if (!cs.length) return null;
  return h('span', { class: 'cchips' },
    cs.slice(0, max).map((c) => h('span', { class: 'cchip', style: { '--c': c.color }, title: `${KINDS[c.kind]?.label}・${c.name}` }, h('i', {}, c.name))),
    cs.length > max ? h('span', { class: 'cchip more' }, '+' + (cs.length - max)) : null);
}
function circleDots(uid) {
  const cs = circlesOf(uid);
  if (!cs.length) return null;
  return h('span', { class: 'cdots', title: cs.map((c) => c.name).join('、') }, cs.slice(0, 5).map((c) => h('i', { style: { background: c.color } })));
}

// ── Dock 上的圈子
function renderRailCircles() {
  if (!R.railCircles) return;
  R.railCircles.replaceChildren(
    ...S.circles.map((c) => h('button', {
      class: 'rail-circle' + (S.circle === c.id ? ' on' : ''), style: { '--c': c.color },
      title: `${c.name}（${KINDS[c.kind]?.label}・${c.memberIds.length} 人）`,
      onclick: () => setCircleFilter(S.circle === c.id ? null : c.id),
      oncontextmenu: (e) => { e.preventDefault(); circleMenu(c, e.clientX, e.clientY); },
    }, seal(c))),
    h('button', { class: 'rail-circle add', title: '新增圈子', onclick: () => circleEditor() }, icon('plus')));
}
function setCircleFilter(id) {
  S.circle = id;
  renderRailCircles();
  if (S.view === 'chats') { renderChatFilters(); renderChatList(); }
  else if (S.view === 'people') { drawPeopleList(); graphRefresh(); }
  else setView('chats');
  const c = id && circleById(id);
  if (c) toast(`只顯示「${c.name}」`, 1400);
}

// ── 聊天列表的篩選籤
function renderChatFilters() {
  if (!R.chatFilters) return;
  const chip = (label, on, fn, color) => h('button', { class: 'fchip' + (on ? ' on' : ''), style: color ? { '--c': color } : null, onclick: fn }, label);
  R.chatFilters.replaceChildren(
    chip('全部', !S.circle && S.chatFilter !== 'unread', () => { S.chatFilter = 'all'; setCircleFilter(null); }),
    chip('未讀', S.chatFilter === 'unread', () => { S.chatFilter = S.chatFilter === 'unread' ? 'all' : 'unread'; renderChatFilters(); renderChatList(); }),
    ...S.circles.map((c) => chip(c.name, S.circle === c.id, () => setCircleFilter(S.circle === c.id ? null : c.id), c.color)));
}
function chatPassesFilter(c) {
  if (S.chatFilter === 'unread' && !c.unread) return false;
  if (S.circle) { const ci = circleById(S.circle); if (ci && !chatInCircle(c, ci)) return false; }
  return true;
}

// ── 人脈面板
function renderPeople() {
  const search = h('input', {
    class: 'input', value: S.peopleTerm || '', placeholder: '名字、公司、#標籤、圈子、在哪認識…',
    oninput: () => { S.peopleTerm = search.value; drawPeopleList(); graphHighlight(); },
  });
  R.peopleList = h('div', { class: 'side-body' });
  R.side.replaceChildren(
    h('div', { class: 'side-head' }, h('h2', {}, '人脈'), h('div', { class: 'head-actions' },
      iconBtn('network', openNetwork, '人脈網絡圖', 'only-mobile'),
      iconBtn('userPlus', findPeopleModal, '加好友'),
      iconBtn('plus', () => circleEditor(), '新增圈子'))),
    h('div', { class: 'side-search' }, icon('search'), search),
    h('div', { class: 'kind-tabs' }, [['all', '全部'], ['relation', '人際'], ['social', '交友']].map(([k, l]) =>
      h('button', { class: (S.peopleKind || 'all') === k ? 'on' : '', onclick: () => { S.peopleKind = k; renderPeople(); graphRefresh(); } }, l))),
    R.peopleList);
  drawPeopleList();
}

function drawPeopleList() {
  const list = R.peopleList;
  if (!list || S.view !== 'people') return;
  const term = (S.peopleTerm || '').trim();
  const ids = peopleIds();
  const kind = S.peopleKind || 'all';
  const out = [];
  if (term) {
    const hits = ids.map((id) => [id, personMatch(id, term)]).filter(([, m]) => m.ok);
    out.push(h('div', { class: 'section-title' }, `符合「${term}」・${hits.length} 人`));
    hits.forEach(([id, m]) => out.push(personRow(id, m.why)));
    if (!hits.length) out.push(h('div', { class: 'empty' }, '你的人脈中沒有符合的人。\n', h('button', { class: 'btn small primary', onclick: findPeopleModal }, '用 ID 搜尋新朋友')));
  } else {
    if (kind === 'all' && !S.circle) out.push(...requestSections());
    const circles = S.circles.filter((c) => (kind === 'all' || c.kind === kind) && (!S.circle || c.id === S.circle));
    if (kind === 'all' && !S.circle) {
      const stars = ids.filter((id) => contactOf(id).starred);
      if (stars.length) out.push(h('div', { class: 'section-title' }, `星號聯絡人・${stars.length}`), ...stars.map((id) => personRow(id)));
    }
    for (const c of circles) out.push(circleSection(c));
    if (!circles.length) out.push(h('div', { class: 'empty' }, `還沒有${KINDS[kind]?.label || ''}圈子`, '\n', h('button', { class: 'btn small primary', onclick: () => circleEditor(null, kind === 'all' ? 'social' : kind) }, '＋ 建立圈子')));
    if (kind === 'all' && !S.circle) {
      const loose = ids.filter((id) => !circlesOf(id).length);
      if (loose.length) out.push(h('div', { class: 'section-title' }, `未分類・${loose.length}`, h('small', {}, '點開人脈卡即可分到圈子')), ...loose.map((id) => personRow(id)));
    }
    if (!ids.length) out.push(h('div', { class: 'empty' }, '還沒有任何人脈。\n', h('button', { class: 'btn small primary', onclick: findPeopleModal }, '加第一位好友')));
  }
  list.replaceChildren(...out);
}

// 好友邀請：別人送來的（接受／拒絕）和我送出、還在等對方同意的（取消）
function requestSections() {
  const { incoming, outgoing } = S.friendReq;
  const row = (u, sub, buttons) => h('div', { class: 'person req', onclick: () => contactCard(u.id) },
    avatar(u.avatar, u.displayName, u.id, 40, u.online),
    h('div', { class: 'mid' }, h('div', { class: 'name' }, u.displayName), h('div', { class: 'sub' }, sub)),
    h('div', { class: 'req-btns', onclick: (e) => e.stopPropagation() }, buttons));
  const out = [];
  if (incoming.length) out.push(h('div', { class: 'section-title' }, `好友邀請・${incoming.length}`),
    ...incoming.map((u) => row(u, `ID ${u.username}`, [
      h('button', { class: 'btn small', onclick: () => declineFriend(u) }, '拒絕'),
      h('button', { class: 'btn small primary', onclick: () => acceptFriend(u) }, '接受')])));
  if (outgoing.length) out.push(h('div', { class: 'section-title' }, `等待對方同意・${outgoing.length}`),
    ...outgoing.map((u) => row(u, '已送出好友邀請', [
      h('button', { class: 'btn small', onclick: () => cancelFriendRequest(u) }, '取消邀請')])));
  return out;
}
/** 依好友狀態顯示的按鈕：加好友／接受／已邀請（點了取消） */
function friendButton(u, after) {
  const done = async (p) => { if (await p) after?.(); };
  switch (friendStatus(u.id)) {
    case 'friends': return null;
    case 'incoming': return h('button', { class: 'btn small primary', onclick: (e) => { e.stopPropagation(); done(acceptFriend(u)); } }, '接受好友邀請');
    case 'outgoing': return h('button', { class: 'btn small', title: '點一下取消邀請', onclick: (e) => { e.stopPropagation(); done(cancelFriendRequest(u)); } }, '已送出邀請');
    default: return h('button', { class: 'btn small primary', onclick: (e) => { e.stopPropagation(); done(addFriend(u)); } }, '加好友');
  }
}

let collapsedSet = null;
const collapsed = () => (collapsedSet ||= new Set(JSON.parse(localStorage.getItem('linkup.collapsed') || '[]')));
function circleSection(c) {
  const isCollapsed = collapsed().has(c.id);
  const members = c.memberIds.slice().sort((a, b) => (userOf(b).online ? 1 : 0) - (userOf(a).online ? 1 : 0));
  const head = h('div', { class: 'circle-head', style: { '--c': c.color }, onclick: () => {
    isCollapsed ? collapsed().delete(c.id) : collapsed().add(c.id);
    localStorage.setItem('linkup.collapsed', JSON.stringify([...collapsed()])); drawPeopleList();
  } },
    h('span', { class: 'circle-emoji' }, seal(c)),
    h('div', { class: 'mid' }, h('div', { class: 'name' }, c.name), h('div', { class: 'sub' }, `${KINDS[c.kind]?.label}・${c.memberIds.length} 人`)),
    h('div', { class: 'stack' }, members.slice(0, 3).map((id) => { const u = userOf(id); return avatar(u.avatar, u.displayName, u.id, 24); })),
    iconBtn('chat', (e) => { e.stopPropagation(); openCircleChat(c); }, c.chatId ? '開啟圈子群組' : '建立圈子群組'),
    iconBtn('more', (e) => { e.stopPropagation(); const r = e.currentTarget.getBoundingClientRect(); circleMenu(c, r.left, r.bottom + 4); }, '更多'),
    h('span', { class: 'chev' + (isCollapsed ? '' : ' open') }, icon('back')));
  const move = c.kind === 'project' ? h('div', { class: 'circle-move' }, h('span', {}, '專案現在放在「活動與專案」'), h('button', { class: 'btn small', onclick: () => circleToProject(c) }, '搬過去')) : null;
  return h('div', { class: 'circle-sec' }, head, move, isCollapsed ? null : h('div', { class: 'circle-body' },
    members.length ? members.map((id) => personRow(id, null, c.id)) : h('div', { class: 'empty small' }, '還沒有成員', ' ',
      h('button', { class: 'btn small', onclick: () => circleEditor(c) }, '加入成員'))));
}

function personRow(id, why, inCircle) {
  const u = userOf(id), c = contactOf(id), raw = S.users.get(id) || {};
  const sub = why || [c.company, c.metAt && `認識於 ${c.metAt}`].filter(Boolean).join('・') || raw.statusMsg || presenceText(u);
  return h('div', { class: 'person', onclick: () => contactCard(id) },
    avatar(u.avatar, u.displayName, u.id, 40, u.online),
    h('div', { class: 'mid' },
      h('div', { class: 'name' }, u.displayName, c.starred ? h('span', { class: 'star' }, '★') : null),
      h('div', { class: 'sub' + (why ? ' why' : '') }, sub)),
    inCircle ? h('span', { class: 'cdots', title: '也在其他圈子' }, circlesOf(id).filter((x) => x.id !== inCircle).slice(0, 4).map((x) => h('i', { style: { background: x.color }, title: x.name }))) : circleDots(id),
    isFriend(id) || directChatWith(id) ? iconBtn('chat', (e) => { e.stopPropagation(); openDirect(id); }, '聊天', 'row-btn') : null);
}

function circleMenu(c, x, y) {
  showMenu(x, y, [
    menuItem('編輯圈子與成員', 'edit', () => circleEditor(c)),
    menuItem(c.chatId ? '開啟圈子群組' : '建立圈子群組聊天', 'chat', () => openCircleChat(c)),
    menuItem('在網絡圖中檢視', 'network', () => { setView('people'); S.circle = c.id; renderRailCircles(); drawPeopleList(); openNetwork(); }),
    menuItem('刪除圈子', 'trash', async () => {
      if (!(await confirmBox(`刪除「${c.name}」？成員和聊天都不會被刪除。`))) return;
      await api('DELETE', `/api/circles/${c.id}`);
      S.circles = S.circles.filter((x) => x.id !== c.id);
      if (S.circle === c.id) S.circle = null;
      refreshPeopleViews();
    }, true),
  ]);
}
async function openCircleChat(c) {
  if (!c.memberIds.length) return toast('先加入成員再建立群組');
  try {
    const { chat } = await api('POST', `/api/circles/${c.id}/chat`);
    upsertChat(chat); c.chatId = chat.id;
    openChat(chat.id);
  } catch (e) { toast(e.message); }
}

// ── 圈子編輯器
function circleEditor(circle, presetKind) {
  const st = {
    name: circle?.name || '', kind: circle?.kind || presetKind || 'social',
    color: circle?.color || CIRCLE_COLORS[(S.circles.length * 3) % CIRCLE_COLORS.length],
    emoji: circle?.emoji || CIRCLE_EMOJIS[S.circles.length % CIRCLE_EMOJIS.length],
  };
  const nameIn = h('input', { class: 'input', value: st.name, maxlength: 30, placeholder: '例如：大學同學、羽球社、Q3 官網改版' });
  const preview = h('div', { class: 'circle-preview' });
  const kinds = h('div', { class: 'kind-cards' });
  const colors = h('div', { class: 'swatches' });
  const emojis = h('div', { class: 'emoji-row' });
  const draw = () => {
    preview.style.setProperty('--c', st.color);
    preview.replaceChildren(h('span', {}, seal({ name: nameIn.value })), h('b', {}, nameIn.value || '新圈子'), h('small', {}, KINDS[st.kind].label));
    kinds.replaceChildren(...Object.entries(KINDS).map(([k, v]) => h('button', { class: 'kind-card' + (k === 'project' && circle?.kind !== 'project' ? ' hidden' : '') + (st.kind === k ? ' on' : ''), onclick: () => { st.kind = k; draw(); } },
      h('span', { class: 'ki' }, v.icon), h('b', {}, v.label), h('small', {}, v.desc))));
    colors.replaceChildren(...CIRCLE_COLORS.map((c) => h('button', { class: 'swatch' + (st.color === c ? ' on' : ''), style: { background: c }, onclick: () => { st.color = c; draw(); } })));
    emojis.replaceChildren(...CIRCLE_EMOJIS.map((e) => h('button', { class: st.emoji === e ? 'on' : '', onclick: () => { st.emoji = e; draw(); } }, e)));
  };
  nameIn.addEventListener('input', draw);
  draw();
  const picker = friendPicker([], circle?.memberIds || []);
  modal(circle ? '編輯圈子' : '建立圈子', [
    preview,
    h('label', { class: 'field' }, h('span', {}, '名稱'), nameIn),
    h('div', { class: 'field' }, h('span', {}, '類型'), kinds),
    h('div', { class: 'field' }, h('span', {}, '顏色'), colors),
    h('div', { class: 'field' }, h('span', {}, '成員（同一個人可以同時在很多圈子）'), picker.el),
  ], [
    { label: '取消' },
    { label: circle ? '儲存' : '建立', primary: true, onClick: async () => {
      const body = { name: nameIn.value, kind: st.kind, color: st.color, emoji: st.emoji };
      let c;
      if (circle) {
        c = (await api('PATCH', `/api/circles/${circle.id}`, body)).circle;
        const want = picker.chosen;
        const add = [...want].filter((id) => !circle.memberIds.includes(id));
        for (const id of circle.memberIds.filter((id) => !want.has(id))) c = (await api('DELETE', `/api/circles/${circle.id}/members/${id}`)).circle;
        if (add.length) c = (await api('POST', `/api/circles/${circle.id}/members`, { userIds: add })).circle;
      } else {
        c = (await api('POST', '/api/circles', { ...body, memberIds: [...picker.chosen] })).circle;
      }
      replaceCircle(c);
      refreshPeopleViews();
      toast(`「${c.name}」已${circle ? '更新' : '建立'}`);
    } },
  ], null, 'wide');
  nameIn.focus();
}

// ── 人脈卡
async function contactCard(uid) {
  if (uid === S.me.id) return setView('settings');
  if (!uid) return toast('這個帳號已被刪除');
  const raw = S.users.get(uid) || { id: uid, displayName: '使用者' };
  const status = friendStatus(uid);
  const canChat = status === 'friends' || !!directChatWith(uid);
  const reopen = () => { closeAllModals(); contactCard(uid); };
  const ct = { ...contactOf(uid), tags: [...contactOf(uid).tags] };
  const f = {
    nickname: h('input', { class: 'input', value: ct.nickname, maxlength: 30, placeholder: raw.displayName }),
    company: h('input', { class: 'input', value: ct.company, maxlength: 60, placeholder: '例如：台大資工、ABC 設計' }),
    metAt: h('input', { class: 'input', value: ct.metAt, maxlength: 60, placeholder: '例如：2023 京都旅行' }),
    tags: h('input', { class: 'input', value: ct.tags.map((t) => '#' + t).join(' '), placeholder: '#攝影 #咖啡 #前端' }),
    note: h('textarea', { class: 'input', rows: 3, maxlength: 1000, placeholder: '生日、喜好、上次聊到的事…（只有你看得到）' }, ct.note),
  };
  const chips = h('div', { class: 'circle-toggles' });
  const starBtn = h('button', { class: 'star-btn' + (ct.starred ? ' on' : ''), title: '星號', onclick: () => { ct.starred = !ct.starred; starBtn.classList.toggle('on', ct.starred); starBtn.textContent = ct.starred ? '★' : '☆'; } }, ct.starred ? '★' : '☆');
  const drawChips = () => chips.replaceChildren(
    ...Object.entries(KINDS).map(([k, v]) => {
      const cs = S.circles.filter((c) => c.kind === k);
      return cs.length ? h('div', { class: 'ct-group' }, h('small', {}, `${t(v.icon)} ${t(v.label)}`), h('div', {}, cs.map((c) => {
        const on = c.memberIds.includes(uid);
        return h('button', { class: 'cchip toggle' + (on ? ' on' : ''), style: { '--c': c.color }, onclick: async () => {
          try {
            const r = on ? await api('DELETE', `/api/circles/${c.id}/members/${uid}`) : await api('POST', `/api/circles/${c.id}/members`, { userIds: [uid] });
            replaceCircle(r.circle);
            if (!on && !S.friends.some((x) => x.id === uid)) await loadFriends();
            drawChips(); refreshPeopleViews();
          } catch (e) { toast(e.message); }
        } }, c.name, on ? ' ✓' : '');
      }))) : null;
    }).filter(Boolean),
    h('button', { class: 'cchip add', onclick: () => circleEditor(null, 'social') }, '＋ 新圈子'));
  drawChips();
  const groups = sharedGroups(uid);
  const u = userOf(uid);
  modal('', h('div', { class: 'contact-card' },
    h('div', { class: 'cc-hero' },
      h('div', { class: 'cc-av' }, avatar(raw.avatar, u.displayName, uid, 92, raw.online)),
      h('div', { class: 'cc-name' }, u.displayName, starBtn),
      h('div', { class: 'cc-sub' }, ct.nickname ? `本名 ${raw.displayName}・` : '', `ID ${raw.username || '—'}`),
      raw.statusMsg ? h('div', { class: 'cc-status' }, `「${raw.statusMsg}」`) : null,
      h('div', { class: 'cc-sub' }, presenceText(raw)),
      status === 'friends' ? null : h('div', { class: 'cc-friend' },
        h('small', {}, status === 'incoming' ? '對方想加你為好友' : status === 'outgoing' ? '等待對方同意好友邀請' : '還不是好友，對方同意後才能聊天'),
        status === 'incoming' ? h('button', { class: 'btn small', onclick: async () => { if (await declineFriend(raw)) reopen(); } }, '拒絕') : null,
        friendButton(raw, reopen))),
    h('div', { class: 'cc-sec' }, h('h4', {}, '所屬圈子', h('small', {}, '點一下加入／移出')), chips),
    groups.length ? h('div', { class: 'cc-sec' }, h('h4', {}, `共同群組・${groups.length}`), h('div', { class: 'cc-groups' },
      groups.map((g) => h('button', { class: 'cchip', onclick: () => { closeAllModals(); openChat(g.id); } }, g.name)))) : null,
    h('div', { class: 'cc-sec' }, h('h4', {}, '我的筆記', h('small', {}, '只有你看得到，也能用來搜尋')),
      h('div', { class: 'cc-grid' },
        h('label', { class: 'field' }, h('span', {}, '暱稱'), f.nickname),
        h('label', { class: 'field' }, h('span', {}, '公司／學校'), f.company),
        h('label', { class: 'field' }, h('span', {}, '在哪認識'), f.metAt),
        h('label', { class: 'field' }, h('span', {}, '標籤'), f.tags)),
      h('label', { class: 'field' }, h('span', {}, '備註'), f.note)),
    h('div', { class: 'cc-safety' },
      isBlocked(uid)
        ? h('button', { onclick: async () => { try { await setBlocked(uid, false); toast('已解除封鎖'); closeAllModals(); contactCard(uid); } catch (e) { toast(e.message); } } }, icon('ban'), '解除封鎖')
        : h('button', { onclick: async () => { if ((await blockUserFlow(uid)) !== false) { closeAllModals(); contactCard(uid); } } }, icon('ban'), '封鎖'),
      h('button', { onclick: () => reportModal({ userId: uid }) }, icon('flag'), '檢舉'))), [
    status === 'friends'
      ? { label: '刪除好友', danger: true, onClick: async () => {
        if (!(await confirmBox(`把 ${u.displayName} 從好友中移除？`))) return false;
        await api('DELETE', `/api/friends/${uid}`); await loadFriends(); refreshPeopleViews();
      } }
      : null,
    { label: '儲存', onClick: () => saveContact() },
    canChat ? { label: '聊天', primary: true, onClick: async () => { await saveContact(true); openDirect(uid); } } : null,
  ].filter(Boolean), null, 'wide');

  async function saveContact(quiet) {
    const body = { nickname: f.nickname.value, company: f.company.value, metAt: f.metAt.value, tags: f.tags.value, note: f.note.value, starred: ct.starred };
    const dirty = body.nickname !== contactOf(uid).nickname || body.company !== contactOf(uid).company || body.metAt !== contactOf(uid).metAt
      || body.note !== contactOf(uid).note || body.starred !== contactOf(uid).starred || f.tags.value !== contactOf(uid).tags.map((t) => '#' + t).join(' ');
    if (!dirty) return;
    await api('PUT', `/api/contacts/${uid}`, body);
    await Promise.all([loadContacts(), loadFriends()]);
    refreshPeopleViews(); renderChatList();
    if (!quiet) toast('人脈卡已儲存');
  }
}
const profileModal = (u) => contactCard(u.id);
function closeAllModals() { document.querySelectorAll('.overlay').forEach((o) => o.remove()); }

// ── 用 ID 找新朋友
function findPeopleModal() {
  const results = h('div', { class: 'pick-list' });
  let timer;
  const input = h('input', { class: 'input', placeholder: '輸入對方的 ID 或名稱', autocapitalize: 'off', oninput: () => {
    clearTimeout(timer);
    const v = input.value.trim();
    if (!v) return results.replaceChildren();
    timer = setTimeout(async () => {
      const { users } = await api('GET', '/api/users/search?q=' + encodeURIComponent(v));
      users.forEach(cacheUser);
      results.replaceChildren(...(users.length ? users.map((u) => h('div', { class: 'pick-item' },
        avatar(u.avatar, u.displayName, u.id, 40, u.online),
        h('div', { class: 'n' }, h('div', {}, u.displayName), h('small', { style: { color: 'var(--muted)' } }, `ID ${u.username}`)),
        isFriend(u.id)
          ? h('button', { class: 'btn small', onclick: () => { closeAllModals(); contactCard(u.id); } }, '人脈卡')
          : friendButton(u, () => input.dispatchEvent(new Event('input'))))) : [h('div', { class: 'empty' }, '找不到使用者')]));
    }, 250);
  } });
  const qrRow = h('div', { class: 'qr-row' },
    h('button', { class: 'btn', onclick: () => { closeAllModals(); scanQrModal(); } }, icon('scan'), t('掃描 QR code')),
    h('button', { class: 'btn', onclick: () => { closeAllModals(); myQrModal(); } }, icon('qr'), t('我的 QR code')));
  modal('加好友', [qrRow, h('small', { class: 'qr-sub' }, '掃描 QR code 直接成為好友；用 ID 搜尋要等對方同意'), input, results]);
  input.focus();
}

// ───────────── 人脈網絡圖（SVG + 自製力導向排版） ─────────────
const SVGNS = 'http://www.w3.org/2000/svg';
function sv(tag, attrs = {}, ...children) {
  const el = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null) el.setAttribute(k, v);
  for (const c of children.flat()) if (c != null) el.append(c instanceof Node ? c : document.createTextNode(t(String(c))));
  return el;
}
const NET = { pos: new Map(), view: { x: 0, y: 0, k: 1 }, focus: null, showGroups: true, sim: null };

function openNetwork() {
  if (S.view !== 'people') { S.view = 'people'; renderRail(); renderSide(); }
  S.active = null;
  R.shell.classList.add('in-chat');
  showNetworkInMain();
}
function showNetworkInMain() {
  R.info.classList.add('hidden');
  R.main.replaceChildren(buildNetwork());
  requestAnimationFrame(() => NET.sim && fitGraph(false));
}
function graphRefresh() { if (NET.sim?.svg.isConnected) { R.main.replaceChildren(buildNetwork()); } }
function graphHighlight() { if (NET.sim?.svg.isConnected) NET.sim.highlight(); }

function buildNetwork() {
  const kind = S.peopleKind || 'all';
  const circles = S.circles.filter((c) => kind === 'all' || c.kind === kind);
  let ids = peopleIds();
  if (kind !== 'all') ids = ids.filter((id) => circles.some((c) => c.memberIds.includes(id)));
  const W = 1000, H = 700;

  // 節點與連線
  const nodes = [], links = [], byKey = new Map();
  const add = (n) => {
    const p = NET.pos.get(n.key);
    n.x = p?.x ?? (W / 2 + (Math.random() - 0.5) * 300); n.y = p?.y ?? (H / 2 + (Math.random() - 0.5) * 300);
    n.vx = 0; n.vy = 0; n.cr = n.r + (n.type === 'circle' ? 30 : n.type === 'me' ? 22 : 16); nodes.push(n); byKey.set(n.key, n); return n;
  };
  const me = add({ key: 'me', type: 'me', r: 36 });
  if (!NET.pos.has('me')) { me.x = W / 2; me.y = H / 2; }
  circles.forEach((c, i) => {
    const a = (i / Math.max(circles.length, 1)) * Math.PI * 2;
    const n = add({ key: 'c' + c.id, type: 'circle', r: 30, circle: c });
    if (!NET.pos.has(n.key)) { n.x = W / 2 + Math.cos(a) * 190; n.y = H / 2 + Math.sin(a) * 190; }
    links.push({ s: me, t: n, len: 230, k: 0.08, kind: 'hub' });
  });
  for (const id of ids) {
    const mine = circles.filter((c) => c.memberIds.includes(id));
    const n = add({ key: 'u' + id, type: 'person', r: 21, uid: id, circles: mine });
    if (!NET.pos.has(n.key) && mine.length) { const cn = byKey.get('c' + mine[0].id); n.x = cn.x + (Math.random() - 0.5) * 80; n.y = cn.y + (Math.random() - 0.5) * 80; }
    if (mine.length) mine.forEach((c) => links.push({ s: byKey.get('c' + c.id), t: n, len: 125, k: 0.06, kind: 'member', color: c.color }));
    else links.push({ s: me, t: n, len: 300, k: 0.02, kind: 'loose' });
  }
  // 共同群組連線（兩個人都在你參加的某個群組裡）
  const groupLinks = [];
  if (NET.showGroups) {
    const set = new Set(ids);
    const seen = new Set();
    for (const g of S.chats.values()) {
      if (g.type !== 'group') continue;
      const ms = g.members.map((m) => m.id).filter((id) => set.has(id));
      for (let i = 0; i < ms.length; i++) for (let j = i + 1; j < ms.length; j++) {
        const key = ms[i] < ms[j] ? `${ms[i]}-${ms[j]}` : `${ms[j]}-${ms[i]}`;
        if (seen.has(key)) continue; seen.add(key);
        groupLinks.push({ s: byKey.get('u' + ms[i]), t: byKey.get('u' + ms[j]), len: 130, k: 0.008, kind: 'group' });
      }
    }
  }
  const allLinks = [...links, ...groupLinks];

  // SVG
  const world = sv('g');
  const svg = sv('svg', { class: 'net-svg' },
    sv('defs', {},
      sv('clipPath', { id: 'avclip', clipPathUnits: 'objectBoundingBox' }, sv('circle', { cx: 0.5, cy: 0.5, r: 0.5 })),
      sv('linearGradient', { id: 'megrad', x1: 0, y1: 0, x2: 1, y2: 1 }, sv('stop', { offset: 0, 'stop-color': 'var(--accent)' }), sv('stop', { offset: 1, 'stop-color': 'var(--accent2)' })),
      sv('filter', { id: 'glow', x: '-50%', y: '-50%', width: '200%', height: '200%' }, sv('feGaussianBlur', { stdDeviation: 8 }))),
    world);
  const linkLayer = sv('g', { class: 'links' }), nodeLayer = sv('g', { class: 'nodes' });
  world.append(linkLayer, nodeLayer);
  for (const l of allLinks) {
    l.el = sv('line', { class: 'lk ' + l.kind, stroke: l.color || null });
    linkLayer.append(l.el);
  }
  for (const n of nodes) {
    const g = sv('g', { class: 'nd ' + n.type });
    if (n.type === 'me') {
      g.append(sv('circle', { r: n.r + 11, fill: 'none', stroke: 'var(--accent)', 'stroke-width': 1.2, 'stroke-dasharray': '3 4' }), sv('circle', { r: n.r + 4, fill: 'var(--accent)' }));
      g.append(nodeFace(S.me, n.r), sv('text', { class: 'lbl strong', y: n.r + 22 }, '我'));
    } else if (n.type === 'circle') {
      const c = n.circle;
      g.append(sv('circle', { r: n.r + 6, fill: 'none', stroke: c.color, 'stroke-width': 1.2, opacity: 0.6 }), sv('rect', { x: -n.r * 0.8, y: -n.r * 0.8, width: n.r * 1.6, height: n.r * 1.6, rx: 4, fill: c.color, class: 'hub' }),
        sv('text', { class: 'emo', y: 1 }, seal(c)),
        sv('text', { class: 'lbl strong', y: n.r + 20 }, c.name),
        sv('text', { class: 'lbl tiny', y: n.r + 35 }, `${KINDS[c.kind]?.short}・${c.memberIds.length}人`));
    } else {
      const u = userOf(n.uid);
      const C = 2 * Math.PI * (n.r + 4);
      const segs = n.circles.length ? n.circles : [{ color: 'var(--muted)' }];
      segs.forEach((c, i) => g.append(sv('circle', {
        r: n.r + 4, fill: 'none', stroke: c.color, 'stroke-width': 3.5,
        'stroke-dasharray': `${C / segs.length - (segs.length > 1 ? 3 : 0)} ${C}`, 'stroke-dashoffset': -i * C / segs.length,
        transform: 'rotate(-90)', opacity: n.circles.length ? 1 : 0.35,
      })));
      g.append(nodeFace(u, n.r));
      if (u.online) g.append(sv('circle', { class: 'on', cx: n.r * 0.72, cy: n.r * 0.72, r: 5.5 }));
      g.append(sv('text', { class: 'lbl', y: n.r + 19 }, u.displayName));
    }
    n.el = g;
    nodeLayer.append(g);
  }
  function nodeFace(u, r) {
    if (u.avatar) return sv('image', { href: u.avatar, x: -r, y: -r, width: r * 2, height: r * 2, 'clip-path': 'url(#avclip)', preserveAspectRatio: 'xMidYMid slice' });
    const g = sv('g', {}, sv('circle', { r, fill: AV_COLORS[Math.abs(u.id || 0) % AV_COLORS.length] }),
      sv('text', { class: 'ini', y: 1, 'font-size': r * 0.85 }, Array.from(u.displayName || '?')[0]));
    return g;
  }

  // 模擬
  let alpha = 1, raf, settled = false;
  function tick() {
    if (!svg.isConnected) { cancelAnimationFrame(raf); return; }
    for (let i = 0; i < nodes.length; i++) {
      const a = nodes[i];
      for (let j = i + 1; j < nodes.length; j++) {
        const b = nodes[j];
        let dx = b.x - a.x, dy = b.y - a.y, d2 = dx * dx + dy * dy || 1;
        const d = Math.sqrt(d2), min = a.cr + b.cr + 18;
        let f = 5200 / d2;
        if (d < min) f += (min - d) * 0.35;
        dx /= d; dy /= d;
        a.vx -= dx * f * alpha; a.vy -= dy * f * alpha; b.vx += dx * f * alpha; b.vy += dy * f * alpha;
      }
    }
    for (const l of allLinks) {
      const dx = l.t.x - l.s.x, dy = l.t.y - l.s.y, d = Math.hypot(dx, dy) || 1;
      const f = (d - l.len) * l.k * alpha;
      const fx = dx / d * f, fy = dy / d * f;
      l.s.vx += fx; l.s.vy += fy; l.t.vx -= fx; l.t.vy -= fy;
    }
    for (const n of nodes) {
      n.vx += (W / 2 - n.x) * 0.0015 * alpha; n.vy += (H / 2 - n.y) * 0.0015 * alpha;
      if (n.fixed) { n.vx = n.vy = 0; continue; }
      n.vx *= 0.6; n.vy *= 0.6; n.x += n.vx; n.y += n.vy;
    }
    draw();
    alpha *= 0.985;
    if (alpha > 0.01) raf = requestAnimationFrame(tick);
    else { nodes.forEach((n) => NET.pos.set(n.key, { x: n.x, y: n.y })); if (!settled) { settled = true; fitGraph(true); } }
  }
  function draw() {
    for (const l of allLinks) { l.el.setAttribute('x1', l.s.x); l.el.setAttribute('y1', l.s.y); l.el.setAttribute('x2', l.t.x); l.el.setAttribute('y2', l.t.y); }
    for (const n of nodes) n.el.setAttribute('transform', `translate(${n.x},${n.y})`);
  }
  const reheat = (v = 0.5) => { const was = alpha; alpha = Math.max(alpha, v); if (was <= 0.01) raf = requestAnimationFrame(tick); };
  function applyView() { world.setAttribute('transform', `translate(${NET.view.x},${NET.view.y}) scale(${NET.view.k})`); }

  // 高亮：搜尋字詞 / 聚焦圈子
  function highlight() {
    const term = (S.peopleTerm || '').trim();
    const focus = NET.focus ?? S.circle;
    const active = new Set();
    let any = false;
    if (term || focus) {
      any = true;
      for (const n of nodes) {
        if (n.type === 'person') {
          const okTerm = !term || personMatch(n.uid, term).ok;
          const okFocus = !focus || n.circles.some((c) => c.id === focus);
          if (okTerm && okFocus) { active.add(n); n.circles.forEach((c) => active.add(byKey.get('c' + c.id))); }
        } else if (n.type === 'circle' && ((focus && n.circle.id === focus) || (term && n.circle.name.toLowerCase().includes(term.toLowerCase())))) active.add(n);
      }
      active.add(me);
    }
    for (const n of nodes) n.el.classList.toggle('dim', any && !active.has(n));
    for (const l of allLinks) l.el.classList.toggle('dim', any && !(active.has(l.s) && active.has(l.t)));
    for (const n of nodes) n.el.classList.toggle('hit', any && !!term && active.has(n) && n.type === 'person');
  }

  // 互動：拖曳節點、平移、縮放
  let drag = null;
  const toWorld = (e) => { const r = svg.getBoundingClientRect(); return { x: (e.clientX - r.left - NET.view.x) / NET.view.k, y: (e.clientY - r.top - NET.view.y) / NET.view.k }; };
  svg.addEventListener('pointerdown', (e) => {
    const g = e.target.closest('.nd');
    const n = g && nodes.find((x) => x.el === g);
    svg.setPointerCapture(e.pointerId);
    drag = { n, sx: e.clientX, sy: e.clientY, vx: NET.view.x, vy: NET.view.y, moved: false };
    if (n) { n.fixed = true; reheat(0.3); }
  });
  svg.addEventListener('pointermove', (e) => {
    if (!drag) return;
    if (Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) > 4) drag.moved = true;
    if (drag.n) { const p = toWorld(e); drag.n.x = p.x; drag.n.y = p.y; reheat(0.3); draw(); }
    else { NET.view.x = drag.vx + e.clientX - drag.sx; NET.view.y = drag.vy + e.clientY - drag.sy; applyView(); }
  });
  svg.addEventListener('pointerup', () => {
    if (!drag) return;
    const { n, moved } = drag;
    drag = null;
    if (n) { n.fixed = false; NET.pos.set(n.key, { x: n.x, y: n.y }); }
    if (moved || !n) return;
    if (n.type === 'person') contactCard(n.uid);
    else if (n.type === 'circle') { NET.focus = NET.focus === n.circle.id ? null : n.circle.id; highlight(); drawLegend(); }
    else { NET.focus = null; highlight(); drawLegend(); }
  });
  svg.addEventListener('dblclick', (e) => {
    const g = e.target.closest('.nd'); const n = g && nodes.find((x) => x.el === g);
    if (n?.type === 'person') { closeAllModals(); openDirect(n.uid); }
    if (n?.type === 'circle') openCircleChat(n.circle);
  });
  svg.addEventListener('wheel', (e) => {
    e.preventDefault();
    zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * 0.0015));
  }, { passive: false });
  function zoomAt(cx, cy, factor) {
    const r = svg.getBoundingClientRect();
    const k = Math.min(3, Math.max(0.25, NET.view.k * factor));
    const px = cx - r.left, py = cy - r.top;
    NET.view.x = px - (px - NET.view.x) * (k / NET.view.k);
    NET.view.y = py - (py - NET.view.y) * (k / NET.view.k);
    NET.view.k = k; applyView();
  }

  // 工具列與圖例
  const search = h('input', { class: 'input', placeholder: '在網絡中找人…', value: S.peopleTerm || '', oninput: () => {
    S.peopleTerm = search.value; highlight();
    const side = R.side.querySelector('.side-search input'); if (side && side !== search) side.value = search.value;
    drawPeopleList();
  } });
  const legend = h('div', { class: 'net-legend' });
  function drawLegend() {
    legend.replaceChildren(...circles.map((c) => h('button', {
      class: 'fchip' + ((NET.focus ?? S.circle) === c.id ? ' on' : ''), style: { '--c': c.color },
      onclick: () => { NET.focus = (NET.focus ?? S.circle) === c.id ? null : c.id; if (S.circle && NET.focus === null) { S.circle = null; renderRailCircles(); drawPeopleList(); } highlight(); drawLegend(); },
    }, c.name)));
  }
  drawLegend();
  const box = h('div', { class: 'net' },
    svg,
    h('div', { class: 'net-top' },
      iconBtn('back', () => { R.shell.classList.remove('in-chat'); }, '返回', 'back-btn'),
      h('div', { class: 'net-title' }, h('b', {}, '人脈網絡'), h('small', {}, `${ids.length} 人・${circles.length} 個圈子`)),
      h('div', { class: 'net-search' }, icon('search'), search)),
    legend,
    h('div', { class: 'net-tools' },
      h('button', { class: 'fchip' + (NET.showGroups ? ' on' : ''), title: '顯示同在某個群組的人之間的連線', onclick: () => { NET.showGroups = !NET.showGroups; graphRefresh(); } }, '┄ 共同群組'),
      iconBtn('zoomIn', () => { const r = svg.getBoundingClientRect(); zoomAt(r.left + r.width / 2, r.top + r.height / 2, 1.25); }, '放大'),
      iconBtn('zoomOut', () => { const r = svg.getBoundingClientRect(); zoomAt(r.left + r.width / 2, r.top + r.height / 2, 0.8); }, '縮小'),
      iconBtn('maximize', () => fitGraph(true), '全部顯示'),
      iconBtn('refresh', () => { NET.pos.clear(); graphRefresh(); requestAnimationFrame(() => fitGraph(false)); }, '重新排列')),
    ids.length ? h('div', { class: 'net-hint' }, '點人看人脈卡・點圈子聚焦・雙擊開聊・拖曳移動・滾輪縮放') : null,
    !ids.length ? h('div', { class: 'net-empty' }, h('div', { class: 'big' }, '人'), h('b', {}, '你的人脈網絡還是一顆種子'), h('p', {}, '加好友、建立圈子，網絡就會長出來。'),
      h('button', { class: 'btn primary', onclick: findPeopleModal }, '加好友')) : null);

  NET.sim = { svg, nodes, highlight, fit: null };
  NET.fitImpl = (animate) => {
    const r = svg.getBoundingClientRect();
    if (!r.width) return;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const n of nodes) { x0 = Math.min(x0, n.x - n.r - 40); y0 = Math.min(y0, n.y - n.r - 40); x1 = Math.max(x1, n.x + n.r + 40); y1 = Math.max(y1, n.y + n.r + 50); }
    const k = Math.min(1.4, Math.max(0.3, Math.min((r.width - 40) / (x1 - x0), (r.height - 170) / (y1 - y0))));
    const to = { k, x: r.width / 2 - ((x0 + x1) / 2) * k, y: (r.height + 40) / 2 - ((y0 + y1) / 2) * k };
    if (![to.k, to.x, to.y].every(Number.isFinite)) return;
    if (!animate) { NET.view = to; return applyView(); }
    const from = { ...NET.view }, t0 = performance.now();
    const step = (now) => {
      const p = Math.min(1, (now - t0) / 400), e = 1 - (1 - p) ** 3;
      NET.view = { k: from.k + (to.k - from.k) * e, x: from.x + (to.x - from.x) * e, y: from.y + (to.y - from.y) * e };
      applyView();
      if (p < 1 && svg.isConnected) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  };
  applyView();
  draw();
  highlight();
  raf = requestAnimationFrame(tick);
  setTimeout(() => svg.isConnected && fitGraph(true), 700);
  return box;
}
function fitGraph(animate) { NET.fitImpl?.(animate); }
