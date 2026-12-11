'use strict';
// 在畫面出來前先套用使用者選的介面風格，避免切換時閃一下（CSP 不允許行內 script，所以獨立成檔）
(() => {
  try {
    const s = JSON.parse(localStorage.getItem('linkup.settings') || '{}');
    const css = { neon: '/theme-neon.css?v=27', paper: '/theme-paper.css?v=27' }[s.style];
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
