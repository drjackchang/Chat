'use strict';
/* ───────────── 活動：有日期、會自動收尾的群組聊天 ─────────────
 * 聊天列表上方切換「聊天｜活動」。活動就是帶有 chat.event 的群組，聊天畫面共用。
 * 結束 30 天後，伺服器（events.js）把對話和檔案打包到主揪的「我的筆記」，再移除活動。
 */
const EV_DAY = 86400e3;
const EV_ANSWERS = [['yes', '參加'], ['maybe', '不確定'], ['no', '不參加']];
const evEnded = (e) => e.canceled || e.endsAt <= Date.now();
const evDaysLeft = (e) => Math.max(1, Math.ceil((e.archiveAt - Date.now()) / EV_DAY));
const evIsHost = (c) => c.event?.hostId === S.me.id;
const evCount = (e, a) => Object.values(e.rsvp).filter((x) => x === a).length;
const evNeedsReply = (c) => c.event && !evEnded(c.event) && !c.event.rsvp[S.me.id];

function evDate(ms) {
  const d = new Date(ms), year = d.getFullYear() !== new Date().getFullYear();
  if (LANG === 'en') return d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', ...(year ? { year: 'numeric' } : {}) });
  return `${year ? d.getFullYear() + '/' : ''}${d.getMonth() + 1}/${d.getDate()}（${'日一二三四五六'[d.getDay()]}）`;
}
const evRange = (e) => sameDay(e.startsAt, e.endsAt) ? `${evDate(e.startsAt)} ${hm(e.startsAt)} – ${hm(e.endsAt)}` : `${evDate(e.startsAt)} ${hm(e.startsAt)} – ${evDate(e.endsAt)} ${hm(e.endsAt)}`;
function evState(e) {
  if (e.canceled) return t(`已取消・${evDaysLeft(e)} 天後封存`);
  if (e.endsAt <= Date.now()) return t(`已結束・${evDaysLeft(e)} 天後封存`);
  return e.startsAt <= Date.now() ? t('進行中') : '';
}

// ── 聊天列表上方的「聊天｜活動」
function renderListTabs() {
  if (!R.listTabs) return;
  const chats = [...S.chats.values()];
  const dot = (ev) => chats.some((c) => !!c.event === ev && ((c.unread && !c.muted) || evNeedsReply(c)));
  R.listTabs.replaceChildren(...[['chats', '聊天', false], ['events', '活動', true]].map(([k, label, ev]) =>
    h('button', { class: S.listTab === k ? 'on' : '', onclick: () => setListTab(k) }, h('span', {}, label), S.listTab !== k && dot(ev) ? h('i', { class: 'tab-dot', title: '有新內容' }) : null)));
}
function setListTab(k) {
  if (S.listTab === k) return;
  S.listTab = k;
  renderSide();
}
/** 打開聊天室時，左邊的列表切到它所在的那一邊（正在搜尋時不動，才不會清掉搜尋結果） */
function syncListTab(chat) {
  const k = chat.event ? 'events' : 'chats';
  if (S.listTab === k || R.sideSearch?.value.trim()) return;
  S.listTab = k;
  if (S.view === 'chats') renderSide();
}
function eventListItems(list) {
  const now = Date.now();
  const groups = [
    ['進行中', list.filter((c) => !evEnded(c.event) && c.event.startsAt <= now).sort((a, b) => a.event.endsAt - b.event.endsAt)],
    ['即將到來', list.filter((c) => !evEnded(c.event) && c.event.startsAt > now).sort((a, b) => a.event.startsAt - b.event.startsAt)],
    ['已結束', list.filter((c) => evEnded(c.event)).sort((a, b) => a.event.archiveAt - b.event.archiveAt)],
  ];
  return groups.flatMap(([label, cs]) => cs.length ? [h('div', { class: 'section-title' }, label), ...cs.map(eventItem)] : []);
}
function eventItem(c) {
  const e = c.event, d = new Date(e.startsAt), state = evState(e);
  return h('div', { class: 'chat-item event-item' + (c.id === S.active ? ' active' : '') + (evEnded(e) ? ' ended' : ''), onclick: () => openChat(c.id), oncontextmenu: (x) => { x.preventDefault(); chatItemMenu(c, x.clientX, x.clientY); } },
    h('div', { class: 'ev-date' }, h('small', {}, raw(LANG === 'en' ? d.toLocaleDateString('en-US', { month: 'short' }) : `${d.getMonth() + 1}月`)), h('b', {}, String(d.getDate()))),
    h('div', { class: 'mid' },
      h('div', { class: 'row' }, h('div', { class: 'name' }, raw(c.name)),
        c.locked ? h('span', { class: 'flag' }, icon('lock')) : null, c.muted ? h('span', { class: 'flag' }, icon('bellOff')) : null),
      h('div', { class: 'row' }, h('div', { class: 'preview' }, raw(c.locked ? t('已上鎖') : evEnded(e) ? state : [state, evRange(e), e.place].filter(Boolean).join('・'))),
        evNeedsReply(c) ? h('span', { class: 'ev-ask' }, '未回覆') : null,
        c.unread ? h('span', { class: 'unread' + (c.muted ? ' muted' : '') }, c.unread > 99 ? '99+' : c.unread) : null)));
}

