// VERSION and FILES are put in front by the server. All files of a version are stored together, or none are.
self.addEventListener('install', (e) =>
  e.waitUntil(
    (async () => {
      const c = await caches.open(VERSION);
      await c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })));
      await self.skipWaiting();
    })(),
  ),
);
self.addEventListener('activate', (e) =>
  e.waitUntil(
    (async () => {
      for (const k of await caches.keys()) if (k !== VERSION) await caches.delete(k);
      await self.clients.claim();
    })(),
  ),
);
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (
    e.request.method !== 'GET' ||
    u.origin !== location.origin ||
    u.pathname.startsWith('/api/') ||
    u.pathname === '/sw.js'
  )
    return;
  e.respondWith(
    (async () =>
      (await (
        await caches.open(VERSION)
      ).match(e.request.mode === 'navigate' ? '/' : e.request, { ignoreSearch: true })) ??
      fetch(e.request))(),
  );
});
