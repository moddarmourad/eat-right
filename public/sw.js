/*
 * Sportlab service worker: lets the app install and open offline.
 * - Page loads: network first, fall back to the cached app when offline.
 * - Static files (scripts, icons, styles, fonts): serve cached copy, refresh in the background.
 * - Account, payment and other /api/ calls are never cached.
 */
const VERSION = 'sportlab-v10';
const APP_SHELL = [
  '/index.html',
  '/workout-generator.js',
  '/food-diary.js',
  '/wellness.js',
  '/friends.js',
  '/manifest.webmanifest',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/apple-touch-icon.png'
];
const CACHEABLE_HOSTS = ['cdn.tailwindcss.com', 'fonts.googleapis.com', 'fonts.gstatic.com'];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(VERSION).then(cache => cache.addAll(APP_SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(key => key !== VERSION).map(key => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  const sameOrigin = url.origin === self.location.origin;

  if (sameOrigin && (url.pathname.startsWith('/api/') || url.pathname.startsWith('/_next/'))) return;
  // Video is streamed with range requests; let the browser handle it directly.
  if (sameOrigin && url.pathname.startsWith('/media/')) return;
  if (!sameOrigin && !CACHEABLE_HOSTS.includes(url.hostname)) return;

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then(response => {
          if (response.ok && sameOrigin && url.pathname === '/index.html') {
            const copy = response.clone();
            caches.open(VERSION).then(cache => cache.put('/index.html', copy));
          }
          return response;
        })
        .catch(() => caches.match(request).then(hit => hit || caches.match('/index.html')))
    );
    return;
  }

  event.respondWith(
    caches.open(VERSION).then(cache =>
      cache.match(request).then(cached => {
        const network = fetch(request)
          .then(response => {
            if (response.ok || response.type === 'opaque') cache.put(request, response.clone());
            return response;
          })
          .catch(() => cached);
        return cached || network;
      })
    )
  );
});

// Tapping a reminder notification opens (or focuses) Sportlab.
self.addEventListener('notificationclick', event => {
  event.notification.close();
  const target = (event.notification.data && event.notification.data.url) || '/index.html';
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(windows => {
    const open = windows.find(client => new URL(client.url).origin === self.location.origin);
    if (open) return open.focus();
    return self.clients.openWindow(target);
  }));
});
