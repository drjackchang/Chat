// ───────────────────────── 安全與管理 ─────────────────────────
// 封鎖、檢舉、刪除帳號、關於／法律頁面、管理後台
// 注意：此檔在 app.js 之前載入，頂層程式碼不能使用 S / R（執行時才可用）

const fullTime = (t) => (sameDay(t, Date.now()) ? '' : listTime(t) + ' ') + hm(t);
const REPORT_REASONS = [
  ['騷擾或霸凌'], ['垃圾訊息或詐騙'], ['不當或色情內容'], ['仇恨言論'],
  ['暴力或危險行為'], ['冒充他人'], ['其他'],
];

// ── 封鎖
const isBlocked = (uid) => !!S.blocked?.has(uid);
async function loadBlocks() {
  try { const { blocks } = await api('GET', '/api/blocks'); S.blocked = new Set(blocks.map((b) => b.id)); blocks.forEach(cacheUser); }
  catch { S.blocked = new Set(); }
}
async function setBlocked(uid, on) {
  if (on) await api('POST', '/api/blocks', { userId: uid });
  else await api('DELETE', `/api/blocks/${uid}`);
  await loadBlocks();
  if (on) await loadFriends();
  afterBlockChange();
}
function afterBlockChange() {
  refreshPeopleViews?.();
  renderChatList();
  if (S.active) renderMain();
}
async function blockUserFlow(uid) {
  const u = userOf(uid);
  if (!(await confirmBox(`封鎖 ${u.displayName}？\n對方將無法傳一對一訊息給你，你也不會收到對方的通知。對方不會知道被你封鎖。`))) return false;
  await setBlocked(uid, true);
  toast(`已封鎖 ${u.displayName}`);
}
function blockedListModal() {
  const list = h('div', { class: 'pick-list' });
  const draw = async () => {
    const { blocks } = await api('GET', '/api/blocks');
    list.replaceChildren(...(blocks.length ? blocks.map((b) => h('div', { class: 'pick-item' },
      avatar(b.avatar, b.displayName, b.id, 36), h('span', { class: 'n' }, b.displayName, h('small', { style: { color: 'var(--muted)', marginLeft: '6px' } }, '@' + b.username)),
      h('button', { class: 'btn', onclick: async () => { try { await setBlocked(b.id, false); toast('已解除封鎖'); draw(); } catch (e) { toast(e.message); } } }, '解除封鎖')))
      : [h('div', { class: 'empty' }, '你沒有封鎖任何人')]));
  };
  draw().catch((e) => toast(e.message));
  modal('封鎖名單', list);
}

// ── 檢舉
function reportModal({ messageId, userId }) {
  const target = userOf(userId);
  let reason = null;
  const reasons = h('div', { class: 'report-reasons' });
  const drawReasons = () => reasons.replaceChildren(...REPORT_REASONS.map(([r, em]) =>
    h('button', { type: 'button', class: 'report-reason' + (reason === r ? ' on' : ''), onclick: () => { reason = r; drawReasons(); } }, r)));
  drawReasons();
  const detail = h('textarea', { class: 'input', rows: 3, maxlength: 1000, placeholder: '補充說明（選填）' });
  const alsoBlock = h('input', { type: 'checkbox', checked: !isBlocked(userId) });
  modal(messageId ? '檢舉訊息' : `檢舉 ${target.displayName}`, [
    h('p', { class: 'report-lead' }, messageId
      ? '這則訊息和前後幾則對話會一起傳給管理員審查。對方不會知道是誰檢舉的。'
      : '對方的個人資料會一起傳給管理員審查。對方不會知道是誰檢舉的。'),
    reasons,
    h('label', { class: 'field' }, h('span', {}, '說明'), detail),
    isBlocked(userId) ? null : h('label', { class: 'check-row' }, alsoBlock, h('span', {}, `同時封鎖 ${target.displayName}`)),
  ], [
    { label: '取消' },
    { label: '送出檢舉', danger: true, onClick: async () => {
      if (!reason) { toast('請選擇檢舉原因'); return false; }
      const block = !isBlocked(userId) && alsoBlock.checked;
      await api('POST', '/api/reports', { messageId, userId, reason, detail: detail.value, block });
      if (block) { await loadBlocks(); await loadFriends(); afterBlockChange(); }
      toast('已送出檢舉，管理員會在 24 小時內處理，謝謝你');
    } },
  ]);
}

