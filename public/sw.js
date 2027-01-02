// Lian Service Worker：離線快取 + Web Push 推播通知
const CACHE = 'lian-v78';
const SHELL = ['/', '/index.html', '/style.css', '/theme-neon.css', '/theme-paper.css', '/theme-boot.js', '/i18n.js', '/app.js', '/people.js', '/push.js', '/native.js', '/safety.js', '/bgremove.js', '/stickers.js', '/location.js', '/albums.js', '/storage.js', '/tags.js', '/events.js', '/share.js', '/chatbg.js', '/swipeback.js', '/lock.js', '/qr.js', '/sounds.js', '/calls.js', '/badge-96.png', '/shared.css', '/icon-192.png', '/manifest.webmanifest'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  // 從其他 App 分享進來（manifest 的 share_target）：先收進快取，再打開 App 讓使用者選聊天室
  if (e.request.method === 'POST' && url.origin === location.origin && url.pathname === '/share-target') {
    e.respondWith((async () => {
      try {
        const fd = await e.request.formData();
        await caches.delete('lian-share');
        const c = await caches.open('lian-share');
        const files = fd.getAll('files').filter((f) => f && typeof f !== 'string' && f.size);
        for (let i = 0; i < files.length; i++) {
          await c.put('/__share/file/' + i, new Response(files[i], { headers: { 'content-type': files[i].type || 'application/octet-stream', 'x-name': encodeURIComponent(files[i].name || 'file') } }));
        }
        const meta = { title: fd.get('title') || '', text: fd.get('text') || '', url: fd.get('url') || '', files: files.length };
        await c.put('/__share/meta', new Response(JSON.stringify(meta), { headers: { 'content-type': 'application/json' } }));
      } catch { /* 收不到就只打開 App */ }
      return Response.redirect('/?share=1', 303);
    })());
    return;
  }
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/uploads/') || url.pathname.startsWith('/vendor/') || url.pathname === '/ws') return;
  e.respondWith(
    fetch(e.request).then((res) => {
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put(e.request, copy));
      return res;
    }).catch(() => caches.match(e.request).then((r) => r || caches.match('/index.html')))
  );
});

// ── 推播
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { body: e.data && e.data.text() }; }
  e.waitUntil((async () => {
    if (typeof d.badge === 'number' && self.navigator.setAppBadge) self.navigator.setAppBadge(d.badge).catch(() => {});
    // 使用者正在看 Lian 時不跳通知（App 內會即時顯示）；測試通知例外
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    // Safari（iPhone、Mac）規定每則推播都要跳通知，沒跳幾次就會取消這台裝置的推播
    const safari = /AppleWebKit/.test(navigator.userAgent) && !/Chrome|Chromium|Android/.test(navigator.userAgent);
    if (!d.test && !safari && wins.some((w) => w.visibilityState === 'visible' && w.focused)) return;
    await self.registration.showNotification(d.title || 'Lian', {
      body: d.body || '你有一則新訊息',
      icon: d.icon || '/icon-192.png',
      badge: '/badge-96.png',
      tag: d.tag || 'linkup',
      renotify: true,
      data: { chatId: d.chatId || null, open: d.open || null },
      // 來電：通知停留到使用者處理，並持續震動
      requireInteraction: !!d.call,
      vibrate: d.call ? [500, 250, 500, 250, 500, 250, 500] : [120, 60, 120],
    });
  })());
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const { chatId, open } = e.notification.data || {};
  e.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const w of wins) {
      if ('focus' in w) {
        await w.focus();
        if (open === 'friends') w.postMessage({ type: 'open-friends' });
        if (chatId) w.postMessage({ type: 'open-chat', chatId });
        return;
      }
    }
    await self.clients.openWindow(chatId ? `/?chat=${chatId}` : open === 'friends' ? '/?open=friends' : '/');
  })());
});

// 推播服務更換訂閱時，通知開著的頁面重新註冊
self.addEventListener('pushsubscriptionchange', (e) => {
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then((ws) => ws.forEach((w) => w.postMessage({ type: 'push-resubscribe' }))));
});
