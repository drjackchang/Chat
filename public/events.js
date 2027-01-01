'use strict';
/* ───────────── 活動與專案：會自動收尾的群組聊天 ─────────────
 * 聊天列表上方切換「聊天｜活動與專案」。活動（有日期，可以先投票）和專案（按「結案」才收尾）都是帶有 chat.event 的群組，聊天畫面共用。
 * 結束 30 天後，伺服器（events.js）把對話和檔案打包到主揪的「我的筆記」，再移除活動。
 */
const EV_DAY = 86400e3;
const EV_ANSWERS = [['yes', '參加'], ['maybe', '不確定'], ['no', '不參加']];
const evProject = (e) => e.kind === 'project';
const evEnded = (e) => e.canceled || e.done || (!evProject(e) && !!e.startsAt && e.endsAt <= Date.now());
const evDaysLeft = (e) => Math.max(1, Math.ceil((e.archiveAt - Date.now()) / EV_DAY));
const evIsHost = (c) => c.event?.hostId === S.me.id;
const evCanManage = (c) => evIsHost(c) || c.event.hosts.includes(S.me.id);
const evCount = (e, a) => Object.values(e.rsvp).filter((x) => x === a).length;
const evNeedsReply = (c) => c.event && !evEnded(c.event) && !evProject(c.event) && (c.event.poll ? !c.event.poll.voters.includes(S.me.id) : !c.event.rsvp[S.me.id]);

function evDate(ms) {
  const d = new Date(ms), year = d.getFullYear() !== new Date().getFullYear();
  if (LANG === 'en') return d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', ...(year ? { year: 'numeric' } : {}) });
  return `${year ? d.getFullYear() + '/' : ''}${d.getMonth() + 1}/${d.getDate()}（${'日一二三四五六'[d.getDay()]}）`;
}
// 幣別：符號、小數位數（和伺服器的 CURRENCIES 一致）；金額是最小單位的整數
const EV_CUR = { TWD: ['NT$', 0], USD: ['US$', 2], JPY: ['¥', 0], KRW: ['₩', 0], CNY: ['CN¥', 2], HKD: ['HK$', 2], EUR: ['€', 2], THB: ['฿', 2], SGD: ['S$', 2], GBP: ['£', 2] };
const evMoney = (n, cur) => { const [sym, d] = EV_CUR[cur] || EV_CUR.TWD; return `${n < 0 ? '-' : ''}${sym}${(Math.abs(n) / 10 ** d).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d })}`; };
const evJoinable = (e) => !evEnded(e);
const evRange = (e) => evProject(e) ? t(e.endsAt ? `截止 ${evDate(e.endsAt)}` : '沒有截止日') : !e.startsAt ? t('日期未定') : sameDay(e.startsAt, e.endsAt) ? `${evDate(e.startsAt)} ${hm(e.startsAt)} – ${hm(e.endsAt)}` : `${evDate(e.startsAt)} ${hm(e.startsAt)} – ${evDate(e.endsAt)} ${hm(e.endsAt)}`;
function evState(e) {
  if (e.canceled) return t(`已取消・${evDaysLeft(e)} 天後封存`);
  if (e.done) return t(`已結案・${evDaysLeft(e)} 天後封存`);
  if (evProject(e)) return '';
  if (!e.startsAt) return t('日期投票中');
  if (e.endsAt <= Date.now()) return t(`已結束・${evDaysLeft(e)} 天後封存`);
  return e.startsAt <= Date.now() ? t('進行中') : '';
}

