// Service worker do Dito: guarda o app inteiro (telas, estilos, fontes) para abrir sem internet e mostra notificações.
const CACHE = 'dito-v3';
const CORE = ['/', '/index.html', '/manifest.webmanifest', '/icon-192.png', '/logo-claro.png', '/logo-escuro.png'];

async function precacheTudo() {
  const cache = await caches.open(CACHE);
  await cache.addAll(CORE).catch(() => {});
  try {
    const r = await fetch('/precache-manifest.json', { cache: 'no-store' });
    if (!r.ok) return;
    const j = await r.json();
    const files = Array.isArray(j?.files) ? j.files : [];
    // Guarda em pequenos lotes para não travar a rede nem falhar tudo por um arquivo.
    for (let i = 0; i < files.length; i += 8) {
      await Promise.all(
        files.slice(i, i + 8).map((url) =>
          cache.match(url).then((hit) => (hit ? null : cache.add(url).catch(() => {})))
        )
      );
    }
  } catch { /* sem internet durante o install: mantém o core */ }
}

self.addEventListener('install', (event) => {
  event.waitUntil(precacheTudo());
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

function fetchComTimeout(req, ms) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('timeout')), ms);
    fetch(req)
      .then((res) => { clearTimeout(t); resolve(res); })
      .catch((err) => { clearTimeout(t); reject(err); });
  });
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname === '/precache-manifest.json' || url.pathname === '/sw.js') return;

  // Arquivos com hash em /assets/: imutáveis -> cache primeiro (abre na hora, online ou offline).
  if (url.pathname.startsWith('/assets/')) {
    event.respondWith(
      caches.open(CACHE).then(async (cache) => {
        const hit = await cache.match(req);
        if (hit) return hit;
        const res = await fetch(req);
        if (res.ok && res.type === 'basic') cache.put(req, res.clone()).catch(() => {});
        return res;
      })
    );
    return;
  }

  // Navegação / HTML: rede primeiro com limite curto (pega versão nova online; abre rápido offline/rede fraca).
  if (req.mode === 'navigate' || url.pathname === '/' || url.pathname === '/index.html') {
    event.respondWith(
      fetchComTimeout(req, 4000)
        .then((res) => {
          if (res.ok && res.type === 'basic') {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put('/index.html', copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => caches.match('/index.html').then((r) => r || caches.match('/')))
    );
    return;
  }

  // Demais arquivos estáticos (ícones, logos, manifest): rede com fallback no cache.
  event.respondWith(
    fetchComTimeout(req, 4000)
      .then((res) => {
        if (res.ok && res.type === 'basic') {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
        }
        return res;
      })
      .catch(() => caches.match(req))
  );
});

// Notificações enviadas pelo servidor (versão 1.1).
self.addEventListener('push', (event) => {
  let data = { title: 'Dito', body: '' };
  try { data = event.data.json(); } catch (e) { if (event.data) data.body = event.data.text(); }
  // Fica na tela até a pessoa tocar (requireInteraction) e avisa de novo mesmo com a mesma etiqueta.
  const opcoes = { body: data.body, icon: '/icon-192.png', badge: '/icon-192.png', tag: data.tag || 'tempus-' + Date.now(), renotify: true, requireInteraction: data.fixa !== false, silent: data.som === false, vibrate: [120, 60, 120], timestamp: Date.now(), data };
  event.waitUntil(self.registration.showNotification(data.title || 'Dito', opcoes));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || '/';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const c of list) if ('focus' in c) { if (url !== '/' && 'navigate' in c) c.navigate(url).catch(() => {}); return c.focus(); }
      return self.clients.openWindow(url);
    })
  );
});
