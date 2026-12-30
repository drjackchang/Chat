'use strict';
/* ───────────── 密碼鎖：整個 App、個別聊天室 ─────────────
 * 每個帳號一組 6 位數解鎖密碼，由伺服器比對（前端不存密碼，錯太多次要等）。
 *   整個 App：這台裝置自己的設定（S.settings.appLock），打開 App、離開一段時間回來時要輸入。
 *   聊天室：chat.locked，跟著帳號同步到每台裝置；打開聊天室時要輸入，離開聊天室就重新上鎖。
 * 這是擋「拿到你手機的人」的隱私鎖，不是加密。
 * 上鎖時用 CSS（html.lock-on）把底下的畫面整個隱藏，不只是蓋住；通話畫面除外，來電可以直接接。
 */
const Lock = (() => {
  const LEN = 6, STAMP = 'lian-lock-left';
  let cur = null;      // 目前的鎖定畫面：{ el, app, chat, done, waiters, onKey }
  let openId = null;   // 已解鎖、正在看的聊天室
  let hidAt = 0;
  const root = document.documentElement;
  const appOn = () => !!(S.settings.appLock && S.me?.hasPasscode);
  const graceMs = () => (S.settings.lockAfter ?? 1) * 60000;
  const up = () => !!cur;

  // Face ID／指紋：只有手機 App 有（LianBio 外掛），每台裝置自己開；記帳號 id，換帳號登入就不會沿用。
  // 只用來打開 App 和聊天室；取消上鎖、變更或移除密碼仍然要輸入密碼。
  const bioPlugin = () => (NATIVE ? nativePlugin('LianBio') : null);
  const bioOn = () => !!(bioPlugin()?.authenticate && S.me?.hasPasscode && S.settings.lockBio === S.me.id);
  const bioName = (type) => ({ face: ' Face ID ', touch: ' Touch ID ', optic: ' Optic ID ' }[type] || '指紋或臉部辨識');
  async function bioAsk(reason) {
    try {
      return await bioPlugin().authenticate({ title: t(reason), reason: ANDROID ? '' : t(reason), cancel: t('輸入密碼') });
    } catch { return { ok: false, code: 'failed' }; }
  }
  /** 鎖定畫面自動叫出辨識；沒通過就留在密碼畫面 */
  async function bioUnlock(auto) {
    const mine = cur;
    if (!mine || mine.bioBusy || (auto && document.querySelector('.call-ov'))) return;
    mine.bioBusy = true;
    const r = await bioAsk(mine.title);
    mine.bioBusy = false;
    if (cur !== mine) return;
    if (r?.ok) return finish(true);
    if (r?.code === 'lockout') mine.note?.('辨識失敗太多次，請輸入密碼');
    else if (r?.code === 'unavailable') mine.note?.('這台手機目前不能用生物辨識，請輸入密碼');
  }

  /** 數字鍵盤畫面。submit(code) 回傳 true 表示通過；丟出錯誤就顯示訊息並清空。 */
  function pad({ title, sub, submit, cancel, forgot, bio }) {
    let code = '', busy = false;
    const dots = h('div', { class: 'lock-dots', 'aria-hidden': 'true' }, Array.from({ length: LEN }, () => h('i')));
    const msg = h('div', { class: 'lock-msg', role: 'alert' });
    const draw = () => [...dots.children].forEach((d, i) => d.classList.toggle('on', i < code.length));
    const press = async (k) => {
      if (busy) return;
      if (k === 'del') { code = code.slice(0, -1); return draw(); }
      if (code.length >= LEN) return;
      code += k; msg.textContent = ''; draw();
      if (code.length < LEN) return;
      busy = true;
      try { await submit(code); }
      catch (e) {
        msg.textContent = t(e.message);
        dots.classList.remove('shake'); void dots.offsetWidth; dots.classList.add('shake');
      }
      code = ''; busy = false; draw();
    };
    const key = (k) => h('button', { type: 'button', class: 'lock-key', onclick: () => press(k) }, k);
    const el = h('div', { class: 'lock-box' },
      h('span', { class: 'lock-ic' }, icon('lock')),
      h('h2', {}, title), h('p', {}, sub || ''), dots, msg,
      h('div', { class: 'lock-pad' }, ['1', '2', '3', '4', '5', '6', '7', '8', '9'].map(key),
        cancel ? h('button', { type: 'button', class: 'lock-key text', onclick: cancel }, '取消') : h('span'),
        key('0'),
        h('button', { type: 'button', class: 'lock-key text', 'aria-label': t('刪除一個數字'), onclick: () => press('del') }, icon('back'))),
      bio ? h('button', { type: 'button', class: 'lock-link', onclick: bio }, t(`使用${t(bioName(S.settings.lockBioType))}`.trim())) : null,
      forgot ? h('button', { type: 'button', class: 'lock-link', onclick: forgot }, '忘記密碼？') : null);
    return { el, note: (s) => { msg.textContent = t(s); }, onKey: (e) => {
      if (/^\d$/.test(e.key)) press(e.key);
      else if (e.key === 'Backspace') press('del');
      else if (e.key === 'Escape') cancel?.();
      else if (e.key === 'Tab' || e.key === 'Enter' || e.key === ' ') return false;
      return true;
    } };
  }

  // 電腦鍵盤也能輸入；同時擋住底下畫面的快速鍵
  addEventListener('keydown', (e) => {
    if (!cur || document.querySelector('.call-ov') || e.metaKey || e.ctrlKey || e.altKey) return;
    if (!cur.onKey) { e.stopPropagation(); return; }
    if (cur.onKey(e)) e.preventDefault();
    e.stopPropagation();
  }, true);

  function show(view) { cur.onKey = view.onKey || null; cur.note = view.note || null; cur.el.replaceChildren(view.el); }
  function begin(state) {
    document.activeElement?.blur?.();
    if (typeof closeMenu === 'function') closeMenu();
    cur = { waiters: [], ...state, el: h('div', { class: 'lock-ov', role: 'dialog', 'aria-modal': 'true' }) };
    document.body.append(cur.el);
    root.classList.add('lock-on');
  }
  function finish(result) {
    if (!cur) return;
    const c = cur;
    cur = null;
    c.el.remove();
    root.classList.remove('lock-on');
    c.waiters.forEach((w) => w(result));
    if (result && S.active) { markRead(S.active); syncActive(); }
  }

  /** 設定新密碼：輸入兩次。proof 是目前的密碼（{ code } 或 { password }），第一次設定時不用 */
  function newCode(proof, cancel, done) {
    const first = (note) => {
      const v = pad({ title: '設定解鎖密碼', sub: note || '輸入 6 個數字', cancel, submit: async (a) => {
        show(pad({ title: '再輸入一次', sub: '確認剛才的 6 個數字', cancel, submit: async (b) => {
          if (a !== b) return first('兩次輸入不一樣，請重新設定');
          const { user } = await api('POST', '/api/me/passcode', { ...proof, newCode: b });
          S.me = user;
          done(b);
        } }));
      } });
      show(v);
    };
    first();
  }

  function forgotView(back, done) {
    const input = h('input', { class: 'input', type: 'password', autocomplete: 'current-password', 'aria-label': t('登入密碼') });
    const msg = h('div', { class: 'lock-msg', role: 'alert' });
    const btn = h('button', { class: 'btn primary', type: 'submit' }, '下一步');
    const form = h('form', { class: 'lock-box', onsubmit: async (e) => {
      e.preventDefault();
      if (!input.value || btn.disabled) return;
      btn.disabled = true;
      try {
        const password = input.value;
        // 先確認登入密碼正確，再請使用者輸入新的解鎖密碼
        await api('POST', '/api/me/passcode/owner', { password });
        newCode({ password }, back, done);
      } catch (err) { msg.textContent = t(err.message); btn.disabled = false; input.select(); }
    } },
      h('span', { class: 'lock-ic' }, icon('lock')), h('h2', {}, '忘記解鎖密碼'),
      h('p', {}, '輸入 Lian 帳號的登入密碼，就能重新設定解鎖密碼'), input, msg,
      h('div', { class: 'lock-row' }, h('button', { class: 'btn', type: 'button', onclick: back }, '返回'), btn),
      h('button', { type: 'button', class: 'lock-link', onclick: () => logout() }, '登出'));
    show({ el: form });
    input.focus();
  }

  /** 要求輸入解鎖密碼；通過回傳密碼（字串；用 Face ID 或指紋通過回傳 true），取消回傳 null。畫面已經在了就一起等同一次輸入 */
  function ask({ title, sub, app = false, chat = null }) {
    const bio = (app || chat) && bioOn();
    if (cur && !cur.verify) return Promise.resolve(null); // 正在設定密碼
    if (!cur) begin({ verify: true });
    // App 鎖不能取消；原本只是聊天室鎖的話，換成 App 鎖
    const redraw = !cur.title || (app && !cur.app);
    if (redraw) {
      cur.app = app; cur.title = title; cur.chat = chat;
      const cancel = app ? null : () => finish(null);
      cur.back = cancel;
      const main = () => show(pad({ title, sub, cancel, bio: bio ? () => bioUnlock(false) : null, forgot: () => forgotView(main, finish), submit: async (code) => {
        await api('POST', '/api/me/passcode/verify', { code });
        finish(code);
      } }));
      main();
      if (bio) bioUnlock(true);
    }
    return new Promise((resolve) => cur.waiters.push(resolve));
  }

  /** 還沒有解鎖密碼就先設定；回傳有沒有設定好 */
  function ensureCode() {
    if (S.me.hasPasscode) return Promise.resolve(true);
    if (cur) return Promise.resolve(false);
    return new Promise((resolve) => {
      const cancel = () => finish(null);
      begin({ back: cancel });
      cur.waiters.push((r) => resolve(!!r));
      newCode({}, cancel, finish);
    });
  }

  const askApp = () => ask({ app: true, title: 'Lian 已上鎖', sub: '輸入解鎖密碼' });
  const askChat = (chat) => ask({ chat: chat.id, title: `「${t(chatMeta(chat).name)}」已上鎖`, sub: '輸入解鎖密碼' });

  /** openChat 進聊天室前呼叫：沒上鎖或已解鎖就直接通過 */
  async function enter(chat) {
    if (!chat.locked || !S.me.hasPasscode || (openId === chat.id && S.active === chat.id)) return true;
    if (!(await askChat(chat))) return false;
    if (!S.chats.has(chat.id)) return false;
    openId = chat.id;
    return true;
  }

  async function toggleChat(chat) {
    const c = S.chats.get(chat.id);
    if (!c) return;
    if (c.locked) {
      const code = await ask({ title: '取消上鎖', sub: '輸入解鎖密碼' });
      if (!code) return;
      await patchChat(c.id, { locked: false, code });
      if (!S.chats.get(c.id)?.locked) toast('已取消上鎖');
      return;
    }
    if (!(await ensureCode())) return;
    if (S.active === c.id) openId = c.id; // 正在看的聊天室不用馬上再輸入一次
    await patchChat(c.id, { locked: true });
    if (S.chats.get(c.id)?.locked) toast('聊天室已上鎖');
  }

  const chatNeedsLock = () => !!(S.active && S.me?.hasPasscode && S.chats.get(S.active)?.locked);

  function onHide() {
    if (!S.me || cur) return;
    hidAt = Date.now();
    // 切到背景就先把畫面隱藏，讓多工畫面的縮圖盡量不露出內容
    if (appOn() || chatNeedsLock()) root.classList.add('lock-cover');
  }
  function onReturn() {
    // hidAt 是 0 代表離開時就在鎖定畫面（例如辨識視窗蓋上來），剛解鎖不用再問一次
    if (!cur && hidAt && Date.now() - hidAt >= graceMs()) {
      if (appOn()) askApp();
      else if (chatNeedsLock()) relockChat();
    }
    root.classList.remove('lock-cover');
    hidAt = 0;
  }
  function relockChat() {
    const id = S.active;
    askChat(S.chats.get(id)).then((ok) => {
      if (ok || S.active !== id || !S.me) return;
      closeAllModals();
      document.querySelectorAll('.lightbox').forEach((x) => x.remove());
      closeChat();
    });
  }

  // 重新整理（換語言、自動更新）不用再輸入一次：記下離開的時間，在寬限時間內就略過。
  // sessionStorage 在 App 關掉後就沒了，所以重新打開 App 一定會問。
  addEventListener('pagehide', () => {
    try {
      if (S.me && !cur && appOn()) sessionStorage.setItem(STAMP, String(hidAt || Date.now()));
      else sessionStorage.removeItem(STAMP);
    } catch { /* 無痕模式 */ }
  });
  function onBoot() {
    let left = 0;
    try { left = Number(sessionStorage.getItem(STAMP)) || 0; sessionStorage.removeItem(STAMP); } catch { /* ignore */ }
    if (!appOn()) return;
    if (left && Date.now() - left < Math.max(graceMs(), 10000)) return;
    askApp();
  }

  /** 登出時收掉 */
  function reset() {
    openId = null;
    root.classList.remove('lock-cover');
    if (cur) finish(null);
  }
  /** Android 返回鍵：可以取消就取消；App 鎖不能取消，回傳 false 讓 App 退到背景 */
  function back() {
    if (!cur?.back) return false;
    cur.back(); return true;
  }

  /** 設定頁的 Face ID／指紋開關；舊版 App 沒有外掛就提示更新 */
  function bioRow(redraw) {
    if (!NATIVE || !S.me.hasPasscode) return null;
    const P = bioPlugin();
    if (!P?.available) return h('p', { class: 'push-why sound-note' }, '更新 Lian App 後，可以用 Face ID 或指紋解鎖。');
    const name = h('div', { class: 'row-label' });
    const label = (type, sub) => name.replaceChildren(t(`用${t(bioName(type))}解鎖`), h('small', {}, sub));
    const box = h('input', { type: 'checkbox', checked: bioOn(), disabled: true, onchange: async () => {
      if (!box.checked) { S.settings.lockBio = 0; saveSettings(); return redraw(); }
      const info = await P.available().catch(() => null);
      if (info?.available && await ask({ title: '密碼鎖', sub: '輸入解鎖密碼' })) {
        const r = await bioAsk('開啟生物辨識解鎖');
        if (r?.ok) { S.settings.lockBio = S.me.id; S.settings.lockBioType = info.type; saveSettings(); }
        else if (r?.code !== 'cancel') toast('辨識沒有通過，請再試一次');
      }
      redraw();
    } });
    label('', '');
    P.available().then((i) => {
      box.disabled = !i.available && !bioOn();
      label(i.type, i.available ? '比對由手機完成，Lian 不會拿到你的臉部或指紋資料' : '請先在手機的系統設定裡設定，並允許 Lian 使用');
    }).catch(() => {});
    return h('label', { class: 'toggle-row' }, name, h('span', { class: 'switch' }, box, h('span')));
  }

  function settingsCard() {
    const has = S.me.hasPasscode;
    const redraw = () => { if (S.view === 'settings') renderSettings(); };
    const box = h('input', { type: 'checkbox', checked: appOn(), onchange: async () => {
      const on = box.checked;
      const ok = on ? await ensureCode() : await ask({ title: '密碼鎖', sub: '輸入解鎖密碼' });
      if (ok) { S.settings.appLock = on; saveSettings(); }
      redraw();
    } });
    return h('div', { class: 'card' }, h('h4', {}, '密碼鎖'),
      h('label', { class: 'toggle-row' },
        h('div', { class: 'row-label' }, '打開 Lian 時要輸入密碼', h('small', {}, '只套用在這台裝置')),
        h('span', { class: 'switch' }, box, h('span'))),
      bioRow(redraw),
      has ? h('div', { class: 'field' }, h('span', {}, '離開多久後上鎖'), h('div', { class: 'seg' },
        [[0, '立即'], [1, '1 分鐘'], [5, '5 分鐘'], [30, '30 分鐘']].map(([v, label]) =>
          h('button', { class: (S.settings.lockAfter ?? 1) === v ? 'on' : '', onclick: () => { S.settings.lockAfter = v; saveSettings(); redraw(); } }, label)))) : null,
      h('p', { class: 'push-why sound-note' }, '單一聊天室：打開聊天室，點上方的名字，再按「上鎖」。'),
      h('p', { class: 'push-why sound-note' }, '上鎖的聊天室不會在列表、通知、搜尋、標籤和相簿頁顯示內容。'),
      has ? h('div', { class: 'btn-row', style: { marginTop: '12px' } },
        appOn() ? h('button', { class: 'btn small', onclick: askApp }, '現在上鎖') : null,
        h('button', { class: 'btn small', onclick: async () => {
          const code = await ask({ title: '變更解鎖密碼', sub: '輸入目前的解鎖密碼' });
          if (!code) return;
          const cancel = () => finish(null);
          begin({ back: cancel });
          cur.waiters.push((r) => r && toast('解鎖密碼已更新'));
          newCode({ code }, cancel, finish);
        } }, '變更解鎖密碼'),
        h('button', { class: 'btn small', onclick: async () => {
          if (!(await confirmBox('確定要移除解鎖密碼嗎？所有上鎖的聊天室都會解鎖。'))) return;
          const code = await ask({ title: '移除解鎖密碼', sub: '輸入解鎖密碼' });
          if (!code) return;
          try {
            const { user } = await api('POST', '/api/me/passcode/remove', { code });
            S.me = user; S.settings.appLock = false; S.settings.lockBio = 0; saveSettings(); toast('解鎖密碼已移除');
          } catch (e) { toast(e.message); }
          redraw();
        } }, '移除解鎖密碼')) : null);
  }

  return { up, back, reset, enter, toggleChat, onBoot, onHide, onReturn, settingsCard };
})();
