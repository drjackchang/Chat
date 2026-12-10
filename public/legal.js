// 從伺服器設定填入營運者名稱與聯絡方式
fetch('/api/config').then((r) => r.json()).then((c) => {
  for (const el of document.querySelectorAll('[data-k="operator"]')) el.textContent = c.operatorName || c.name || 'Lian';
  for (const el of document.querySelectorAll('[data-k="name"]')) el.textContent = c.name || 'Lian';
  for (const el of document.querySelectorAll('[data-k="contact"]')) {
    if (c.contactEmail) { el.textContent = c.contactEmail; el.href = 'mailto:' + c.contactEmail; }
    else el.replaceWith(document.createTextNode(document.documentElement.lang === 'en' ? 'the admin listed in the app under Settings → About & support' : 'App 內「設定 → 關於與支援」所列的管理員'));
  }
}).catch(() => {});
