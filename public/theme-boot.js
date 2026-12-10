'use strict';
// 在畫面出來前先套用使用者選的介面風格，避免切換時閃一下（CSP 不允許行內 script，所以獨立成檔）
(() => {
  try {
    const s = JSON.parse(localStorage.getItem('linkup.settings') || '{}');
    const css = { neon: '/theme-neon.css', paper: '/theme-paper.css' }[s.style];
    if (css) document.getElementById('style-sheet').setAttribute('href', css);
    document.documentElement.dataset.style = css ? s.style : 'clean';
  } catch { /* 用預設 */ }
})();
