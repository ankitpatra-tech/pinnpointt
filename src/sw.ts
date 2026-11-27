/// <reference lib="webworker" />

const CACHE_NAME = 'pinnpointt-v5';
const sw = self as unknown as ServiceWorkerGlobalScope;

sw.addEventListener('install', () => {
  sw.skipWaiting();
});

sw.addEventListener('activate', (event: ExtendableEvent) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.map((key) => caches.delete(key))))
      .then(() => sw.clients.claim()),
  );
});

// Strict network-first strategy so cached mobile PWA shells never trap users on old bundles
sw.addEventListener('fetch', (event: FetchEvent) => {
  if (event.request.method !== 'GET') return;

  const url = new URL(event.request.url);
  if (url.pathname.startsWith('/ws') || url.pathname.startsWith('/socket.io')) {
    return;
  }

  const isHtmlOrNav =
    event.request.mode === 'navigate' ||
    url.pathname === '/' ||
    url.pathname.startsWith('/app') ||
    url.pathname.endsWith('.html');

  const networkReq = isHtmlOrNav
    ? new Request(event.request, { cache: 'no-store' })
    : event.request;

  event.respondWith(
    fetch(networkReq)
      .then((response) => {
        if (!response || response.status !== 200 || response.type !== 'basic') {
          return response;
        }
        const responseClone = response.clone();
        caches.open(CACHE_NAME).then((cache) => cache.put(event.request, responseClone));
        return response;
      })
      .catch(async () => {
        const cached = await caches.match(event.request);
        return cached || Response.error();
      }),
  );
});