// ── 刪除帳號
function deleteAccountModal() {
  const pw = h('input', { class: 'input', type: 'password', autocomplete: 'current-password', placeholder: '輸入密碼確認' });
  const confirmIn = h('input', { class: 'input', placeholder: '輸入「刪除」' });
  modal('永久刪除帳號', [
    h('div', { class: 'danger-box' },
      h('b', {}, '這個動作無法復原。'),
      h('ul', {},
        h('li', {}, '你的個人資料、頭像會被刪除'),
        h('li', {}, '你傳過的所有訊息、照片、檔案會從所有聊天室移除'),
        h('li', {}, '好友、圈子、人脈筆記和推播設定會全部刪除'),
        h('li', {}, '你會退出所有群組'))),
    h('label', { class: 'field' }, h('span', {}, '密碼'), pw),
    h('label', { class: 'field' }, h('span', {}, '確認'), confirmIn),
  ], [
    { label: '取消' },
    { label: '永久刪除', danger: true, onClick: async () => {
      if (!['刪除', 'delete'].includes(confirmIn.value.trim().toLowerCase())) { toast('請在確認欄輸入「刪除」'); return false; }
      await disablePush(S.token).catch(() => {});
      await api('DELETE', '/api/me', { password: pw.value });
      logout(true, '帳號已刪除，謝謝你使用');
    } },
  ]);
  pw.focus();
}

// ── 設定頁：安全、關於、管理
function safetySettingsCards() {
  const c = S.config || {};
  const cards = [
    h('div', { class: 'card' }, h('h4', {}, '隱私與安全'),
      h('button', { class: 'link-row', onclick: blockedListModal }, icon('ban'), h('span', {}, '封鎖名單'), h('em', {}, `${S.blocked?.size || 0} 人`))),
    h('div', { class: 'card' }, h('h4', {}, '關於與支援'),
      h('a', { class: 'link-row', href: legalUrl('privacy'), target: '_blank', rel: 'noopener' }, icon('shield'), h('span', {}, '隱私權政策'), h('em', {}, '↗')),
      h('a', { class: 'link-row', href: legalUrl('terms'), target: '_blank', rel: 'noopener' }, icon('file'), h('span', {}, '服務條款'), h('em', {}, '↗')),
      c.contactEmail ? h('a', { class: 'link-row', href: 'mailto:' + c.contactEmail }, icon('chat'), h('span', {}, '聯絡管理員'), h('em', {}, c.contactEmail)) : null,
      h('div', { class: 'about-line' }, `營運者：${c.operatorName || c.name || 'Lian'}`)),
  ];
  if (S.me?.role === 'admin') {
    cards.unshift(h('div', { class: 'card admin-entry' }, h('h4', {}, '管理員'),
      h('button', { class: 'link-row', onclick: showAdmin }, icon('shield'), h('span', {}, '管理後台'),
        S.adminOpen ? h('span', { class: 'badge' }, String(S.adminOpen)) : h('em', {}, '→'))));
  }
  return cards;
}

