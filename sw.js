/* Litro service worker — offline-first app shell, network-first HTML.
   Scope-aware: every URL is resolved from the worker's own location, so it works
   both at the site root and under a subpath such as /Litro/. */
const CACHE = 'litro-v2';
const SCOPE = new URL('./', self.location).href;          // e.g. https://user.github.io/Litro/
const INDEX = SCOPE + 'index.html';
const CORE = [SCOPE, INDEX, SCOPE + 'manifest.webmanifest'];
const EXTRA = [SCOPE + 'icon-180.png', SCOPE + 'icon-192.png', SCOPE + 'icon-512.png'];

const OFFLINE = '<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8">'
  + '<meta name="viewport" content="width=device-width,initial-scale=1">'
  + '<title>ليترو — مش متصل</title>'
  + '<body style="margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;'
  + 'background:#14181C;color:#fff;font:17px/1.6 system-ui,sans-serif;text-align:center;padding:24px">'
  + '<div><div style="font-size:44px">🏎️</div>'
  + '<h1 style="font-size:22px;margin:12px 0 8px">مفيش اتصال بالنت</h1>'
  + '<p style="color:#9aa5b1;margin:0 0 18px">افتح التطبيق مرة واحدة وإنت متصل عشان يشتغل بعد كده أوفلاين.</p>'
  + '<button onclick="location.reload()" style="font:inherit;font-weight:700;padding:12px 22px;border:0;'
  + 'border-radius:10px;background:#E10600;color:#fff">جرّب تاني</button></div></body></html>';

async function fill() {
  const c = await caches.open(CACHE);
  let ok = true;
  try {
    await c.addAll(CORE);                       // atomic: all of the shell, or none
  } catch (e) {
    ok = false;
    for (const u of CORE) { try { await c.add(u); } catch (e2) {} }
  }
  await Promise.allSettled(EXTRA.map(u => c.add(u)));   // icons: best effort
  return ok;
}

self.addEventListener('install', e => {
  e.waitUntil((async () => {
    try { await fill(); } catch (e) {}
    try { await self.skipWaiting(); } catch (e) {}
  })());
});

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    try {
      const ks = await caches.keys();
      await Promise.all(ks.filter(k => k !== CACHE && k.indexOf('litro-') === 0).map(k => caches.delete(k)));
    } catch (e) {}
    try { await self.clients.claim(); } catch (e) {}
  })());
});

async function shell() {
  try {
    const c = await caches.open(CACHE);
    return (await c.match(INDEX, { ignoreSearch: true }))
        || (await c.match(SCOPE, { ignoreSearch: true }))
        || (await caches.match(INDEX))
        || null;
  } catch (e) { return null; }
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  let url;
  try { url = new URL(req.url); } catch (err) { return; }
  if (url.origin !== self.location.origin) return;          // counter etc. goes straight to the network

  const isHTML = req.mode === 'navigate' || (req.headers.get('accept') || '').indexOf('text/html') >= 0;

  if (isHTML) {
    // Network first, so a new deploy is picked up on the next online open;
    // the cached shell answers instantly when the network is slow or gone.
    e.respondWith((async () => {
      const net = fetch(req, { cache: 'no-store' }).then(async res => {
        if (res && res.ok) {
          try { const c = await caches.open(CACHE); await c.put(INDEX, res.clone()); } catch (err) {}
        }
        return res;
      });
      net.catch(() => {});
      try {
        const res = await Promise.race([net, new Promise((_, rej) => setTimeout(() => rej(new Error('slow')), 6000))]);
        if (res && res.ok) return res;
      } catch (err) {}
      const hit = await shell();
      return hit || new Response(OFFLINE, { status: 200, headers: { 'Content-Type': 'text/html;charset=utf-8' } });
    })());
    return;
  }

  // Everything else same-origin (icons, manifest): cache first, refresh quietly.
  e.respondWith((async () => {
    const c = await caches.open(CACHE);
    const hit = await c.match(req, { ignoreSearch: true });
    const net = fetch(req).then(async res => {
      if (res && res.ok) { try { await c.put(req, res.clone()); } catch (err) {} }
      return res;
    }).catch(() => null);
    if (hit) { net.catch(() => {}); return hit; }
    const res = await net;
    return res || new Response('', { status: 504 });
  })());
});
