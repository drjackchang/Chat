// 從螢幕左邊緣往右滑回上一頁（像 iPhone 一般 App）。
// 在聊天室裡：聊天畫面跟著手指往右移、露出底下的聊天列表，放開時滑過約三分之一（或甩得夠快）就關閉聊天室，否則彈回。
// 其他情況（資訊欄、對話框、圖片、選單…）：左邊出現返回箭頭，拉夠遠放開就交給 handleBack，一次關一層，跟 Android 返回鍵一樣。
(() => {
  const EDGE = 24;      // 從離左邊幾 px 內開始才算
  const TRIGGER = 80;   // 箭頭模式：拉多遠才觸發
  if (!matchMedia('(pointer: coarse)').matches && !('ontouchstart' in window)) return;
  let g = null; // 進行中的手勢
  // 現在按返回只會關掉聊天室（上面沒有其他東西蓋著）→ 可以用跟著手指移動的方式
  function chatOnly() {
    if (typeof S === 'undefined' || !S.me || !S.active || innerWidth > 760) return false;
    if (S.menu || S.showInfo || document.querySelector('.call-ov, .lightbox, .overlay')) return false;
    if (R.composer && R.composer.querySelector('.picker')) return false;
    if (R.searchBar && !R.searchBar.classList.contains('hidden')) return false;
    return true;
  }
  // 沒有東西可以返回時不攔截（例如已在聊天列表首頁）
  function canBack() {
    if (typeof S === 'undefined' || !S.me) return false;
    if (document.querySelector('.call-ov, .lock-ov')) return false;
    return !!(S.menu || S.active || S.showInfo || S.view !== 'chats' || document.querySelector('.lightbox, .overlay'));
  }
  function shell() { return document.querySelector('.shell'); }
  function arrow() {
    const a = document.createElement('div');
    a.className = 'swipe-arrow';
    a.innerHTML = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"/></svg>';
    document.body.append(a);
    return a;
  }
  document.addEventListener('touchstart', (e) => {
    if (g || e.touches.length !== 1) return;
    const p = e.touches[0];
    if (p.clientX > EDGE || !canBack()) return;
    // 在可以左右捲動的東西上（例如貼圖分頁）不攔截
    if (e.target.closest?.('input[type=range], .lightbox img, .stk-stage, canvas')) return;
    g = { x0: p.clientX, y0: p.clientY, t0: Date.now(), dx: 0, lastX: p.clientX, lastT: Date.now(), v: 0, mode: null };
  }, { passive: true });
  document.addEventListener('touchmove', (e) => {
    if (!g) return;
    const p = e.touches[0];
    const dx = p.clientX - g.x0, dy = p.clientY - g.y0;
    if (!g.mode) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      // 先往上下滑就是捲動，放掉
      if (Math.abs(dy) > Math.abs(dx) || dx < 0) { g = null; return; }
      g.mode = chatOnly() ? 'chat' : 'arrow';
      if (g.mode === 'chat') {
        g.main = R.main; g.sh = shell();
        g.sh.classList.add('edge-peek');
        g.main.style.transition = 'none';
        document.activeElement?.blur?.(); // 收起鍵盤，不然畫面高度會一直變
      } else g.arrow = arrow();
    }
    e.preventDefault();
    const now = Date.now();
    g.v = (p.clientX - g.lastX) / Math.max(1, now - g.lastT); g.lastX = p.clientX; g.lastT = now;
    g.dx = Math.max(0, dx);
    if (g.mode === 'chat') {
      g.main.style.transform = `translate3d(${g.dx}px,0,0)`;
      g.sh.style.setProperty('--peek', String(Math.min(1, g.dx / innerWidth)));
    } else {
      const k = Math.min(1, g.dx / TRIGGER);
      g.arrow.style.transform = `translate3d(${Math.min(g.dx, TRIGGER) * 0.6 - 44}px, ${p.clientY - 22}px, 0) scale(${0.7 + 0.3 * k})`;
      g.arrow.style.opacity = String(0.35 + 0.65 * k);
      g.arrow.classList.toggle('ready', g.dx >= TRIGGER);
    }
  }, { passive: false });
  function end(cancel) {
    if (!g) return;
    const cur = g; g = null;
    if (!cur.mode) return;
    if (cur.mode === 'arrow') {
      cur.arrow.remove();
      if (!cancel && cur.dx >= TRIGGER && typeof handleBack === 'function') handleBack();
      return;
    }
    const go = !cancel && (cur.dx > innerWidth * 0.33 || (cur.v > 0.5 && cur.dx > 40));
    const m = cur.main;
    m.style.transition = 'transform .22s cubic-bezier(.2,.7,.3,1)';
    m.style.transform = go ? `translate3d(${innerWidth}px,0,0)` : 'translate3d(0,0,0)';
    cur.sh.style.setProperty('--peek', go ? '1' : '0');
    let done = false;
    const finish = () => {
      if (done) return; done = true;
      m.removeEventListener('transitionend', finish);
      if (go && S.active) closeChat();
      m.style.transition = ''; m.style.transform = '';
      cur.sh.classList.remove('edge-peek'); cur.sh.style.removeProperty('--peek');
    };
    m.addEventListener('transitionend', finish);
    setTimeout(finish, 320);
  }
  document.addEventListener('touchend', () => end(false), { passive: true });
  document.addEventListener('touchcancel', () => end(true), { passive: true });
})();