// ── 聊天列表上方的「聊天｜活動與專案」
function renderListTabs() {
  if (!R.listTabs) return;
  const chats = [...S.chats.values()];
  const dot = (ev) => chats.some((c) => !!c.event === ev && ((c.unread && !c.muted) || evNeedsReply(c)));
  R.listTabs.replaceChildren(...[['chats', '聊天', false], ['events', '活動與專案', true]].map(([k, label, ev]) =>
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
  const ev = list.filter((c) => !evProject(c.event) && !evEnded(c.event));
  const groups = [
    ['進行中', ev.filter((c) => c.event.startsAt && c.event.startsAt <= now).sort((a, b) => a.event.endsAt - b.event.endsAt)],
    ['即將到來', ev.filter((c) => c.event.startsAt > now).sort((a, b) => a.event.startsAt - b.event.startsAt)],
    ['日期未定', ev.filter((c) => !c.event.startsAt)],
    ['專案', list.filter((c) => evProject(c.event) && !evEnded(c.event)).sort((a, b) => (a.event.endsAt || Infinity) - (b.event.endsAt || Infinity) || b.createdAt - a.createdAt)],
    ['已結束', list.filter((c) => evEnded(c.event)).sort((a, b) => a.event.archiveAt - b.event.archiveAt)],
  ];
  const series = evSeries();
  return [...groups.flatMap(([label, cs]) => cs.length ? [h('div', { class: 'section-title' }, label), ...cs.map(eventItem)] : []),
    ...(series.length ? [h('div', { class: 'section-title' }, '每年重複'), ...series.map(seriesItem)] : [])];
}
// ── 每年重複：這次結束後，下一次先排在這裡，開始前 30 天自動建立
function evSeries() {
  if (!S.evSeries && !S.evSeriesBusy) loadSeries();
  return S.evSeries || [];
}
async function loadSeries() {
  S.evSeriesBusy = true;
  try { setSeries((await api('GET', '/api/event-series')).series); } catch { S.evSeries ||= []; } finally { S.evSeriesBusy = false; }
}
function setSeries(list) { S.evSeries = list; if (S.listTab === 'events') renderChatList(); }
function seriesItem(r) {
  const d = new Date(r.startsAt);
  return h('div', { class: 'chat-item event-item ended', onclick: () => seriesModal(r) },
    h('div', { class: 'ev-date' }, h('small', {}, raw(LANG === 'en' ? d.toLocaleDateString('en-US', { month: 'short' }) : `${d.getMonth() + 1}月`)), h('b', {}, String(d.getDate()))),
    h('div', { class: 'mid' }, h('div', { class: 'row' }, h('div', { class: 'name' }, raw(r.name))), h('div', { class: 'row' }, h('div', { class: 'preview' }, `下次 ${evDate(r.startsAt)}`))));
}
function seriesModal(r) {
  const close = modal('每年重複', h('div', { class: 'ev-export' }, h('p', {}, h('b', {}, raw(r.name))), h('p', {}, `下次：${evRange({ kind: 'event', startsAt: r.startsAt, endsAt: r.endsAt })}`),
    h('p', { class: 'ev-note' }, `${evDate(r.createAt)} 會自動建立，並邀請上次的 ${r.people} 位成員（包含你）。建立之後可以再改時間和地點。`),
    h('div', { class: 'ev-btns' },
      h('button', { class: 'btn', onclick: async () => { if (!(await confirmBox('現在就建立下一次的活動，並通知大家？'))) return; try { const x = await api('POST', `/api/event-series/${r.id}/create`); close(); setSeries(x.series); evOpen(x.chat); } catch (e) { toast(e.message); } } }, '現在就建立'),
      h('button', { class: 'btn danger', onclick: async () => { if (!(await confirmBox('停止重複後，明年不會自動建立。確定嗎？'))) return; try { const x = await api('DELETE', `/api/event-series/${r.id}`); close(); setSeries(x.series); toast('已停止每年重複'); } catch (e) { toast(e.message); } } }, '停止重複'))));
}
function eventItem(c) {
  const e = c.event, at = evProject(e) ? e.endsAt : e.startsAt, d = new Date(at), state = evState(e);
  return h('div', { class: 'chat-item event-item' + (c.id === S.active ? ' active' : '') + (evEnded(e) ? ' ended' : ''), onclick: () => openChat(c.id), oncontextmenu: (x) => { x.preventDefault(); chatItemMenu(c, x.clientX, x.clientY); } },
    !at ? h('div', { class: 'ev-date' }, icon(evProject(e) ? 'tasks' : 'calendar')) : h('div', { class: 'ev-date' }, h('small', {}, raw(LANG === 'en' ? d.toLocaleDateString('en-US', { month: 'short' }) : `${d.getMonth() + 1}月`)), h('b', {}, String(d.getDate()))),
    h('div', { class: 'mid' },
      h('div', { class: 'row' }, h('div', { class: 'name' }, raw(c.name)),
        c.locked ? h('span', { class: 'flag' }, icon('lock')) : null, c.muted ? h('span', { class: 'flag' }, icon('bellOff')) : null),
      h('div', { class: 'row' }, h('div', { class: 'preview' }, raw(c.locked ? t('已上鎖') : evEnded(e) ? state : (evProject(e) ? [evRange(e), evTaskCount(e)] : e.startsAt ? [state, evRange(e), e.place] : [state, e.place]).filter(Boolean).join('・'))),
        evNeedsReply(c) ? h('span', { class: 'ev-ask' }, e.poll ? '未投票' : '未回覆') : null,
        c.unread ? h('span', { class: 'unread' + (c.muted ? ' muted' : '') }, c.unread > 99 ? '99+' : c.unread) : null)));
}

// ── 聊天室上方的活動列
function renderEventBar() {
  if (!R.eventBar) return;
  const c = S.chats.get(S.active), e = c?.event;
  if (!e) return R.eventBar.replaceChildren();
  const voting = e.poll && !e.canceled ? t(`${e.poll.voters.length}/${c.members.length} 人已投票`) : '';
  const sub = evEnded(e) || evState(e) === t('進行中') ? evState(e) : [...(evProject(e) ? [] : e.startsAt ? [e.place, t(`${evCount(e, 'yes')} 人參加`)] : []), voting, evTaskCount(e)].filter(Boolean).join('・');
  R.eventBar.replaceChildren(h('div', { class: 'event-bar' + (evEnded(e) ? ' ended' : ''), onclick: () => { if (!S.showInfo) toggleInfo(); } },
    icon(evProject(e) ? 'tasks' : 'calendar'), h('div', { class: 't' }, h('b', {}, raw(!evProject(e) && !e.startsAt ? t('投票選日期') : evRange(e))), sub ? h('small', {}, raw(sub)) : null),
    evNeedsReply(c) && e.poll ? h('div', { class: 'ev-quick' }, h('button', {}, '去投票')) :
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
  const e = c.event, host = evIsHost(c), manage = evCanManage(c), project = evProject(e), names = [e.hostId, ...e.hosts].map((id) => userOf(id).displayName).join(LANG === 'en' ? ', ' : '、');
  const row = (ic, ...kids) => h('div', { class: 'ev-row' }, icon(ic), h('div', {}, kids));
  const btn = (label, ic, fn) => h('button', { class: 'btn', onclick: fn }, icon(ic), h('span', {}, label));
  return h('div', { class: 'ev-info', 'data-chat': c.id, 'data-sig': evSig(c) },
    row(project ? 'tasks' : 'calendar', h('b', {}, raw(evRange(e))), e.canceled ? h('small', {}, '活動已取消') : e.done ? h('small', {}, '專案已結案') : e.repeat ? h('small', {}, '每年重複') : null),
    e.place ? row('mapPin', h('a', { href: 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(e.place), target: '_blank', rel: 'noopener noreferrer' }, raw(e.place))) : null,
    row('users', h('span', {}, '主揪：'), raw(names), project || !e.startsAt ? null : h('small', {}, `${evCount(e, 'yes')} 人參加・${evCount(e, 'maybe')} 人不確定・${evCount(e, 'no')} 人不參加`)),
    e.detail ? row('info', h('div', { class: 'ev-detail' }, raw(e.detail))) : null,
    evEnded(e) || project || !e.startsAt ? null : h('div', { class: 'seg ev-rsvp' }, rsvpButtons(c)),
    evPollSection(c), evTaskSection(c), evBillSection(c),
    h('p', { class: 'ev-note' }, !e.archiveAt ? (host ? '專案進行中，內容會一直保留。按「結案」30 天後才會封存到你的筆記。' : '專案進行中，內容會一直保留。主揪結案 30 天後才會封存。') : host ? `${evDate(e.archiveAt)} 自動封存：對話和檔案會存到你的「我的筆記」，並從大家的列表移除。` : `${evDate(e.archiveAt)} 自動封存：對話和檔案會存到主揪的筆記，並從列表移除。想保留的話，請先下載。`),
    h('div', { class: 'ev-btns' },
      !evEnded(e) && (project ? e.endsAt : e.startsAt) ? btn('加到行事曆', 'calendar', () => calendarModal(c)) : null,
      manage && evJoinable(e) ? btn('QR code 邀請', 'qr', () => eventQrModal(c)) : null,
      btn('下載內容', 'download', () => exportEvent(c)),
      manage && evActive(e) ? btn('編輯', 'edit', () => eventModal({ chat: c })) : null,
      manage && !project && e.startsAt && !e.poll && !evEnded(e) ? btn('投票改日期', 'hash', () => pollModal(c)) : null,
      host ? btn('主揪設定', 'users', () => hostsModal(c)) : null,
      host && project && !e.done ? btn('結案', 'check', async () => { if (await confirmBox('確定要結案嗎？會通知所有人，內容在 30 天後封存到你的筆記。')) eventAction(c, 'finish'); }) : null,
      host && e.done ? btn('重新打開專案', 'refresh', () => eventAction(c, 'reopen')) : null,
      manage && evEnded(e) && e.canExtend ? btn('延長 30 天', 'refresh', () => eventAction(c, 'extend', null, '已延長 30 天')) : null,
      host ? btn('改成一般群組', 'group', async () => { if (await confirmBox(e.tasks.length || e.bill.count || e.poll || e.repeat ? '改成一般群組後，對話和檔案會一直保留，但投票、分工、分帳和每年重複會移除。需要的話請先下載內容。確定嗎？' : '改成一般群組後，內容會一直保留，不會自動封存。確定嗎？')) eventAction(c, 'keep', null, '已改成一般群組'); }) : null,
      host && !project && !evEnded(e) ? btn('取消活動', 'ban', async () => { if (await confirmBox(e.repeat ? '確定要取消活動嗎？會通知所有人，也會停止每年重複。內容在 7 天後封存到你的筆記。' : '確定要取消活動嗎？會通知所有人，內容在 7 天後封存到你的筆記。')) eventAction(c, 'cancel'); }) : null,
      host && c.members.length === 1 ? btn('現在封存', 'lock', async () => { if (await confirmBox('現在就把內容存到你的筆記，並從列表移除？')) eventAction(c, 'archive', null, '封存中，完成後會出現在你的筆記'); }) : null));
}
/** 成員列表裡顯示的回覆 */
function eventAnswer(c, uid) {
  if (!c.event) return null;
  const e = c.event, role = uid === e.hostId ? '主揪' : e.hosts.includes(uid) ? '共同主揪' : null;
  if (evProject(e)) return role ? h('span', { class: 'ev-tag' }, role) : null;
  if (!e.startsAt && e.poll) return e.poll.voters.includes(uid) ? h('span', { class: 'ev-tag yes' }, '已投票') : h('span', { class: 'ev-tag' }, '未投票');
  const a = e.rsvp[uid];
  return h('span', { class: 'ev-tag ' + (a || 'none') }, a ? EV_ANSWERS.find((x) => x[0] === a)[1] : '未回覆');
}

// ── 下載活動內容：伺服器在背景打包，好了才出現下載按鈕
function exportEvent(c) {
  let stop = false;
  const body = h('div', { class: 'ev-export' }, h('p', {}, '正在打包對話、照片和檔案，內容多的話要等幾分鐘…'));
  modal('下載內容', body, [], () => { stop = true; });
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
    h('div', { class: 'ec-top' }, icon('calendar'), h('small', {}, evProject(e) ? '專案封存' : e.canceled ? '活動封存（已取消）' : '活動封存')),
    h('b', {}, raw(e.name)), h('div', {}, raw(evRange(e))), e.place ? h('div', {}, raw(e.place)) : null,
    e.going?.length ? h('div', {}, evProject(e) ? '成員：' : '參加：', raw(e.going.join(LANG === 'en' ? ', ' : '、'))) : null,
    h('small', {}, `${e.messages} 則訊息・${e.files} 個檔案`),
    h('div', { class: 'ec-dl' }, icon('download'), h('span', {}, raw(`${t('下載')}（${fmtSize(a.size)}）`))));
}

// ── 建立／編輯
const evLocal = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${hm(ms)}`; };
const evDay = (ms) => ms ? evLocal(ms).slice(0, 10) : '';
/** 日期欄位代表「那天結束前」 */
const evDayEnd = (v) => v ? +new Date(`${v}T23:59:00`) : null;
const evField = (label, el) => h('label', { class: 'field' }, h('span', {}, label), el);
const evTz = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
/** 一組開始／結束欄位。改開始時間時，結束時間跟著移動，長度不變 */
function evTimes(s0, e0) {
  const from = h('input', { class: 'input', type: 'datetime-local', value: evLocal(s0) });
  const to = h('input', { class: 'input', type: 'datetime-local', value: evLocal(e0) });
  let prev = s0;
  from.addEventListener('change', () => {
    const s = +new Date(from.value), x = +new Date(to.value);
    if (!s) return;
    if (x) to.value = evLocal(s + Math.max(x - prev, 15 * 60e3));
    prev = s;
  });
  return {
    el: h('div', { class: 'ev-times' }, evField('開始', from), evField('結束', to)),
    // 輸入框只到分鐘，沒動過就送原本的值，才不會被當成改期
    get changed() { return from.value !== evLocal(s0) || to.value !== evLocal(e0); },
    get value() {
      const startsAt = from.value === evLocal(s0) ? s0 : +new Date(from.value), endsAt = to.value === evLocal(e0) ? e0 : +new Date(to.value);
      if (!startsAt || !endsAt) throw new Error('請選擇活動日期和時間');
      if (endsAt <= startsAt) throw new Error('結束時間要晚於開始時間');
      return { startsAt, endsAt };
    },
  };
}
/** 投票用的日期選項，可以增減 */
function evOptions(initial) {
  let rows = [];
  const box = h('div');
  const add = h('button', { class: 'btn small', type: 'button', onclick: () => {
    let last; try { last = rows.at(-1).value; } catch { last = initial.at(-1); }
    rows.push(evTimes(last.startsAt + EV_DAY, last.endsAt + EV_DAY)); draw();
  } }, '＋ 加一個日期');
  const draw = () => {
    box.replaceChildren(...rows.map((r, i) => h('div', { class: 'ev-opt-edit' },
      h('div', { class: 'ev-opt-head' }, h('b', {}, `選項 ${i + 1}`), rows.length > 2 ? iconBtn('x', () => { rows = rows.filter((x) => x !== r); draw(); }, '刪除這個日期') : null), r.el)));
    add.classList.toggle('hidden', rows.length >= 10);
  };
  rows = initial.map((o) => evTimes(o.startsAt, o.endsAt));
  draw();
  return { el: h('div', {}, box, add), get value() { return rows.map((r) => r.value); } };
}
function evSeg(items, value, onPick) {
  const el = h('div', { class: 'seg ev-seg' });
  const draw = (v) => el.replaceChildren(...items.map(([k, label]) => h('button', { type: 'button', class: v === k ? 'on' : '', onclick: () => { draw(k); onPick(k); } }, label)));
  draw(value);
  return el;
}
function evTomorrow() {
  const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(19, 0, 0, 0);
  return { startsAt: +d, endsAt: +d + 2 * 3600e3 };
}
function eventModal({ chat, group } = {}) {
  const e = chat?.event, first = evTomorrow();
  let kind = e?.kind || 'event', mode = 'fixed';
  const name = h('input', { class: 'input', maxlength: 40, value: chat?.name || '' });
  const place = h('input', { class: 'input', placeholder: '地點（可以不填）', maxlength: 100, value: e?.place || '' });
  const detail = h('textarea', { class: 'input', rows: 3, maxlength: 1000 });
  detail.value = e?.detail || '';
  const due = h('input', { class: 'input', type: 'date', value: evDay(e?.kind === 'project' ? e.endsAt : 0) });
  const times = evTimes(e?.startsAt || first.startsAt, e?.startsAt ? e.endsAt : first.endsAt);
  const options = evOptions([first, { startsAt: first.startsAt + EV_DAY, endsAt: first.endsAt + EV_DAY }]);
  const repeat = h('input', { type: 'checkbox', checked: !!e?.repeat });
  const repeatRow = h('label', { class: 'ev-check' }, repeat, h('div', {}, h('span', {}, '每年重複'), h('small', {}, '例如生日、忘年會。下次開始前 30 天自動建立，並邀請同一群人。')));
  const undecided = !!e && e.kind === 'event' && !e.startsAt;
  const picker = chat ? null : eventPicker(group);
  const when = h('div'), placeField = evField('地點', place), note = h('p', { class: 'ev-note' });
  const modeSeg = evSeg([['fixed', '日期已決定'], ['poll', '投票選日期']], mode, (v) => { mode = v; draw(); });
  const draw = () => {
    const project = kind === 'project';
    name.placeholder = t(project ? '例如：官網改版' : '例如：跨年烤肉');
    detail.placeholder = t(project ? '目標、分工方式…（可以不填）' : '要帶的東西、集合方式…（可以不填）');
    placeField.classList.toggle('hidden', project);
    when.replaceChildren(...(project ? [evField('截止日（可以不填）', due)] : undecided ? [] : chat ? [times.el, repeatRow] : [modeSeg, ...(mode === 'poll' ? [options.el] : [times.el, repeatRow])]));
    note.textContent = t(project ? (chat ? '改截止日會通知所有人。' : '專案不會自動結束。按「結案」30 天後才封存：對話和檔案存到主揪的「我的筆記」，並從大家的列表移除。')
      : undecided ? '日期請在活動資訊的投票裡決定。' : chat ? '改時間會通知所有人，封存時間也會跟著改。' : '活動結束 30 天後自動封存：對話和檔案會存到主揪的「我的筆記」，活動會從大家的列表移除。');
  };
  draw();
  const save = async () => {
    if (!name.value.trim()) throw new Error('請輸入名稱');
    const project = kind === 'project';
    const body = { name: name.value, detail: detail.value, tz: evTz() };
    if (!project) body.place = place.value;
    if (project) { if (!chat || due.value !== evDay(e.endsAt)) body.endsAt = evDayEnd(due.value); }
    else if (!chat && mode === 'poll') body.options = options.value;
    else if (!undecided && (!chat || times.changed)) Object.assign(body, times.value);
    if (!project && !undecided && (chat ? repeat.checked !== !!e.repeat : mode === 'fixed' && repeat.checked)) body.repeat = repeat.checked;
    if (chat) { const r = await api('PATCH', `/api/events/${chat.id}`, body); upsertChat(r.chat); refreshChat(chat.id); return; }
    const r = await api('POST', '/api/events', { ...body, kind, memberIds: [...picker.chosen] });
    evOpen(r.chat);
  };
  const close = modal(chat ? (kind === 'project' ? '編輯專案' : '編輯活動') : '建立活動或專案', [
    chat || group ? null : h('button', { class: 'btn ev-scan', onclick: () => { close(); scanQrModal(); } }, icon('scan'), h('span', {}, '別人已經建立了？掃 QR code 加入')),
    chat ? null : evSeg([['event', '活動'], ['project', '專案']], kind, (v) => { kind = v; draw(); }),
    evField('名稱', name), when, placeField, evField('說明', detail),
    picker ? [h('div', { class: 'ev-pick-title' }, '邀請誰'), picker.el] : null, note,
  ], [{ label: '取消' }, { label: chat ? '儲存' : '建立', primary: true, onClick: save }], null, 'event-modal');
  if (!chat && matchMedia('(pointer: fine)').matches) name.focus();
}
function evOpen(chat) {
  upsertChat(chat); S.listTab = 'events'; S.view = 'chats'; renderRail(); renderSide(); openChat(chat.id);
}

// ── 群組、舊的「專案」圈子 → 專案
function groupEventMenu(chat, ev) {
  const can = chat.createdBy === S.me.id || !chat.members.some((m) => m.id === chat.createdBy);
  if (!can) return eventModal({ group: chat });
  const r = ev.currentTarget.getBoundingClientRect();
  showMenu(r.left, r.bottom + 4, [
    menuItem('用這群人辦活動', 'calendar', () => eventModal({ group: chat })),
    menuItem('把群組改成專案', 'tasks', async () => {
      if (!(await confirmBox('把這個群組改成專案？對話和檔案都會留著，所有成員會在「活動與專案」看到它。之後可以再改回一般群組。'))) return;
      try { evOpen((await api('POST', `/api/chats/${chat.id}/project`)).chat); } catch (e) { toast(e.message); }
    }),
  ]);
}
async function circleToProject(c) {
  if (!(await confirmBox(`把「${c.name}」搬到「活動與專案」？${c.chatId ? '原本的群組聊天會變成專案，對話和檔案都會留著。' : '會用圈子的成員建立專案，並通知他們。'}`))) return;
  try {
    const r = await api('POST', `/api/circles/${c.id}/project`);
    c.kind = 'social'; c.chatId = r.chat.id;
    evOpen(r.chat);
    toast('已搬到「活動與專案」，圈子還在「交友圈」');
  } catch (e) { toast(e.message); }
}

// ── 投票選日期
function evPollSection(c) {
  const e = c.event, p = e.poll;
  if (!p) return null;
  const mine = (o) => o.votes.includes(S.me.id), voted = p.voters.includes(S.me.id), best = Math.max(...p.options.map((o) => o.votes.length));
  const vote = (ids) => {
    for (const o of p.options) o.votes = [...o.votes.filter((x) => x !== S.me.id), ...(ids.includes(o.id) ? [S.me.id] : [])];
    if (!voted) p.voters.push(S.me.id);
    refreshChat(c.id);
    eventAction(c, 'vote', { optionIds: ids });
  };
  return h('div', { class: 'ev-box' },
    h('div', { class: 'ev-box-head' }, h('b', {}, '投票選日期'), h('small', {}, `${p.voters.length}/${c.members.length} 人已投票`)),
    e.canceled ? null : h('p', { class: 'ev-note' }, '勾選你可以的日期，可以選很多個。'),
    p.options.map((o) => h('div', { class: 'ev-opt' },
      h('label', {}, h('input', { type: 'checkbox', checked: mine(o), disabled: e.canceled, onchange: (x) => vote(p.options.filter((y) => y === o ? x.target.checked : mine(y)).map((y) => y.id)) }),
        h('div', {}, h('b', {}, raw(evRange({ kind: 'event', startsAt: o.startsAt, endsAt: o.endsAt }))),
          h('small', { class: best && o.votes.length === best ? 'best' : '' }, o.votes.length ? [`${o.votes.length} 人可以`, raw('・' + o.votes.map((id) => userOf(id).displayName).join(LANG === 'en' ? ', ' : '、'))] : '還沒有人選'))),
      evCanManage(c) && !e.canceled && o.endsAt > Date.now() ? h('button', { class: 'btn small', onclick: async () => {
        if (await confirmBox('決定這個日期？會結束投票並通知所有人。選了這天的人會直接列為參加。')) eventAction(c, 'pick', { optionId: o.id });
      } }, '決定') : null)),
    e.canceled ? null : h('div', { class: 'ev-btns' },
      h('button', { class: 'btn small' + (voted && !p.options.some(mine) ? ' on' : ''), onclick: () => vote([]) }, '都不行'),
      evCanManage(c) ? h('button', { class: 'btn small', onclick: () => pollModal(c) }, '修改選項') : null,
      evCanManage(c) && e.startsAt ? h('button', { class: 'btn small', onclick: async () => {
        try { const r = await api('DELETE', `/api/events/${c.id}/poll`); upsertChat(r.chat); refreshChat(c.id); } catch (x) { toast(x.message); }
      } }, '結束投票，維持原日期') : null));
}
function pollModal(c) {
  const e = c.event, first = e.startsAt ? { startsAt: e.startsAt, endsAt: e.endsAt } : evTomorrow();
  const options = evOptions(e.poll?.options || [first, { startsAt: first.startsAt + EV_DAY, endsAt: first.endsAt + EV_DAY }]);
  modal(e.poll ? '修改日期選項' : '投票選日期', [options.el, h('p', { class: 'ev-note' }, e.poll ? '沒有更動的選項會保留票數。加了新日期會請大家再投一次。' : '決定之前，原本的日期不變。')], [{ label: '取消' }, { label: e.poll ? '儲存' : '開始投票', primary: true, onClick: async () => {
    const r = await api('POST', `/api/events/${c.id}/poll`, { options: options.value });
    upsertChat(r.chat); refreshChat(c.id);
  } }], null, 'event-modal');
}

// ── 分工清單
const evActive = (e) => !e.canceled && !e.done;
function evTaskRows(c) {
  const e = c.event, open = evActive(e), today = new Date().setHours(0, 0, 0, 0);
  const sorted = [...e.tasks].sort((a, b) => a.done - b.done || (a.dueAt || Infinity) - (b.dueAt || Infinity) || a.id - b.id);
  return sorted.map((k) => h('div', { class: 'ev-task' + (k.done ? ' done' : '') },
    h('input', { type: 'checkbox', checked: k.done, disabled: !open, 'aria-label': k.text, onchange: (x) => taskCall(c, 'PATCH', k.id, { done: x.target.checked }) }),
    h('div', { class: 't', onclick: () => open && taskModal(c, k) }, h('span', {}, raw(k.text)),
      k.assigneeId || k.dueAt ? h('small', {}, k.assigneeId ? raw(userOf(k.assigneeId).displayName) : null, k.assigneeId && k.dueAt ? '・' : null,
        k.dueAt ? h('span', { class: !k.done && k.dueAt < today ? 'late' : '' }, `${evDate(k.dueAt)} 前`) : null) : null),
    open && !k.done && !k.assigneeId ? h('button', { class: 'btn small', onclick: () => taskCall(c, 'PATCH', k.id, { assigneeId: S.me.id }) }, '我來') : null));
}
async function taskCall(c, method, id, body) {
  try { const r = await api(method, `/api/events/${c.id}/tasks${id ? '/' + id : ''}`, body); upsertChat(r.chat); refreshChat(c.id); return true; }
  catch (e) { toast(e.message); refreshChat(c.id); return false; }
}
function evTaskSection(c) {
  const e = c.event;
  if (!evActive(e) && !e.tasks.length) return null;
  const drafts = (S.taskDrafts ||= {});
  const input = h('input', { class: 'input', placeholder: '新增要做的事', maxlength: 200, value: drafts[c.id] || '', oninput: () => { drafts[c.id] = input.value; },
    onkeydown: (x) => { if (x.key === 'Enter' && !x.isComposing) { x.preventDefault(); add(); } } });
  const add = async () => {
    const text = input.value.trim();
    if (!text) return input.focus();
    input.value = drafts[c.id] = '';
    if (!(await taskCall(c, 'POST', null, { text }))) input.value = drafts[c.id] = text;
  };
  return h('div', { class: 'ev-box' },
    h('div', { class: 'ev-box-head' }, h('b', {}, '分工清單'), h('small', { class: 'ev-task-count' }, evTaskCount(e))),
    h('div', { class: 'ev-task-list' }, evTaskRows(c)),
    evActive(e) ? h('div', { class: 'ev-task-add' }, input, h('button', { class: 'btn primary', onclick: add }, '新增')) : null);
}
const evTaskCount = (e) => e.tasks.length ? t(`${e.tasks.filter((k) => k.done).length}/${e.tasks.length} 完成`) : '';
/** 分工以外的內容；有變就要重畫整個面板 */
const evSig = (c) => JSON.stringify([{ ...c.event, tasks: 0 }, c.name, c.members.map((m) => m.id)]);
/** 正在輸入新項目、而且只有分工變動時，只換清單，才不會打斷輸入法 */
function patchEventInfo(c) {
  const el = R.info.querySelector('.ev-info');
  if (!c.event || !el || +el.dataset.chat !== c.id || el.dataset.sig !== evSig(c) || !document.activeElement?.matches?.('.ev-task-add input')) return false;
  el.querySelector('.ev-task-list').replaceChildren(...evTaskRows(c));
  el.querySelector('.ev-task-count').textContent = evTaskCount(c.event);
  return true;
}
function taskModal(c, k) {
  const text = h('input', { class: 'input', maxlength: 200, value: k.text });
  const who = h('select', { class: 'input' }, h('option', { value: '' }, '還沒有人'), c.members.map((m) => h('option', { value: m.id, selected: m.id === k.assigneeId }, raw(userOf(m.id).displayName))));
  const due = h('input', { class: 'input', type: 'date', value: evDay(k.dueAt) });
  const canDelete = k.createdBy === S.me.id || evCanManage(c);
  modal('分工', [evField('要做的事', text), evField('負責的人', who), evField('期限（可以不填）', due), h('p', { class: 'ev-note' }, '期限前一天會提醒負責的人。')], [
    canDelete ? { label: '刪除', danger: true, onClick: () => taskCall(c, 'DELETE', k.id) } : { label: '取消' },
    { label: '儲存', primary: true, onClick: () => taskCall(c, 'PATCH', k.id, { text: text.value, assigneeId: +who.value || null, dueAt: due.value === evDay(k.dueAt) ? k.dueAt : evDayEnd(due.value) }) },
  ], null, 'event-modal');
}

// ── 共同主揪、轉交
function hostsModal(c) {
  const e = c.event, others = c.members.filter((m) => m.id !== S.me.id), chosen = new Set(e.hosts);
  if (!others.length) return toast('還沒有其他成員');
  const close = modal('主揪設定', [
    h('p', { class: 'ev-note' }, '共同主揪可以編輯資訊、安排日期和延長。取消、結案和封存仍由主揪決定。'),
    h('div', { class: 'pick-list' }, others.map((m) => { const u = userOf(m.id); return h('div', { class: 'pick-item' },
      h('label', { class: 'ev-host-pick' }, h('input', { type: 'checkbox', checked: chosen.has(m.id), onchange: (x) => { x.target.checked ? chosen.add(m.id) : chosen.delete(m.id); } }),
        avatar(u.avatar, u.displayName, u.id, 36), h('span', { class: 'n' }, raw(u.displayName))),
      h('button', { class: 'btn small', onclick: async () => {
        if (!(await confirmBox(`把主揪轉交給 ${u.displayName}？封存後的內容會存到對方的筆記，你會變成共同主揪。`))) return;
        close(); eventAction(c, 'transfer', { userId: m.id });
      } }, '轉交'), iconBtn('x', async () => {
        if (!(await confirmBox(`把 ${u.displayName} 移出？對方會看不到這裡的內容，QR code 也會換新。`))) return;
        close(); eventAction(c, 'remove', { userId: m.id }, '已移除');
      }, '移除成員')); })),
  ], [{ label: '取消' }, { label: '儲存', primary: true, onClick: async () => {
    const r = await api('POST', `/api/events/${c.id}/hosts`, { userIds: [...chosen] });
    upsertChat(r.chat); refreshChat(c.id);
  } }]);
}

// ── QR code 邀請
async function eventQrModal(c) {
  const box = h('div', { class: 'qr-box' }, h('div', { class: 'spinner' }));
  const load = async (reset) => { const { token } = await api('POST', `/api/events/${c.id}/qr`, { reset }); await drawQr(box, `join=${token}`); };
  modal('QR code 邀請', h('div', { class: 'qr-me' }, h('b', {}, raw(c.name)), box,
    h('p', { class: 'qr-note' }, '掃描的人不用是好友，按「加入」就能進來，也看得到之前的對話。請只給要邀請的人掃描。')), [
    { label: '停用', onClick: async () => { if (!(await confirmBox('停用後，這張 QR code（包含截圖）就不能再加入。已經加入的人不受影響。'))) return false; await api('DELETE', `/api/events/${c.id}/qr`); toast('QR code 已停用'); } },
    { label: '換一張新的', onClick: async () => { if (!(await confirmBox('換新之後，舊的 QR code（包含截圖）會失效。'))) return false; await load(true); toast('已換新，舊的 QR code 已失效'); return false; } },
  ], null, 'qr-modal');
  try { await load(false); } catch (e) { box.replaceChildren(h('div', { class: 'empty' }, e.message)); }
}
/** 掃到活動 QR code：先看是什麼活動，按「加入」才進去 */
async function joinEventByQr(token) {
  try {
    const r = await api('POST', '/api/events/join/preview', { token });
    closeAllModals();
    if (r.chatId) { S.listTab = 'events'; openChat(r.chatId); return true; }
    const e = r.event, project = evProject(e);
    modal(project ? '加入專案' : '加入活動', h('div', { class: 'ev-export' }, h('h3', {}, raw(e.name)), h('p', {}, raw(evRange(e))), e.place ? h('p', {}, raw(e.place)) : null,
      h('p', {}, '主揪：', raw(e.host || '')), h('p', { class: 'ev-note' }, `目前 ${e.people} 位成員。加入後，大家會看到你的名字和頭像。`)),
      [{ label: '取消' }, { label: '加入', primary: true, onClick: async () => { evOpen((await api('POST', '/api/events/join', { token })).chat); } }]);
    return true;
  } catch (e) { toast(e.message); return false; }
}

// ── 分帳：只記帳，不經手錢
const billMine = (b) => !b.count ? t('記下誰先付了錢，自動算出誰該還誰') : b.mine > 0 ? t(`你可以收回 ${evMoney(b.mine, b.currency)}`) : b.mine < 0 ? t(`你還要付 ${evMoney(-b.mine, b.currency)}`) : t('你的部分已經結清');
function evBillSection(c) {
  const b = c.event.bill;
  return h('div', { class: 'ev-box ev-bill', onclick: () => billModal(c.id) },
    h('div', { class: 'ev-box-head' }, h('b', {}, '分帳'), b.count ? h('small', {}, `總共 ${evMoney(b.total, b.currency)}`) : null),
    h('div', { class: 'ev-bill-row' }, h('span', { class: b.mine < 0 ? 'late' : '' }, raw(billMine(b))), h('button', { class: 'btn small' }, b.count ? '查看' : '開始記帳')));
}
async function billModal(id) {
  const body = h('div', { class: 'ev-bill-body' }, h('div', { class: 'spinner' }));
  let bill, rev = S.chats.get(id)?.event?.bill.rev;
  const name = (uid) => S.users.get(+uid) ? userOf(+uid).displayName : bill.names[uid] || t('已刪除的帳號');
  const m = (n) => evMoney(n, bill.currency);
  const use = (r) => { if (r.chat) { upsertChat(r.chat); rev = r.chat.event.bill.rev; refreshChat(id); } bill = r.bill; draw(); };
  const call = async (method, path, data) => { try { use(await api(method, `/api/events/${id}/${path}`, data)); return true; } catch (e) { toast(e.message); reload(); return false; } };
  const reload = async () => { try { use(await api('GET', `/api/events/${id}/bill`)); } catch (e) { if (!bill) body.replaceChildren(h('div', { class: 'empty' }, e.message)); } };
  const draw = () => {
    const c = S.chats.get(id);
    if (!c?.event) return close();
    const manage = evCanManage(c), me = S.me.id, mine = bill.balances[me] || 0, total = bill.items.reduce((a, x) => a + (x.kind === 'cost' ? x.amount : 0), 0);
    body.replaceChildren(...(!bill.items.length ? [h('div', { class: 'empty' }, '還沒有花費。先付錢的人記一筆，選擇要分攤的人，就會算出誰該還誰。')] : [
      h('div', { class: 'ev-bill-top' }, h('div', {}, h('small', {}, '總花費'), h('b', {}, raw(m(total)))), h('div', {}, h('small', {}, mine < 0 ? '你還要付' : mine > 0 ? '你可以收回' : '你的部分'), h('b', { class: mine < 0 ? 'late' : '' }, mine ? raw(m(Math.abs(mine))) : '已結清'))),
      h('h4', {}, bill.transfers.length ? '建議這樣還' : '大家都結清了'),
      ...bill.transfers.map((x) => h('div', { class: 'ev-pay' }, h('div', {}, raw(`${name(x.from)} → ${name(x.to)}`), h('b', {}, raw(m(x.amount)))),
        manage || [x.from, x.to].includes(me) ? h('button', { class: 'btn small', onclick: async () => { if (await confirmBox(`確定 ${name(x.from)} 已經付給 ${name(x.to)} ${m(x.amount)}？這裡只做記錄，不會真的轉帳。`)) call('POST', 'settle', x); } }, '已付清') : null)),
      h('h4', {}, '明細'),
      ...[...bill.items].reverse().map((x) => {
        const payee = Object.keys(x.shares)[0], edit = manage || [x.createdBy, x.payerId].includes(me) || (x.kind === 'pay' && +payee === me);
        const remove = async () => { if (await confirmBox('刪除這一筆？金額會重新計算。')) call('DELETE', `bill/${x.id}`); };
        return h('div', { class: 'ev-exp' + (edit ? ' can' : ''), onclick: () => edit && (x.kind === 'cost' ? expenseModal(c, bill, name, call, x) : remove()) },
          h('div', {}, h('span', {}, x.kind === 'pay' ? raw(`${t('還款：')}${name(x.payerId)} → ${name(payee)}`) : raw(x.text)),
            h('small', {}, x.kind === 'pay' ? raw(evDate(x.createdAt)) : [`${name(x.payerId)} 付款`, raw('・' + evDate(x.createdAt) + '・'), x.shares[me] ? `你分攤 ${m(x.shares[me])}` : '你不用分攤'])),
          h('b', {}, raw(m(x.amount))));
      })]));
  };
  const close = modal('分帳', body, [{ label: '記一筆', primary: true, onClick: () => { if (bill) expenseModal(S.chats.get(id), bill, name, call); return false; } }], () => { S.billOpen = null; }, 'event-modal');
  // 別人改了帳：視窗開著就重新讀取
  S.billOpen = { id, check: (c) => { if (c.event?.bill.rev !== rev) { rev = c.event?.bill.rev; reload(); } } };
  await reload();
}
function expenseModal(c, bill, name, call, x) {
  const fresh = !bill.items.length, cur = { v: bill.currency }, digits = () => EV_CUR[cur.v][1];
  const ids = [...new Set([...c.members.map((m) => m.id), ...Object.keys(bill.balances).map(Number)])];
  const show = (n) => n ? String((n / 10 ** digits()).toFixed(digits())) : '';
  const parse = (v) => { const s = String(v).replace(/[,\s]/g, ''); return /^\d*\.?\d*$/.test(s) && s && s !== '.' ? Math.round(Number(s) * 10 ** digits()) : 0; };
  const text = h('input', { class: 'input', maxlength: 60, placeholder: '例如：晚餐、車票', value: x?.text || '' });
  const amount = h('input', { class: 'input', inputmode: 'decimal', placeholder: '0', value: show(x?.amount), oninput: () => sum() });
  const sel = fresh ? h('select', { class: 'input ev-cur', onchange: (e) => { cur.v = e.target.value; sum(); } }, Object.entries(EV_CUR).map(([k, v]) => h('option', { value: k, selected: k === cur.v }, raw(`${k} ${v[0]}`)))) : h('span', { class: 'ev-cur-fix' }, raw(EV_CUR[cur.v][0]));
  const payer = h('select', { class: 'input' }, ids.map((i) => h('option', { value: i, selected: i === (x?.payerId || S.me.id) }, raw(name(i)))));
  let mode = x?.custom ? 'custom' : 'even';
  const no = new Set(Object.entries(c.event.rsvp).filter(([, a]) => a === 'no').map(([i]) => +i)), member = new Set(c.members.map((m) => m.id));
  const rows = ids.map((i) => ({ id: i, box: h('input', { type: 'checkbox', checked: x ? !!x.shares[i] : member.has(i) && !no.has(i), onchange: () => sum() }),
    part: h('small', {}), own: h('input', { class: 'input', inputmode: 'decimal', placeholder: '0', value: x?.custom ? show(x.shares[i]) : '', oninput: () => sum(), 'aria-label': name(i) }) }));
  const list = h('div', { class: 'ev-split' }), note = h('p', { class: 'ev-note' });
  const sum = () => {
    const total = parse(amount.value);
    if (mode === 'even') {
      const on = rows.filter((r) => r.box.checked).map((r) => r.id).sort((a, b) => a - b), base = on.length ? Math.floor(total / on.length) : 0, rest = total - base * on.length;
      rows.forEach((r) => { const k = on.indexOf(r.id); r.part.textContent = k < 0 || !total ? '' : evMoney(base + (k < rest ? 1 : 0), cur.v); });
      note.textContent = t(on.length ? `${on.length} 人平均分攤` : '請選擇要分攤的人');
    } else {
      const left = total - rows.reduce((a, r) => a + parse(r.own.value), 0);
      note.textContent = t(!left ? '金額剛好' : left > 0 ? `還差 ${evMoney(left, cur.v)}` : `多了 ${evMoney(-left, cur.v)}`);
    }
  };
  const draw = () => { list.replaceChildren(...rows.map((r) => mode === 'even' ? h('label', {}, r.box, h('span', { class: 'n' }, raw(name(r.id))), r.part) : h('label', {}, h('span', { class: 'n' }, raw(name(r.id))), r.own))); sum(); };
  draw();
  const close = modal(x ? '修改花費' : '記一筆', [evField('項目', text), evField('金額', h('div', { class: 'ev-amount' }, sel, amount)), evField('誰付的', payer),
    h('div', { class: 'ev-pick-title' }, '怎麼分'), evSeg([['even', '平均分攤'], ['custom', '自訂金額']], mode, (v) => { mode = v; draw(); }), list, note], [
    x ? { label: '刪除', danger: true, onClick: async () => { if (!(await confirmBox('刪除這一筆？金額會重新計算。'))) return false; return call('DELETE', `bill/${x.id}`); } } : { label: '取消' },
    { label: '儲存', primary: true, onClick: async () => {
      const total = parse(amount.value);
      if (!text.value.trim()) throw new Error('請輸入項目名稱');
      if (!total) throw new Error('請輸入正確的金額');
      const data = { text: text.value, amount: total, payerId: +payer.value, currency: cur.v };
      if (mode === 'even') data.splitIds = rows.filter((r) => r.box.checked).map((r) => r.id);
      else data.shares = Object.fromEntries(rows.map((r) => [r.id, parse(r.own.value)]).filter(([, n]) => n));
      return call(x ? 'PATCH' : 'POST', x ? `bill/${x.id}` : 'bill', data);
    } },
  ], null, 'event-modal');
  return close;
}

// ── 加到手機行事曆
async function calendarModal(c) {
  let r;
  try { r = await api('POST', `/api/events/${c.id}/calendar`); } catch (e) { return toast(e.message); }
  const B = nativePlugin('Browser'), ics = new URL(r.ics, location.origin).href;
  const link = (href, label) => h('a', { class: 'btn', href, target: '_blank', rel: 'noopener noreferrer', onclick: (x) => { if (B) { x.preventDefault(); B.open({ url: href }).catch((err) => toast(err.message)); } } }, icon('calendar'), h('span', {}, label));
  modal('加到行事曆', h('div', { class: 'ev-export' }, h('div', { class: 'ev-btns' }, link(ics, 'Apple／其他行事曆'), link(r.google, 'Google 行事曆')),
    h('p', { class: 'ev-note' }, '之後如果改時間，行事曆不會自動更新，請再加一次。')));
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
