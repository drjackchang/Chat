'use strict';
// 在畫面出來前先套用使用者選的介面風格，避免切換時閃一下（CSP 不允許行內 script，所以獨立成檔）
(() => {
  try {
    const s = JSON.parse(localStorage.getItem('linkup.settings') || '{}');
    const css = { neon: '/theme-neon.css?v=29', paper: '/theme-paper.css?v=27' }[s.style];
    if (css) document.getElementById('style-sheet').setAttribute('href', css);
    document.documentElement.dataset.style = css ? s.style : 'clean';
  } catch { /* 用預設 */ }
})();

// 手機／平板（含折疊機）：鍵盤打開時 iOS 會把整頁往上推，標題列被切掉、訊息區被擠掉。
// 改成讓整個 App 貼齊「看得到的範圍」（visualViewport），標題列固定在上、輸入框貼在鍵盤上方。
(() => {
  const vv = window.visualViewport;
  if (!vv || !matchMedia('(pointer: coarse)').matches) return;
  const root = document.documentElement;
  let raf = 0;
  const fit = () => {
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(() => {
      root.style.setProperty('--vv-h', Math.round(vv.height) + 'px');
      root.style.setProperty('--vv-top', Math.round(vv.offsetTop) + 'px');
      // 鍵盤是否打開：可視高度明顯小於整個視窗
      root.classList.toggle('kb-open', window.innerHeight - vv.height > 120 || screen.height - vv.height > 260);
    });
  };
  root.classList.add('vv');
  vv.addEventListener('resize', fit);
  vv.addEventListener('scroll', fit);
  fit();
})();

// 折疊機（iPhone Duo 外螢幕）等裝置：狀態列和相機可能在螢幕的左側或右側，
// 只有一邊的安全區特別寬。量出兩邊的安全區，寬的那一邊放直立的分頁列（html.side-l / html.side-r）。
// 兩邊一樣寬（一般 iPhone 橫拿）就不算，照原本版面左右各自避開。
(() => {
  const root = document.documentElement;
  const probe = document.createElement('div');
  probe.setAttribute('aria-hidden', 'true');
  probe.style.cssText = 'position:fixed;top:0;left:0;width:0;height:0;visibility:hidden;pointer-events:none;' +
    'padding-left:env(safe-area-inset-left);padding-right:env(safe-area-inset-right)';
  root.appendChild(probe);
  let raf = 0;
  const check = () => {
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(() => {
      const cs = getComputedStyle(probe);
      const l = parseFloat(cs.paddingLeft) || 0, r = parseFloat(cs.paddingRight) || 0;
      const side = r >= 40 && r - l >= 20 ? 'r' : l >= 40 && l - r >= 20 ? 'l' : '';
      root.classList.toggle('side-r', side === 'r');
      root.classList.toggle('side-l', side === 'l');
      root.style.setProperty('--side-w', Math.round(Math.max(l, r)) + 'px');
    });
  };
  addEventListener('resize', check);
  addEventListener('orientationchange', check);
  addEventListener('load', check);
  addEventListener('pageshow', check);
  window.visualViewport?.addEventListener('resize', check);
  // App 剛開時 WebView 還沒拿到安全區（都是 0），稍後再量一次
  check();
  setTimeout(check, 300);
  setTimeout(check, 1200);
})();
