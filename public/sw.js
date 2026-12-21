// Service worker do Dito: guarda o app inteiro (telas, fontes e ícones) para abrir sem internet e mostra notificações.
const CACHE = 'dito-v4';
const CONTA_CACHE = 'dito-conta-v1';
const CONTA_URL = '/__dito_conta_ativa__';
const MAX_ATRASO_PUSH_MS = 15 * 60 * 1000;
const BASE = ['/', '/index.html', '/manifest.webmanifest', '/icon-192.png', '/logo-claro.png', '/logo-escuro.png'];
const PARAMS_SENSIVEIS = ['google', 'code', 'token', 'access_token', 'refresh_token', 'error', 'error_code'];

let contaAtivaUid = null;
let contaGeracao = 0;
let contaExpiraEm = null;
let contaCarregadaDoCache = false;
let deslogadoExplicitamente = false;
let filaConta = Promise.resolve();

function normalizarUid(raw) {
  return typeof raw === 'string' && raw.trim() ? raw.trim() : null;
}

function normalizarGeracao(raw) {
  return typeof raw === 'number' && Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 0;
}

function normalizarExpiraEm(raw) {
  return typeof raw === 'number' && Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : null;
}

async function lerEstadoContaCache() {
  try {
    if (typeof caches === 'undefined') return { ok: false, uid: null, geracao: 0, expiraEm: null };
    const c = await caches.open(CONTA_CACHE);
    const r = await c.match(CONTA_URL);
    if (!r) return { ok: true, uid: null, geracao: 0, expiraEm: null };
    const j = await r.json();
    return {
      ok: true,
      uid: normalizarUid(j && j.uid),
      geracao: normalizarGeracao(j && j.geracao),
      expiraEm: normalizarExpiraEm(j && j.expiraEm),
    };
  } catch {
    return { ok: false, uid: null, geracao: 0, expiraEm: null };
  }
}

async function limparRegistroContaCache() {
  try {
    if (typeof caches === 'undefined') return;
    const c = await caches.open(CONTA_CACHE);
    await c.delete(CONTA_URL);
  } catch {
    /* falha de cache: mantém memória fail-closed */
  }
}

async function fecharNotificacoesSW() {
  try {
    if (self.registration && typeof self.registration.getNotifications === 'function') {
      const ns = await self.registration.getNotifications();
      ns.forEach((n) => {
        try { n.close(); } catch { /* ignora */ }
      });
    }
  } catch { /* ignora */ }
}

// Serializa atualizações de conta entre abas e impede que mensagem atrasada ressuscite uid antigo.
function salvarContaAtivaSW(uid, geracaoInformada, expiraEmInformado) {
  const proximo = filaConta.then(async () => {
    if (!contaCarregadaDoCache) {
      const atualCache = await lerEstadoContaCache();
      if (atualCache.ok && atualCache.geracao > contaGeracao) {
        contaGeracao = atualCache.geracao;
        if (!deslogadoExplicitamente && !contaAtivaUid && atualCache.uid) {
          contaAtivaUid = atualCache.uid;
          contaExpiraEm = atualCache.expiraEm;
        }
      }
      contaCarregadaDoCache = true;
    }

    const novoUid = normalizarUid(uid);
    const geracao = normalizarGeracao(geracaoInformada);
    const expiraEm = normalizarExpiraEm(expiraEmInformado);

    // Rejeita mensagem atrasada com geração menor que a já aplicada (anti-ressurreição entre abas).
    if (geracao > 0 && geracao < contaGeracao) {
      return { aplicado: false, trocouOuSaiu: false };
    }
    // Em empate exato de geração, logout sempre prevalece sobre login atrasado.
    if (geracao > 0 && geracao === contaGeracao && novoUid && (deslogadoExplicitamente || !contaAtivaUid)) {
      return { aplicado: false, trocouOuSaiu: false };
    }

    const uidAnterior = contaAtivaUid;
    const trocouOuSaiu = !novoUid || (uidAnterior !== null && uidAnterior !== novoUid);
    const novaGeracao = geracao > 0 ? geracao : contaGeracao + 1;

    contaGeracao = novaGeracao;
    contaAtivaUid = novoUid;
    contaExpiraEm = novoUid ? expiraEm : null;
    deslogadoExplicitamente = !novoUid;

    try {
      if (typeof caches !== 'undefined') {
        const c = await caches.open(CONTA_CACHE);
        if (novoUid) {
          await c.put(
            CONTA_URL,
            new Response(JSON.stringify({ uid: novoUid, geracao: novaGeracao, expiraEm: contaExpiraEm }), {
              headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
            }),
          );
        } else {
          // Persiste geração do logout (uid: null) para que reinício do SW não aceite mensagem antiga.
          await c.put(
            CONTA_URL,
            new Response(JSON.stringify({ uid: null, geracao: novaGeracao, expiraEm: null }), {
              headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
            }),
          );
        }
      }
    } catch {
      // Falha de cache nunca pode ressuscitar uid antigo: memória já está em estado fail-closed.
    }

    if (trocouOuSaiu) {
      await fecharNotificacoesSW();
    }
    return { aplicado: true, trocouOuSaiu };
  });

  filaConta = proximo.then(() => undefined, () => undefined);
  return proximo;
}