// ── 聊天室上方的活動列
function renderEventBar() {
  if (!R.eventBar) return;
  const c = S.chats.get(S.active), e = c?.event;
  if (!e) return R.eventBar.replaceChildren();
  const sub = evState(e) || [e.place, t(`${evCount(e, 'yes')} 人參加`)].filter(Boolean).join('・');
  R.eventBar.replaceChildren(h('div', { class: 'event-bar' + (evEnded(e) ? ' ended' : ''), onclick: () => { if (!S.showInfo) toggleInfo(); } },
    icon('calendar'), h('div', { class: 't' }, h('b', {}, raw(evRange(e))), h('small', {}, raw(sub))),
    evNeedsReply(c) ? h('div', { class: 'ev-quick', onclick: (x) => x.stopPropagation() }, rsvpButtons(c)) : null));
}
const rsvpButtons = (c) => EV_ANSWERS.map(([a, label]) => h('button', { class: c.event.rsvp[S.me.id] === a ? 'on' : '', onclick: () => eventAction(c, 'rsvp', { answer: a }) }, label));
async function eventAction(c, what, body, done) {
  try {
    const r = await api('POST', `/api/events/${c.id}/${what}`, body || {});
    if (r.chat) { upsertChat(r.chat); refreshChat(c.id); }
    if (done) toast(done);
  } catch (e) { toast(e.message); }
}

// ── 聊天室資訊裡的活動區塊
function eventInfo(c) {
  const e = c.event, host = evIsHost(c), hostName = userOf(e.hostId).displayName;
  const row = (ic, ...kids) => h('div', { class: 'ev-row' }, icon(ic), h('div', {}, kids));
  const btn = (label, ic, fn) => h('button', { class: 'btn', onclick: fn }, icon(ic), h('span', {}, label));
  return h('div', { class: 'ev-info' },
    row('calendar', h('b', {}, raw(evRange(e))), e.canceled ? h('small', {}, '活動已取消') : null),
    e.place ? row('mapPin', h('a', { href: 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(e.place), target: '_blank', rel: 'noopener noreferrer' }, raw(e.place))) : null,
    row('users', h('span', {}, '主揪：'), raw(hostName), h('small', {}, `${evCount(e, 'yes')} 人參加・${evCount(e, 'maybe')} 人不確定・${evCount(e, 'no')} 人不參加`)),
    e.detail ? row('info', h('div', { class: 'ev-detail' }, raw(e.detail))) : null,
    evEnded(e) ? null : h('div', { class: 'seg ev-rsvp' }, rsvpButtons(c)),
    h('p', { class: 'ev-note' }, host ? `${evDate(e.archiveAt)} 自動封存：對話和檔案會存到你的「我的筆記」，活動會從大家的列表移除。` : `${evDate(e.archiveAt)} 自動封存：對話和檔案會存到主揪的筆記，活動會從列表移除。想保留的話，請先下載。`),
    h('div', { class: 'ev-btns' },
      btn('下載活動內容', 'download', () => exportEvent(c)),
      host && !e.canceled ? btn('編輯活動', 'edit', () => eventModal({ chat: c })) : null,
      host && evEnded(e) && e.canExtend ? btn('延長 30 天', 'refresh', () => eventAction(c, 'extend', null, '已延長 30 天')) : null,
      host ? btn('改成一般群組', 'group', async () => { if (await confirmBox('改成一般群組後，內容會一直保留，不會自動封存。確定嗎？')) eventAction(c, 'keep', null, '已改成一般群組'); }) : null,
      host && !evEnded(e) ? btn('取消活動', 'ban', async () => { if (await confirmBox('確定要取消活動嗎？會通知所有人，內容在 7 天後封存到你的筆記。')) eventAction(c, 'cancel'); }) : null,
      host && c.members.length === 1 ? btn('現在封存', 'lock', async () => { if (await confirmBox('現在就把內容存到你的筆記，並移除這個活動？')) eventAction(c, 'archive', null, '封存中，完成後會出現在你的筆記'); }) : null));
}
/** 成員列表裡顯示的回覆 */
function eventAnswer(c, uid) {
  if (!c.event) return null;
  const a = c.event.rsvp[uid];
  return h('span', { class: 'ev-tag ' + (a || 'none') }, a ? EV_ANSWERS.find((x) => x[0] === a)[1] : '未回覆');
}

