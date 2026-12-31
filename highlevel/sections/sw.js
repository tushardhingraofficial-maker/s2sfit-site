/* S2S Transformation Portal — service worker
   Makes the portal installable and usable offline. Bump CACHE on each release. */
const CACHE = 's2s-portal-2026-12-31k';
/* hd (20 Dec 2026, speed): the app's code is published as its own file, portal.js?v=<build>, next to portal.html
   (tools/split.js). Both are saved here so the app opens from the phone's copy, and the phone keeps the compiled
   code with the saved file, which makes every open after the first much quicker. */
const VER = CACHE.replace(/^s2s-portal-/, '');
const JS = './portal.js?v=' + VER;
/* served as /sections/portal.html on the standalone origin; icons/manifest are absolute (Supabase bucket). */
const SHELL = ['./portal.html', JS];
const PUSH_ICON = 'https://iiaqezfiqkonajqqcrcj.supabase.co/storage/v1/object/public/app/icon-192.png';

self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil((async () => {
    const c = await caches.open(CACHE);
    try { await c.add('./portal.html'); } catch (_) {}
    /* the code file's address carries its build number, so a copy already saved by the previous worker (the app's
       'shell-update' stores it before reloading) is the right one: reuse it instead of downloading it again */
    try { const have = await caches.match(JS); if (have) await c.put(JS, have); else await c.add(JS); } catch (_) {}
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.map((k) => (k === CACHE ? null : caches.delete(k)))))
      .then(() => self.clients.claim())
  );
});

/* the code file a copy of portal.html points at (portal.js?v=<build>), or '' */
function jsOf(html) { const m = /<script[^>]*\ssrc=["'](portal\.js\?v=[0-9A-Za-z-]+)["']/.exec(html || ''); return m ? './' + m[1] : ''; }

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

  // gB (speed): the app itself opens straight from the copy saved on the phone, and a fresh copy is fetched in the
  // background for next time. The app checks version.txt on every open and, when a newer build is out, asks this worker
  // to refresh the saved copy ('shell-update') and reloads — so updates still land on the first open after a release.
  if (url.pathname.endsWith('/portal.html')) {
    e.respondWith((async () => {
      const c = await caches.open(CACHE);
      const hit = await c.match('./portal.html', { ignoreSearch: true });
      const net = fetch(req).then(async (res) => {
        if (res && res.ok && res.status === 200 && res.type !== 'opaqueredirect') {
          await c.put('./portal.html', res.clone()).catch(() => {});
          /* hd: a fresh page may point at a newer code file - save that too, so the next open needs no network */
          try { const js = jsOf(await res.clone().text()); if (js && !(await c.match(js))) await c.add(js).catch(() => {}); } catch (_) {}
        }
        return res;
      });
      if (hit) { e.waitUntil(net.catch(() => {})); return hit; }
      try { return await net; } catch (_) { return (await caches.match('./portal.html', { ignoreSearch: true })) || Response.error(); }
    })());
    return;
  }

  // hd: the app's code file. Its address carries the build number, so a saved copy is always the right one: serve it
  // from the phone when we have it, else fetch it once and keep it.
  if (url.pathname.endsWith('/portal.js')) {
    e.respondWith((async () => {
      const c = await caches.open(CACHE);
      const hit = await c.match(req);
      if (hit) return hit;
      const res = await fetch(req);
      if (res && res.ok && res.status === 200) c.put(req, res.clone()).catch(() => {});
      return res;
    })());
    return;
  }

  // The start course page (opened in a frame inside the app): straight to the network, and never answered with the app itself.
  if (url.pathname.indexOf('/course/') >= 0 && (req.mode === 'navigate' || url.pathname.endsWith('.html'))) return;

  // Other pages: network-first so updates land fast, fall back to cache offline.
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

/* gB: the app asks for a fresh saved copy when version.txt shows a newer build; reply when it is stored.
   hd: the code file the fresh page points at is saved as well, before the app reloads. */
self.addEventListener('message', (e) => {
  const d = e.data || {};
  if (d.type !== 'shell-update') return;
  const port = e.ports && e.ports[0];
  e.waitUntil((async () => {
    let ok = false;
    try {
      const res = await fetch('./portal.html', { cache: 'no-store' });
      if (res && res.ok) {
        const c = await caches.open(CACHE);
        const html = await res.clone().text();
        const js = jsOf(html);
        if (js) {
          /* a copy of this exact build may already be saved (a newer worker installed while this one was asked) */
          let jr = null; try { jr = await caches.match(js); } catch (_) { jr = null; }
          if (!jr) jr = await fetch(js, { cache: 'no-store' });
          if (!(jr && jr.ok)) throw new Error('code file not fetched');
          await c.put(js, jr);
        }
        await c.put('./portal.html', res);
        ok = true;
      }
    } catch (_) { ok = false; }
    try { if (port) port.postMessage({ ok }); } catch (_) {}
  })());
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
  let go = (e.notification.data && e.notification.data.go) || '';   // ca: which screen to open (e.g. rewards)
  if (!go && e.notification.tag === 's2s-formcheck_reviewed') go = 'formcheck';   // fc2: a coach's form check reply opens the reply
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

