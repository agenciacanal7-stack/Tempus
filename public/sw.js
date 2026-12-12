// Service worker do Tempus: guarda o app para abrir sem internet e mostra notificações.
const CACHE = 'tempus-v2';

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(['/', '/index.html', '/manifest.webmanifest', '/icon-192.png'])));
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())
  );
});

// Rede primeiro (para sempre pegar a versão nova); sem internet, usa o que está guardado.
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  event.respondWith(
    fetch(req)
      .then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(req, copy));
        return res;
      })
      .catch(() => caches.match(req).then((r) => r || caches.match('/index.html')))
  );
});

// Notificações enviadas pelo servidor (versão 1.1).
self.addEventListener('push', (event) => {
  let data = { title: 'Tempus', body: '' };
  try { data = event.data.json(); } catch (e) { if (event.data) data.body = event.data.text(); }
  // Fica na tela até a pessoa tocar (requireInteraction) e avisa de novo mesmo com a mesma etiqueta.
  const opcoes = { body: data.body, icon: '/icon-192.png', badge: '/icon-192.png', tag: data.tag || 'tempus-' + Date.now(), renotify: true, requireInteraction: true, silent: false, vibrate: [120, 60, 120], timestamp: Date.now(), data };
  event.waitUntil(Promise.all([
    self.registration.showNotification(data.title || 'Tempus', opcoes),
    // Se o Tempus estiver aberto, também aparece uma janelinha dentro do app.
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => list.forEach((c) => c.postMessage({ tipo: 'aviso', title: data.title || 'Tempus', body: data.body, url: data.url }))),
  ]));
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