// ── 下載活動內容：伺服器在背景打包，好了才出現下載按鈕
function exportEvent(c) {
  let stop = false;
  const body = h('div', { class: 'ev-export' }, h('p', {}, '正在打包對話、照片和檔案，內容多的話要等幾分鐘…'));
  modal('下載活動內容', body, [], () => { stop = true; });
  (async () => {
    while (!stop) {
      try {
        const r = await api('POST', `/api/events/${c.id}/export`, {});
        if (stop) return;
        if (r.state === 'ready') {
          body.replaceChildren(h('p', {}, '打包好了。解壓縮後打開「對話紀錄」，就能用瀏覽器看完整內容。'), h('p', { class: 'ev-note' }, '下載連結保留 1 天。'),
            h('button', { class: 'btn primary', onclick: () => downloadFile(r.attachment) }, icon('download'), h('span', {}, raw(`${t('下載')}（${fmtSize(r.attachment.size)}）`))));
          return;
        }
      } catch (e) { body.replaceChildren(h('p', {}, e.message)); return; }
      await new Promise((r) => setTimeout(r, 2000));
    }
  })();
}

/** 筆記裡的封存卡片 */
function eventFileCard(a) {
  const e = a.event;
  return h('a', { class: 'event-card', href: a.url, download: a.name },
    h('div', { class: 'ec-top' }, icon('calendar'), h('small', {}, e.canceled ? '活動封存（已取消）' : '活動封存')),
    h('b', {}, raw(e.name)), h('div', {}, raw(evRange(e))), e.place ? h('div', {}, raw(e.place)) : null,
    e.going?.length ? h('div', {}, '參加：', raw(e.going.join(LANG === 'en' ? ', ' : '、'))) : null,
    h('small', {}, `${e.messages} 則訊息・${e.files} 個檔案`),
    h('div', { class: 'ec-dl' }, icon('download'), h('span', {}, raw(`${t('下載')}（${fmtSize(a.size)}）`))));
}