// ── 管理後台（顯示在主畫面）
const ADM = { tab: 'overview', reportStatus: 'open', userTerm: '' };
function showAdmin(tab) {
  if (typeof tab === 'string') ADM.tab = tab;
  if (S.active) { S.active = null; S.showInfo = false; renderChatList?.(); }
  R.info.classList.add('hidden');
  R.shell.classList.add('in-chat');
  const body = h('div', { class: 'admin-body' });
  const tabs = h('div', { class: 'seg admin-tabs' });
  const drawTabs = () => tabs.replaceChildren(...[['overview', '總覽'], ['reports', '檢舉' + (S.adminOpen ? ` ${S.adminOpen}` : '')], ['users', '使用者'], ['settings', '設定']]
    .map(([k, l]) => h('button', { class: ADM.tab === k ? 'on' : '', onclick: () => { ADM.tab = k; drawTabs(); drawAdminTab(body); } }, l)));
  ADM.redrawTabs = drawTabs;
  drawTabs();
  R.main.replaceChildren(
    h('div', { class: 'chat-head admin-head' },
      iconBtn('back', closeAdmin, '返回', 'back-btn'),
      h('div', { class: 'admin-badge' }, icon('shield')),
      h('div', { class: 'title' }, h('div', { class: 'n' }, '管理後台'), h('div', { class: 's' }, `${S.config.name || 'Lian'} · ${location.host}`)),
      iconBtn('refresh', () => drawAdminTab(body), '重新整理')),
    h('div', { class: 'admin-tabs-wrap' }, tabs), body);
  drawAdminTab(body);
}
function closeAdmin() {
  R.shell.classList.remove('in-chat');
  if (S.view === 'people') showNetworkInMain(); else renderWelcome();
}
const adminVisible = () => !!R.main?.querySelector('.admin-body');

async function drawAdminTab(body) {
  body.replaceChildren(h('div', { class: 'loading-more' }, '載入中…'));
  try {
    if (ADM.tab === 'overview') await adminOverview(body);
    else if (ADM.tab === 'reports') await adminReports(body);
    else if (ADM.tab === 'users') await adminUsers(body);
    else await adminSettings(body);
  } catch (e) { body.replaceChildren(h('div', { class: 'empty' }, e.message)); }
}

async function adminOverview(body) {
  const o = await api('GET', '/api/admin/overview');
  S.adminOpen = o.openReports; ADM.redrawTabs?.();
  const stat = (n, label, sub, onclick) => h(onclick ? 'button' : 'div', { class: 'stat' + (onclick ? ' click' : ''), onclick }, h('b', {}, n), h('span', {}, label), sub ? h('small', {}, sub) : null);
  body.replaceChildren(
    h('div', { class: 'stats' },
      stat(o.openReports, '待處理檢舉', o.openReports ? '請在 24 小時內處理' : '目前沒有', () => { ADM.tab = 'reports'; ADM.redrawTabs(); drawAdminTab(body); }),
      stat(o.users, '使用者', `${o.online} 人在線上 · 7 天內活躍 ${o.active7d}`),
      stat(o.messages.toLocaleString(), '訊息', `24 小時內 ${o.messages24h}`),
      stat(o.groups, '群組'),
      stat(fmtSize(o.uploadBytes), '檔案空間'),
      stat(fmtSize(o.dbBytes), '資料庫'),
      stat(o.banned, '停權帳號', null, () => { ADM.tab = 'users'; ADM.redrawTabs(); drawAdminTab(body); })),
    h('div', { class: 'card admin-tip' }, h('h4', {}, '通話轉接（TURN）'),
      h('p', {}, o.turn?.state === 'ok' ? '✅ 已啟用：行動網路之間也能通話。'
        : o.turn?.state === 'error' ? `⚠️ 已填金鑰，但向 Cloudflare 取得憑證失敗（${o.turn.error || '未知原因'}）。請確認 Turn Token ID 和 API Token 沒有貼錯。`
          : '❌ 未設定：部分行動網路會出現「連不上對方」。請照 NAS-SETUP.md 的「通話轉接」設定 CF_TURN_KEY_ID 與 CF_TURN_KEY_API_TOKEN。')),
    h('div', { class: 'card admin-tip' }, h('h4', {}, '上架提醒'),
      h('p', {}, 'App Store 與 Google Play 要求有使用者產生內容的 App：提供檢舉與封鎖、在 24 小時內處理檢舉、移除違規內容並停權違規者。這些都可以在這裡完成。')));
}

