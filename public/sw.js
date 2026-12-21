// Network-first for the app shell, cache-first for static assets. API calls are never cached.
const CACHE = 'oyal-v29'; // bumping this purges older caches
const SHELL = ['/', '/index.html', '/manifest.webmanifest', '/icon-192.png', '/fonts/Satoshi-Variable.woff2'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.pathname.startsWith('/api/')) return;
  if (url.origin === location.origin && (url.pathname.startsWith('/assets/') || url.pathname.startsWith('/img/') || url.pathname.startsWith('/oyo/') || url.pathname.startsWith('/fonts/'))) {
    e.respondWith(
      caches.match(e.request).then(
        (hit) =>
          hit ||
          fetch(e.request).then((res) => {
            // Never cache a fallback page under an asset's name (a missing file comes back as index.html).
            if (res.ok && !(res.headers.get('content-type') || '').includes('text/html')) {
              const copy = res.clone();
              caches.open(CACHE).then((c) => c.put(e.request, copy));
            }
            return res;
          }),
      ),
    );
    return;
  }
  // Only app routes (no file extension) go through the worker. Files such as the
  // .shortcut download must reach the browser untouched — iOS can't save downloads
  // that pass through a service worker.
  const isAppRoute = !/\.[a-z0-9]+$/i.test(url.pathname) || url.pathname.endsWith('.html');
  if (e.request.mode === 'navigate' && url.origin === location.origin && isAppRoute) {
    e.respondWith(
      // Always revalidate the app shell so a new deploy shows up on the next open.
      fetch(url.href, { cache: 'no-store', credentials: 'same-origin' })
        .then((res) => {
          if (res.ok && (res.headers.get('content-type') || '').includes('text/html')) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put('/index.html', copy));
          }
          return res;
        })
        .catch(() => caches.match('/index.html')),
    );
    return;
  }
  if (url.hostname.includes('fonts.g')) {
    e.respondWith(
      caches.match(e.request).then(
        (hit) =>
          hit ||
          fetch(e.request).then((res) => {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(e.request, copy));
            return res;
          }),
      ),
    );
  }
});