// ── 建立／編輯
const evLocal = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${hm(ms)}`; };
function eventModal({ chat, group } = {}) {
  const e = chat?.event;
  const tomorrow = new Date(); tomorrow.setDate(tomorrow.getDate() + 1); tomorrow.setHours(19, 0, 0, 0);
  const s0 = e?.startsAt || +tomorrow, e0 = e?.endsAt || s0 + 2 * 3600e3;
  const name = h('input', { class: 'input', placeholder: '例如：跨年烤肉', maxlength: 40, value: chat?.name || '' });
  const from = h('input', { class: 'input', type: 'datetime-local', value: evLocal(s0) });
  const to = h('input', { class: 'input', type: 'datetime-local', value: evLocal(e0) });
  const place = h('input', { class: 'input', placeholder: '地點（可以不填）', maxlength: 100, value: e?.place || '' });
  const detail = h('textarea', { class: 'input', rows: 3, placeholder: '要帶的東西、集合方式…（可以不填）', maxlength: 1000 });
  detail.value = e?.detail || '';
  // 改開始時間時，結束時間跟著移動，活動長度不變
  let prev = s0;
  from.addEventListener('change', () => {
    const s = +new Date(from.value), x = +new Date(to.value);
    if (!s) return;
    if (x) to.value = evLocal(s + Math.max(x - prev, 15 * 60e3));
    prev = s;
  });
  const field = (label, el) => h('label', { class: 'field' }, h('span', {}, label), el);
  const picker = chat ? null : eventPicker(group);
  const save = async () => {
    const startsAt = +new Date(from.value), endsAt = +new Date(to.value);
    if (!name.value.trim()) throw new Error('請輸入活動名稱');
    if (!startsAt || !endsAt) throw new Error('請選擇活動日期和時間');
    if (endsAt <= startsAt) throw new Error('結束時間要晚於開始時間');
    const body = { name: name.value, place: place.value, detail: detail.value, tz: Intl.DateTimeFormat().resolvedOptions().timeZone };
    // 輸入框只到分鐘，沒動過就送原本的值，才不會被當成改期
    if (!chat || from.value !== evLocal(s0) || to.value !== evLocal(e0)) Object.assign(body, { startsAt, endsAt });
    if (chat) { const r = await api('PATCH', `/api/events/${chat.id}`, body); upsertChat(r.chat); refreshChat(chat.id); return; }
    const r = await api('POST', '/api/events', { ...body, memberIds: [...picker.chosen] });
    upsertChat(r.chat); S.listTab = 'events'; S.view = 'chats'; renderRail(); renderSide(); openChat(r.chat.id);
  };
  modal(chat ? '編輯活動' : '建立活動', [
    field('活動名稱', name), h('div', { class: 'ev-times' }, field('開始', from), field('結束', to)), field('地點', place), field('說明', detail),
    picker ? [h('div', { class: 'ev-pick-title' }, '邀請誰'), picker.el] : null,
    h('p', { class: 'ev-note' }, chat ? '改時間會通知所有人，封存時間也會跟著改。' : '活動結束 30 天後自動封存：對話和檔案會存到主揪的「我的筆記」，活動會從大家的列表移除。'),
  ], [{ label: '取消' }, { label: chat ? '儲存' : '建立', primary: true, onClick: save }], null, 'event-modal');
  if (!chat && matchMedia('(pointer: fine)').matches) name.focus();
}
/** 邀請名單：好友加上同群組的人；點群組或圈子可以一次選整組 */
function eventPicker(group) {
  const groups = [...S.chats.values()].filter((c) => c.type === 'group' && !c.event);
  const ids = new Set(S.friends.map((f) => f.id));
  for (const g of groups) for (const m of g.members) ids.add(m.id);
  ids.delete(S.me.id);
  const people = [...ids].filter((id) => !isBlocked(id)).map(userOf);
  const can = new Set(people.map((u) => u.id));
  const chosen = new Set((group?.members || []).map((m) => m.id).filter((id) => can.has(id)));
  const sets = [...groups.map((g) => [g.name, g.members.map((m) => m.id)]), ...S.circles.map((c) => [c.name, c.memberIds])]
    .map(([n, m]) => [n, m.filter((id) => can.has(id))]).filter(([, m]) => m.length);
  const find = h('input', { class: 'input', placeholder: '搜尋名字' });
  const chips = h('div', { class: 'ev-chips' }), list = h('div', { class: 'pick-list' });
  const drawChips = () => {
    chips.replaceChildren(...sets.map(([n, m]) => {
      const all = m.every((id) => chosen.has(id));
      return h('button', { type: 'button', class: 'fchip' + (all ? ' on' : ''), onclick: () => { m.forEach((id) => all ? chosen.delete(id) : chosen.add(id)); draw(); } }, raw(n));
    }));
  };
  const draw = () => {
    drawChips();
    const q = find.value.trim().toLowerCase();
    const shown = people.filter((u) => !q || personMatch(u.id, q).ok);
    list.replaceChildren(...(shown.length ? shown.map((u) => h('label', { class: 'pick-item' },
      h('input', { type: 'checkbox', checked: chosen.has(u.id), onchange: (x) => { x.target.checked ? chosen.add(u.id) : chosen.delete(u.id); drawChips(); } }),
      avatar(u.avatar, u.displayName, u.id, 36), h('span', { class: 'n' }, raw(u.displayName)))) : [h('div', { class: 'empty' }, people.length ? '找不到這個人' : '還沒有可以邀請的人，請先加好友')]));
  };
  find.addEventListener('input', draw);
  draw();
  return { el: [sets.length ? chips : null, find, list], chosen };
}