function snapshotView(r) {
  const s = r.snapshot || {};
  if (s.profile) return h('div', { class: 'snap' }, h('div', { class: 'snap-msg target' }, h('b', {}, s.profile.displayName), ` @${s.profile.username}`, s.profile.statusMsg ? `「${s.profile.statusMsg}」` : ''));
  return h('div', { class: 'snap' }, h('div', { class: 'snap-chat' }, s.chat || ''), (s.messages || []).map((m) => h('div', { class: 'snap-msg' + (m.target ? ' target' : '') },
    h('b', {}, m.sender + '：'),
    m.type === 'image' && m.attachment ? h('img', { src: m.attachment.url, alt: '', loading: 'lazy', onclick: () => lightbox(m.attachment) })
      : m.attachment ? `[${m.type}] ${m.attachment.name}` : m.text,
    h('small', {}, ' ' + fullTime(m.at)))));
}
async function adminReports(body) {
  const { reports } = await api('GET', `/api/admin/reports?status=${ADM.reportStatus}`);
  if (ADM.reportStatus === 'open') { S.adminOpen = reports.length; ADM.redrawTabs?.(); }
  const filter = h('div', { class: 'seg small' }, [['open', '待處理'], ['resolved', '已處理'], ['dismissed', '已駁回']].map(([k, l]) =>
    h('button', { class: ADM.reportStatus === k ? 'on' : '', onclick: () => { ADM.reportStatus = k; drawAdminTab(body); } }, l)));
  const act = async (fn, msg) => { try { await fn(); if (msg) toast(msg); drawAdminTab(body); } catch (e) { toast(e.message); } };
  body.replaceChildren(filter, ...(reports.length ? reports.map((r) => {
    const t = r.target;
    const state = { live: '訊息仍在', unsent: '已被收回', removed: '已由管理員移除', gone: '已不存在' }[r.messageState];
    return h('div', { class: 'card report' },
      h('div', { class: 'report-top' },
        h('span', { class: 'tag-reason' }, r.reason),
        h('span', { class: 'muted' }, `#${r.id} · ${fullTime(r.createdAt)}`),
        r.reporter ? h('span', { class: 'muted' }, `檢舉人：${r.reporter.displayName}`) : null),
      h('div', { class: 'report-target' },
        t ? avatar(t.avatar, t.displayName, t.id, 36) : avatar(null, '?', 0, 36),
        h('div', {}, h('b', {}, t ? t.displayName : '已刪除的帳號'), t ? h('small', {}, ` @${t.username}${t.banned ? ' · 已停權' : ''}`) : null,
          r.messageId ? h('div', { class: 'muted' }, `被檢舉的訊息：${state}`) : h('div', { class: 'muted' }, '檢舉使用者'))),
      r.detail ? h('div', { class: 'report-detail' }, `「${r.detail}」`) : null,
      snapshotView(r),
      r.status === 'open' ? h('div', { class: 'report-actions' },
        r.messageId && r.messageState === 'live' ? h('button', { class: 'btn', onclick: () => act(() => api('DELETE', `/api/admin/messages/${r.messageId}`), '已移除訊息') }, '移除訊息') : null,
        t && !t.banned && t.role !== 'admin' ? h('button', { class: 'btn danger', onclick: async () => {
          if (await confirmBox(`停權 ${t.displayName}？對方會立即被登出，且無法再登入。`)) act(() => api('PATCH', `/api/admin/users/${t.id}`, { banned: true }), '已停權');
        } }, '停權帳號') : null,
        h('span', { class: 'spacer' }),
        h('button', { class: 'btn', onclick: () => act(() => api('PATCH', `/api/admin/reports/${r.id}`, { status: 'dismissed' }), '已駁回') }, '駁回'),
        h('button', { class: 'btn primary', onclick: () => act(() => api('PATCH', `/api/admin/reports/${r.id}`, { status: 'resolved' }), '已標記為處理完成') }, '標記已處理'))
        : h('div', { class: 'report-actions' }, h('span', { class: 'muted' }, `${r.status === 'resolved' ? '已處理' : '已駁回'}${r.resolvedBy ? '・' + r.resolvedBy : ''}${r.resolvedAt ? '・' + listTime(r.resolvedAt) : ''}`),
          h('span', { class: 'spacer' }), h('button', { class: 'btn', onclick: () => act(() => api('PATCH', `/api/admin/reports/${r.id}`, { status: 'open' })) }, '重新開啟')));
  }) : [h('div', { class: 'empty' }, ADM.reportStatus === 'open' ? '沒有待處理的檢舉' : '沒有紀錄')]));
}

