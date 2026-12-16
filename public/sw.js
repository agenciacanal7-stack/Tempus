// Service worker do Dito: guarda o app inteiro (telas, fontes e ícones) para abrir sem internet e mostra notificações.
const CACHE = 'dito-v3';
const BASE = ['/', '/index.html', '/manifest.webmanifest', '/icon-192.png', '/logo-claro.png', '/logo-escuro.png'];

async function aquecerCache() {
  try {
    const r = await fetch('/precache.json', { cache: 'no-store' });
    if (!r.ok) return;
    const j = await r.json();
    const lista = Array.isArray(j.arquivos) ? j.arquivos : [];
    if (!lista.length) return;
    const c = await caches.open(CACHE);
    const urlsValidas = new Set(lista.map((u) => new URL(u, self.location.origin).href));
    // Baixa em pequenos lotes só o que ainda não está guardado no aparelho.
    const faltam = [];
    for (const u of lista) {
      const existe = await c.match(u);
      if (!existe) faltam.push(u);
    }
    for (let i = 0; i < faltam.length; i += 6) {
      await Promise.all(
        faltam.slice(i, i + 6).map((u) =>
          fetch(u)
            .then((res) => (res.ok ? c.put(u, res) : null))
            .catch(() => null),
        ),
      );
    }
    // Limpa bundles antigos de /assets/ que não existem mais no build atual.
    const keys = await c.keys();
    await Promise.all(
      keys
        .filter((k) => new URL(k.url).pathname.startsWith('/assets/') && !urlsValidas.has(k.url))
        .map((k) => c.delete(k)),
    );
  } catch {
    /* sem rede agora: tenta de novo na próxima abertura */
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((c) => Promise.all(BASE.map((u) => c.add(u).catch(() => null)))),
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
      .then(() => aquecerCache()),
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.tipo === 'aquecer') {
    event.waitUntil(aquecerCache());
  }
});

function fetchComTimeout(req, ms) {
  return new Promise((resolve, reject) => {
    const id = setTimeout(() => reject(new Error('timeout')), ms);
    fetch(req).then(
      (res) => { clearTimeout(id); resolve(res); },
      (err) => { clearTimeout(id); reject(err); },
    );
  });
}

// Assets com hash (/assets/*): cache-first (instantâneo e 100% offline).
// Páginas e outros arquivos: rede primeiro com timeout curto (3,5 s); sem internet ou rede travada, usa o cache.
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname === '/precache.json') return;

  if (url.pathname.startsWith('/assets/')) {
    event.respondWith(
      caches.match(req).then((cached) => {
        if (cached) return cached;
        return fetch(req).then((res) => {
          if (res.ok && res.type === 'basic') {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
          }
          return res;
        });
      }),
    );
    return;
  }

  event.respondWith(
    fetchComTimeout(req, 3500)
      .then((res) => {
        if (res.ok && res.type === 'basic') {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
        }
        return res;
      })
      .catch(() =>
        caches.match(req).then((r) => r || (req.mode === 'navigate' ? caches.match('/index.html') : undefined)),
      ),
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
    }),
  );
});
