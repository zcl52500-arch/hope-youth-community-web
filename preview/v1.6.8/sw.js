const scope = new URL(self.registration.scope);
const cachePrefix = 'hope-pwa:' + scope.pathname + ':';
const cacheName = cachePrefix + '98ebfe42067ea177';
const shell = [
  'index.html', 'styles.css', 'app.mjs', 'feedback.mjs', 'opportunities.mjs', 'opportunity-view.mjs', 'action-state.mjs', 'data.mjs', 'expressions.mjs', 'attachments.mjs', 'connections.mjs', 'social.mjs', 'messages.mjs', 'practice.mjs', 'pwa.mjs', 'manifest.webmanifest',
  'icons/hope-192.png', 'icons/hope-512.png', 'brand/hope-logo.png'
].map(path => new URL(path, scope).href);
const entry = shell[0];
const shellUrls = new Set(shell);

self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(shell.map(url => new Request(url, {cache: 'reload'})))));
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith(cachePrefix) && key !== cacheName).map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});
self.addEventListener('message', event => {
  if (event.data === 'ACTIVATE_UPDATE') self.skipWaiting();
});
self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || request.headers.has('Authorization')) return;
  const url = new URL(request.url);
  if (url.origin !== scope.origin || url.search || url.hash) return;
  const destination = request.mode === 'navigate' && (url.href === entry || url.href === scope.href) ? entry : request.url;
  if (!shellUrls.has(destination)) return;
  event.respondWith((async () => {
    const cache = await caches.open(cacheName);
    return (await cache.match(destination)) ?? fetch(request);
  })());
});