async function adminUsers(body) {
  const search = h('input', { class: 'input', placeholder: '搜尋 ID 或名稱', value: ADM.userTerm });
  const list = h('div', { class: 'admin-users' });
  const draw = async () => {
    const { users } = await api('GET', '/api/admin/users' + (ADM.userTerm ? '?q=' + encodeURIComponent(ADM.userTerm) : ''));
    list.replaceChildren(...(users.length ? users.map((u) => h('div', { class: 'admin-user' + (u.banned ? ' banned' : '') },
      avatar(u.avatar, u.displayName, u.id, 40, u.online),
      h('div', { class: 'mid' },
        h('div', { class: 'name' }, u.displayName, u.role === 'admin' ? h('span', { class: 'pill' }, '管理員') : null, u.banned ? h('span', { class: 'pill red' }, '已停權') : null, u.id === S.me.id ? h('span', { class: 'pill' }, '你') : null),
        h('div', { class: 'sub' }, `@${u.username} · ${u.messages} 則訊息 · ${u.reports} 次被檢舉 · 加入 ${listTime(u.createdAt)}`)),
      u.id === S.me.id ? null : h('button', { class: 'icon-btn', title: '更多', onclick: (e) => {
        const r = e.currentTarget.getBoundingClientRect();
        showMenu(r.left - 150, r.bottom + 4, [
          u.banned
            ? menuItem('解除停權', 'refresh', () => run({ banned: false }, '已解除停權'))
            : u.role !== 'admin' ? menuItem('停權', 'ban', async () => { if (await confirmBox(`停權 ${u.displayName}？對方會立即被登出。`)) run({ banned: true }, '已停權'); }, true) : null,
          !u.banned ? menuItem(u.role === 'admin' ? '取消管理員' : '設為管理員', 'shield', async () => {
            if (await confirmBox(u.role === 'admin' ? `取消 ${u.displayName} 的管理員身分？` : `把 ${u.displayName} 設為管理員？對方將能看到所有檢舉並停權使用者。`)) run({ role: u.role === 'admin' ? 'user' : 'admin' }, '已更新');
          }) : null,
        ]);
        async function run(patch, msg) { try { await api('PATCH', `/api/admin/users/${u.id}`, patch); toast(msg); draw(); } catch (ex) { toast(ex.message); } }
      } }, icon('more')))) : [h('div', { class: 'empty' }, '找不到使用者')]));
  };
  let t;
  search.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { ADM.userTerm = search.value.trim(); draw().catch((e) => toast(e.message)); }, 250); });
  body.replaceChildren(search, list);
  await draw();
}

