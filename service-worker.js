// service-worker.js (lite but robust)
const VERSION = 'v53'; // bump on every release (v48 was v1.1, v51 v1.2, v52 v1.2.1; v49 and v50 existed only on the v1.2 branch)
const CACHE_NAME = `cipherbrick-shell-${VERSION}`;
const RUNTIME = `cipherbrick-runtime-${VERSION}`;

const APP_SHELL = [
  './',
  './index.html',
  './help.html',
  './manifest.json',
  // styles & libs
  './css/bootstrap.min.css',
  './css/style.css',
  './js/bootstrap.bundle.min.js',
  './js/html5-qrcode.min.js',
  './js/qrcode.min.js',
  // your app modules (adjust if you add/remove modules)
  './js/help.js',
  './js/modules/app.js',
  './js/modules/i18n.js',
  './js/modules/ui.js',
  './js/modules/crypto.js',
  './js/modules/audio.js',
  './js/modules/qr.js',
  './js/modules/session.js',
  './js/modules/settings.js',
  './js/modules/clipboard.js',
  './js/modules/validation.js',
  './js/modules/keyexchange.js',
  './js/modules/wizard.js',
  './js/modules/hardwarekey.js',
  './js/modules/mode.js',
  './js/modules/p256.js',
  './js/modules/random.js',
  './js/modules/version.js',
  './js/modules/wordlist.js',
  './js/modules/audiotransmission.js',
  './js/modules/base64.js',
  './js/modules/payload.js',
  './js/modules/qrmodal.js',
  './js/modules/permissions.js',
  './js/modules/ggwave-api.js',
  './js/modules/ggwave-loader.js',
  // app entry point
  './js/script.js',
  // ggwave (only the one you actually use)
  './js/ggwave.capi.singlefile.js',
  // ggwave AudioWorklet processor (same-origin module, not a blob — CSP-safe)
  './js/ggwave-worklet.js',
  // language files (precache so first offline load has all languages)
  './lang/en.json',
  './lang/es.json',
  './lang/fr.json',
  './lang/de.json',
  './lang/it.json',
  './lang/pt.json',
  './lang/ru.json',
  './lang/ja.json',
  './lang/zh-CN.json',
  // icons & images
  './icons/icon-16.png',
  './icons/icon-32.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon-180.png',
  './favicon.ico',
  './img/logo.png',
  // help page screenshots (needed for offline help.html)
  './img/help/app-main.png',
  './img/help/decrypt-receive.png',
  './img/help/encrypt-done.png',
  './img/help/encrypt-filled.png',
  './img/help/hkpm-ui.png',
  './img/help/qr-output.png',
  './img/help/settings-mode.png',
  './img/help/wizard-done.png',
  './img/help/wizard-exchange.png',
  './img/help/wizard-manage-keys.png',
  './img/help/wizard-step1.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((c) => c.addAll(APP_SHELL)));
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => ![CACHE_NAME, RUNTIME].includes(k)).map(k => caches.delete(k)));
    if ('navigationPreload' in self.registration) await self.registration.navigationPreload.enable();
    await self.clients.claim();
  })());
});

// small helper
const sameOrigin = (req) => new URL(req.url).origin === self.location.origin;

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  // 1) page navigations → cache-first when offline, network otherwise.
  // Using cache-first avoids the iOS system "turn off airplane mode" dialog that fires
  // when fetch() is attempted on a navigation request with no connectivity.
  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      // Serve the page that was asked for (help.html has its own precached copy);
      // anything else falls back to the app itself.
      const cached = await cache.match(request, { ignoreSearch: true }) || await cache.match('./index.html');
      if (!navigator.onLine && cached) return cached;
      try {
        const preload = await event.preloadResponse;
        if (preload) return preload;
        return await fetch(request);
      } catch {
        return cached || new Response('Offline', { status: 503 });
      }
    })());
    return;
  }

  // only cache same-origin resources
  if (!sameOrigin(request)) return;

  const url = new URL(request.url);

  // 2) language JSON → stale-while-revalidate in RUNTIME
  if (url.pathname.startsWith('/lang/') && url.pathname.endsWith('.json')) {
    event.respondWith((async () => {
      const cache = await caches.open(RUNTIME);
      // check RUNTIME first (freshest), then fall back to the precached shell copy
      const cached = await cache.match(request) || await caches.match(request);
      const fetchPromise = fetch(request).then((res) => {
        if (res.ok) cache.put(request, res.clone());
        return res;
      }).catch(() => null);
      return cached || (await fetchPromise) || new Response("{}", { headers: { 'Content-Type': 'application/json' } });
    })());
    return;
  }

  // 3) everything else (static assets) → cache-first, then network
  event.respondWith((async () => {
    // Some imports carry a cache-busting query (ggwave-loader.js uses "?v=11") while the
    // precache stores the bare path, so fall back to a match that ignores the query.
    // Without this the app cannot start offline until a second online visit.
    const cached = await caches.match(request) || await caches.match(request, { ignoreSearch: true });
    if (cached) return cached;
    try {
      const res = await fetch(request, { cache: 'no-store' });
      if (res.ok && res.type === 'basic') {
        const cache = await caches.open(RUNTIME);
        cache.put(request, res.clone());
      }
      return res;
    } catch {
      // last-resort fallback
      return (await caches.match(request)) || new Response('', { status: 504 });
    }
  })());
});