async function obterContaAtivaSW(agoraMs) {
  await filaConta;
  const agora = typeof agoraMs === 'number' ? agoraMs : Date.now();

  if (deslogadoExplicitamente) {
    return null;
  }

  if (contaAtivaUid) {
    if (contaExpiraEm && agora > contaExpiraEm) {
      contaAtivaUid = null;
      contaExpiraEm = null;
      deslogadoExplicitamente = true;
      await limparRegistroContaCache();
      return null;
    }
    return contaAtivaUid;
  }

  const estado = await lerEstadoContaCache();
  contaCarregadaDoCache = true;
  if (!estado.ok) return null;
  if (estado.geracao > contaGeracao) contaGeracao = estado.geracao;
  if (!estado.uid) return null;
  if (estado.expiraEm && agora > estado.expiraEm) {
    contaAtivaUid = null;
    contaExpiraEm = null;
    deslogadoExplicitamente = true;
    await limparRegistroContaCache();
    return null;
  }

  contaAtivaUid = estado.uid;
  contaExpiraEm = estado.expiraEm;
  return contaAtivaUid;
}

// Regra estrita M4:
// - Exige conta ativa verificável no aparelho.
// - Aviso global só é aceito quando explicitamente marcado (escopo === 'global' && globalPublico === true && !uid).
// - Payload sem uid NUNCA é promovido a aviso global; aviso individual exige uid === contaAtivaUid.
// - Descarta push atrasado (> 15 min) quando sentAt estiver presente.
function validarPayloadPushSW(data, uidAtivo, agora, ignorarAtraso) {
  if (!uidAtivo || !data || typeof data !== 'object') return false;
  if (!ignorarAtraso && typeof data.sentAt === 'number' && Number.isFinite(data.sentAt)) {
    if (agora - data.sentAt > MAX_ATRASO_PUSH_MS || data.sentAt - agora > 5 * 60 * 1000) {
      return false;
    }
  }
  const uidPayload = typeof data.uid === 'string' ? data.uid.trim() : '';
  if (data.escopo === 'global') {
    return data.globalPublico === true && !uidPayload;
  }
  if (!uidPayload) return false;
  return uidPayload === uidAtivo;
}

function urlDestinoSegura(raw) {
  if (typeof raw !== 'string') return '/';
  const limpo = raw.trim();
  if (!limpo.startsWith('/') || limpo.startsWith('//')) return '/';
  return limpo;
}

function respostaPodeIrParaCache(res) {
  if (!res || !res.ok || res.type !== 'basic') return false;
  const cc = (res.headers.get('Cache-Control') || '').toLowerCase();
  if (cc.includes('no-store') || cc.includes('private')) return false;
  return true;
}