async function adminSettings(body) {
  const s = await api('GET', '/api/admin/settings');
  const reg = h('input', { type: 'checkbox', checked: s.allowRegister });
  const f = {
    inviteCode: h('input', { class: 'input', value: s.inviteCode, placeholder: '留空表示不需要邀請碼' }),
    operatorName: h('input', { class: 'input', value: s.operatorName, placeholder: '顯示在隱私權政策與服務條款' }),
    contactEmail: h('input', { class: 'input', type: 'email', value: s.contactEmail, placeholder: 'support@example.com（上架必填）' }),
    blockedWords: h('textarea', { class: 'input', rows: 5, placeholder: '一行一個，或用逗號分隔。訊息中的這些字詞會被替換成＊' }, s.blockedWords),
    aiBaseUrl: h('input', { class: 'input', value: s.aiBaseUrl || '', placeholder: 'http://192.168.1.20:1234/v1', inputmode: 'url', autocapitalize: 'off', spellcheck: 'false' }),
    aiModel: h('input', { class: 'input', value: s.aiModel || '', placeholder: '例如 google/gemma-3-12b', list: 'ai-models', autocapitalize: 'off', spellcheck: 'false' }),
    aiImageModel: h('input', { class: 'input', value: s.aiImageModel || '', placeholder: '留空（Gemma、LM Studio 請留空）', list: 'ai-models', autocapitalize: 'off', spellcheck: 'false' }),
  };
  const models = h('datalist', { id: 'ai-models' });
  const aiNote = h('div', { class: 'about-line' });
  const testAi = async () => {
    aiNote.textContent = t('測試中…');
    try {
      await api('PATCH', '/api/admin/settings', { aiBaseUrl: f.aiBaseUrl.value });
      const r = await api('POST', '/api/admin/ai/test');
      const list = r.models.length ? r.models : r.downloaded || [];
      models.replaceChildren(...list.map((m) => h('option', { value: m })));
      aiNote.textContent = r.models.length ? t(`連線成功，可用的模型：${r.models.join('、')}`)
        : list.length ? t(`連線成功，但模型還沒載入。已下載：${list.join('、')}。請在 LM Studio 載入模型，或到 Developer → Settings 打開「Just-in-Time Model Loading」，再按一次測試連線。`)
          : t('連線成功，但伺服器沒有載入任何模型');
      if (!f.aiModel.value && list.length) f.aiModel.value = list.find((m) => /gemma/i.test(m)) || list[0];
    } catch (e) { aiNote.textContent = t(e.message); }
  };
  body.replaceChildren(
    h('div', { class: 'card' }, h('h4', {}, '註冊'),
      h('label', { class: 'toggle-row' }, h('div', { class: 'row-label' }, '開放註冊', h('small', {}, '關閉後只有現有使用者能登入')), h('span', { class: 'switch' }, reg, h('span'))),
      h('label', { class: 'field' }, h('span', {}, '邀請碼'), f.inviteCode)),
    h('div', { class: 'card' }, h('h4', {}, '營運資訊'),
      h('label', { class: 'field' }, h('span', {}, '營運者名稱'), f.operatorName),
      h('label', { class: 'field' }, h('span', {}, '聯絡信箱'), f.contactEmail),
      h('div', { class: 'about-line' }, h('a', { href: legalUrl('privacy'), target: '_blank' }, '預覽隱私權政策'), ' · ', h('a', { href: legalUrl('terms'), target: '_blank' }, '預覽服務條款'))),
    h('div', { class: 'card' }, h('h4', {}, '不當字詞過濾'), f.blockedWords),
    h('div', { class: 'card' }, h('h4', {}, 'AI 做貼圖'),
      h('p', { class: 'about-line' }, '填入 LM Studio、Ollama 等 OpenAI 相容 API 的網址（NAS 要連得到，LM Studio 需開啟「Serve on Local Network」）。留空就不顯示 AI 做貼圖。'),
      h('label', { class: 'field' }, h('span', {}, 'AI 伺服器網址'), f.aiBaseUrl),
      h('label', { class: 'field' }, h('span', {}, '語言模型'), f.aiModel),
      h('label', { class: 'field' }, h('span', {}, '圖片模型（選填）'), f.aiImageModel), models,
      h('button', { class: 'btn small', onclick: testAi }, '測試連線'), aiNote),
    h('button', { class: 'btn primary', onclick: async () => {
      try {
        await api('PATCH', '/api/admin/settings', { allowRegister: reg.checked, inviteCode: f.inviteCode.value, operatorName: f.operatorName.value, contactEmail: f.contactEmail.value, blockedWords: f.blockedWords.value,
          aiBaseUrl: f.aiBaseUrl.value, aiModel: f.aiModel.value, aiImageModel: f.aiImageModel.value });
        S.config = await api('GET', '/api/config');
        toast('設定已儲存');
      } catch (e) { toast(e.message); }
    } }, '儲存設定'));
}
