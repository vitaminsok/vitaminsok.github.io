// Lightweight read-only Service Worker for Vita (static assets only; strict network-first HTML & JSON).
const STATIC_CACHE = "vita-static-v1";
const SITE_SHORT_NAME = "Vita";
const STATIC_PRECACHE = ["/assets/icon-192.png", "/assets/icon-512.png", "/assets/icon.svg", "/assets/og.png"];
const OFFLINE_HTML = "<!DOCTYPE html><html lang=\"en\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width, initial-scale=1\"><meta name=\"theme-color\" content=\"#081412\"><title>Offline | Vita</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;padding:1.5rem;font:16px/1.6 -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:#081412;color:#F1F5F9}.card{max-width:28rem;background:#0F211E;border:1px solid #1D3E39;border-radius:14px;padding:1.5rem 1.75rem}h1{margin:0 0 .5rem;font-size:1.35rem;color:#2DD4BF}p{margin:.5rem 0 1rem;color:#94A3B8}a{display:inline-block;background:#2DD4BF;color:#081412;text-decoration:none;font-weight:700;padding:.48rem 1rem;border-radius:999px}</style></head><body><main class=\"card\"><h1>You are offline — Vita</h1><p>Live pages and JSON snapshots stay network-first so stale data never sticks. Reconnect and try again.</p><a href=\"/\">Retry</a></main></body></html>";
const STATIC_EXT_RE = /\.(?:png|svg|ico|webp|jpe?g|css|woff2?)$/i;

function isJsonOrFeed(url, req) {
  const accept = (req.headers && req.headers.get('accept')) || '';
  return (
    url.pathname === '/network_snapshot.json' ||
    url.pathname.endsWith('.json') ||
    url.pathname.endsWith('.xml') ||
    url.pathname === '/llms.txt' ||
    url.pathname === '/robots.txt' ||
    accept.includes('application/json')
  );
}

function isHtmlRequest(url, req) {
  const accept = (req.headers && req.headers.get('accept')) || '';
  return (
    req.mode === 'navigate' ||
    accept.includes('text/html') ||
    url.pathname.endsWith('/') ||
    url.pathname.endsWith('.html')
  );
}

function isStaticAsset(pathname) {
  if (pathname === '/sw.js' || pathname === '/manifest.json') {
    return false;
  }
  return STATIC_EXT_RE.test(pathname);
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(STATIC_CACHE)
      .then((cache) => Promise.all(STATIC_PRECACHE.map((u) => cache.add(u).catch(() => null))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== STATIC_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') {
    return;
  }
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || url.pathname === '/sw.js') {
    return;
  }

  if (isJsonOrFeed(url, req)) {
    const accept = (req.headers && req.headers.get('accept')) || '';
    const isJson = url.pathname.endsWith('.json') || accept.includes('application/json');
    const netReq = req.mode === 'navigate'
      ? fetch(req)
      : fetch(req.url, { cache: 'no-cache', credentials: 'same-origin' });
    event.respondWith(
      netReq.catch(() => {
        if (isJson) {
          return new Response(
            JSON.stringify({
              offline: true,
              error: 'Network unavailable; live JSON snapshots are network-first so stale data never sticks.',
              path: url.pathname
            }),
            {
              status: 503,
              statusText: 'Service Unavailable',
              headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
            }
          );
        }
        return new Response('Offline: ' + SITE_SHORT_NAME + ' feed unavailable.', {
          status: 503,
          statusText: 'Service Unavailable',
          headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }
        });
      })
    );
    return;
  }

  if (isHtmlRequest(url, req)) {
    const netReq = req.mode === 'navigate'
      ? fetch(req)
      : fetch(req.url, { cache: 'no-cache', credentials: 'same-origin' });
    event.respondWith(
      netReq.catch(() => new Response(OFFLINE_HTML, {
        status: 503,
        statusText: 'Service Unavailable',
        headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }
      }))
    );
    return;
  }

  if (isStaticAsset(url.pathname)) {
    event.respondWith(
      caches.open(STATIC_CACHE).then((cache) =>
        cache.match(req).then((cached) => {
          if (cached) {
            return cached;
          }
          return fetch(req)
            .then((res) => {
              if (res && res.ok && res.type === 'basic') {
                cache.put(req, res.clone());
              }
              return res;
            })
            .catch(() => new Response('', {
              status: 503,
              statusText: 'Service Unavailable',
              headers: { 'Cache-Control': 'no-store' }
            }));
        })
      )
    );
  }
});
