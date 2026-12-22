// GRS Safety service worker.
// Deliberately caches NOTHING from the live app: every page, script and API
// call always comes fresh from the server, so a deploy can never be masked by
// a stale copy. Its only job is to show a friendly page when a phone opens
// the app with no signal.
const CACHE = 'grs-offline-v1';
const OFFLINE = '/offline.html';

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.add(new Request(OFFLINE, { cache: 'reload' }))));
  self.skipWaiting();
});

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', e => {
  if (e.request.mode !== 'navigate') return;   // scripts, API calls, photo uploads: untouched
  e.respondWith(fetch(e.request).catch(async () =>
    (await caches.match(OFFLINE)) || Response.error()));
});