function requisicaoSensivel(req, url) {
  if (url.pathname.startsWith('/api/') || url.pathname === '/admin' || url.pathname.startsWith('/admin/')) return true;
  if (url.pathname === '/precache.json' || url.pathname === CONTA_URL) return true;
  if (req.headers && req.headers.has('Authorization')) return true;
  for (const p of PARAMS_SENSIVEIS) {
    if (url.searchParams.has(p)) return true;
  }
  return false;
}

async function aquecerCache() {
  try {
    const r = await fetch('/precache.json', { cache: 'no-store' });
    if (!r.ok) return;
    const j = await r.json();
    const lista = Array.isArray(j.arquivos) ? j.arquivos : [];
    if (!lista.length) return;
    const c = await caches.open(CACHE);
    const shells = lista.filter((u) => u === '/' || u === '/index.html');
    const assets = lista.filter((u) => !shells.includes(u));
    const faltam = [];
    for (const u of assets) {
      if (!await c.match(u)) faltam.push(u);
    }
    for (let i = 0; i < faltam.length; i += 6) {
      await Promise.all(
        faltam.slice(i, i + 6).map((u) =>
          fetch(u)
            .then((res) => (respostaPodeIrParaCache(res) ? c.put(u, res) : null))
            .catch(() => null),
        ),
      );
    }
    // Só atualiza o shell no aquecimento após garantir os arquivos da versão.
    for (const u of assets) if (!await c.match(u)) return;
    await Promise.all(shells.map((u) => fetch(u, { cache: 'no-store' })
      .then((res) => respostaPodeIrParaCache(res) ? c.put(u, res) : null)
      .catch(() => null)));
    // Não remover bundles de uma versão ainda referenciada por HTML offline ou abas abertas.
    // O navegador pode desalojar cache público de assets por quota; nunca limpar dados da conta.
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
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE && k !== CONTA_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
      .then(() => aquecerCache()),
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.tipo === 'aquecer') {
    const p = aquecerCache();
    if (typeof event.waitUntil === 'function') event.waitUntil(p);
  } else if (event.data && event.data.tipo === 'definir_conta') {
    const p = salvarContaAtivaSW(event.data.uid, event.data.geracao, event.data.expiraEm);
    if (typeof event.waitUntil === 'function') event.waitUntil(p);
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

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (requisicaoSensivel(req, url)) return;

  if (url.pathname.startsWith('/assets/')) {
    event.respondWith(
      caches.match(req).then((cached) => {
        if (cached) return cached;
        return fetch(req).then((res) => {
          if (respostaPodeIrParaCache(res)) {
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
        if (respostaPodeIrParaCache(res)) {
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

// Notificações enviadas pelo servidor com validação estrita de titularidade e escopo (M4).
self.addEventListener('push', (event) => {
  let data = null;
  try { data = event.data ? event.data.json() : null; } catch { data = null; }
  if (!data || typeof data !== 'object') return;

  const p = obterContaAtivaSW(Date.now()).then((uidAtivo) => {
    if (!validarPayloadPushSW(data, uidAtivo, Date.now(), false)) return;
    const opcoes = {
      body: typeof data.body === 'string' ? data.body : '',
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      tag: data.tag || 'tempus-' + Date.now(),
      renotify: true,
      requireInteraction: data.fixa !== false,
      silent: data.som === false,
      vibrate: [120, 60, 120],
      timestamp: Date.now(),
      data,
    };
    return self.registration.showNotification(data.title || 'Dito', opcoes);
  });
  if (typeof event.waitUntil === 'function') event.waitUntil(p);
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  const url = urlDestinoSegura(data.url);
  const p = obterContaAtivaSW(Date.now()).then((uidAtivo) => {
    if (!validarPayloadPushSW(data, uidAtivo, Date.now(), true)) return;
    return self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const c of list) {
        if ('focus' in c) {
          if (url !== '/' && 'navigate' in c) c.navigate(url).catch(() => {});
          return c.focus();
        }
      }
      return self.clients.openWindow(url);
    });
  });
  if (typeof event.waitUntil === 'function') event.waitUntil(p);
});
