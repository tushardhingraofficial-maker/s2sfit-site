/* S2S Transformation Portal — service worker
   Makes the portal installable and usable offline. Bump CACHE on each release. */
const CACHE = 's2s-portal-2026-08-05go';
/* served as /sections/portal.html on the standalone origin; icons/manifest are absolute (Supabase bucket). */
const SHELL = ['./portal.html'];
const PUSH_ICON = 'https://iiaqezfiqkonajqqcrcj.supabase.co/storage/v1/object/public/app/icon-192.png';

self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL).catch(() => {})));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.map((k) => (k === CACHE ? null : caches.delete(k)))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;

  let url;
  try { url = new URL(req.url); } catch (_) { return; }

  // Never cache other origins (Supabase API, Google Fonts, the ingredients sheet, YouTube…)
  if (url.origin !== self.location.origin) return;

  // The version probe must ALWAYS hit the network (never served stale) so the app can self-heal.
  if (url.pathname.endsWith('version.txt')) return;
  // The coach app's own version probe (?vp=…): straight to the network, never cached.
  if (url.searchParams.has('vp')) return;

  // App shell (the HTML page): network-first so updates land fast, fall back to cache offline.
  if (req.mode === 'navigate' || url.pathname.endsWith('.html')) {
    e.respondWith(
      fetch(req)
        .then((res) => { const cp = res.clone(); caches.open(CACHE).then((c) => c.put(req, cp)); return res; })
        .catch(() => caches.match(req).then((m) => m || caches.match('./portal.html')))
    );
    return;
  }

  // Other same-origin assets (icon, manifest): cache-first.
  e.respondWith(
    caches.match(req).then((hit) => hit || fetch(req).then((res) => {
      const cp = res.clone(); caches.open(CACHE).then((c) => c.put(req, cp)); return res;
    }))
  );
});

/* ---- Web Push: show the notification, and focus/open the app on tap ---- */
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (_) { try { d = { body: e.data && e.data.text() }; } catch (__) { d = {}; } }
  const title = d.title || 'S2S Fit';
  const opts = {
    body: d.body || '',
    icon: PUSH_ICON,
    badge: PUSH_ICON,
    tag: d.tag || 's2s',
    renotify: true,
    data: { url: d.url || './', go: (typeof d.go === 'string' && /^[a-z]{2,20}$/.test(d.go)) ? d.go : '',
            th: (typeof d.th === 'string' && /^[A-Za-z0-9_.:-]{1,80}$/.test(d.th)) ? d.th : '' }
  };
  e.waitUntil(self.registration.showNotification(title, opts));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  // Where a tap lands. A notification can name its own page (the coach app does); every other one belongs to the
  // client portal. Never open the bare folder (registration.scope = /sections/): there is no page there, so the
  // phone showed a "page not found" error whenever the app was closed.
  let home = '/sections/portal.html';
  try { home = new URL('./portal.html', self.registration.scope || self.location.href).pathname; } catch (_) {}
  const raw = (e.notification.data && e.notification.data.url) || '';
  let want = '';
  try {
    if (raw && raw !== '/' && raw !== './') {
      const u = new URL(raw, self.location.origin);
      if (u.origin === self.location.origin && /[.]html$/.test(u.pathname)) want = u.pathname;
    }
  } catch (_) {}
  const target = want || home;
  const go = (e.notification.data && e.notification.data.go) || '';   // ca: which screen to open (e.g. rewards)
  const th = (e.notification.data && e.notification.data.th) || '';   // go: which conversation (message notifications)
  const q = go ? ('?go=' + go + (th ? '&th=' + encodeURIComponent(th) : '')) : '';
  // go (16 Dec): an iPhone often refuses to bring a sleeping app forward with focus(). The tap then closed the
  // notification and did nothing. Now, when focus() fails or gives nothing back, the app is opened instead.
  const open = () => (self.clients.openWindow ? self.clients.openWindow(target + q).catch(() => null) : null);
  const tell = (c) => { if (go) try { c.postMessage({ type: 's2s-go', go: go, th: th }); } catch (_) {} };
  const bring = (c) => {
    tell(c);
    let p = null;
    try { p = c.focus(); } catch (_) { p = null; }
    return Promise.resolve(p).then((r) => r || open(), () => open());
  };
  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      let other = null;
      for (const c of list) {
        if (!('focus' in c)) continue;
        let path = '';
        try { path = new URL(c.url).pathname; } catch (_) {}
        if (path === target) return bring(c);                         // the right page is already open
        if (!want && !other && /[.]html$/.test(path)) other = c;      // any open S2S page will do for a general one
      }
      if (other) return bring(other);
      return open();
    }).catch(() => open())
  );
});

