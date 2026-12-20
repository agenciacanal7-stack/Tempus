// Validação de endpoints de notificação (anti-SSRF / anti-URL arbitrária) e construção
// de payloads diferenciados entre aviso individual (com uid obrigatório) e aviso global explícito (M3 + M4).

const DESKTOP_RE = /^desktop:[a-f0-9-]{30,80}$/i;
const NTFY_RE = /^ntfy:[A-Za-z0-9_-]{20,64}$/;
const B64URL_P256DH_RE = /^[A-Za-z0-9_-]{16,200}$/;
const B64URL_AUTH_RE = /^[A-Za-z0-9_-]{12,100}$/;

const HOSTS_WEBPUSH_EXATOS = new Set([
  'fcm.googleapis.com',
  'android.googleapis.com',
  'updates.push.services.mozilla.com',
  'push.services.mozilla.com',
  'web.push.apple.com',
]);

const SUFIXOS_WEBPUSH_PERMITIDOS = [
  '.push.services.mozilla.com',
  '.push.apple.com',
  '.notify.windows.com',
  '.push.samsungosp.com',
  '.fcm.googleapis.com',
];

function ehHostWebPushPermitido(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/\.$/, '');
  if (!host || host.length > 253) return false;
  // Bloqueia localhost, domínios internos e IPs literais (IPv4/IPv6).
  if (
    host === 'localhost'
    || host.endsWith('.local')
    || host.endsWith('.internal')
    || host.endsWith('.localhost')
    || /^[\d.]+$/.test(host)
    || host.includes(':')
  ) {
    return false;
  }
  if (HOSTS_WEBPUSH_EXATOS.has(host)) return true;
  return SUFIXOS_WEBPUSH_PERMITIDOS.some((suf) => host.endsWith(suf) && host.length > suf.length + 1);
}

export type ValidacaoEndpoint =
  | { valido: true; tipo: 'desktop' | 'ntfy' | 'webpush' }
  | { valido: false; motivo: string };

/**
 * Valida se o endpoint de push é legítimo e seguro contra SSRF e URLs arbitrárias.
 * Nunca aceita HTTP, IPs privados, portas não padrão, credenciais na URL ou hosts fora dos provedores oficiais.
 */
export function validarEndpointPushSeguro(endpoint: unknown): ValidacaoEndpoint {
  if (typeof endpoint !== 'string') return { valido: false, motivo: 'endpoint_ausente' };
  const ep = endpoint.trim();
  if (!ep || ep.length > 1024 || /[\s\x00-\x1f\x7f]/.test(ep)) {
    return { valido: false, motivo: 'endpoint_invalido' };
  }
  if (DESKTOP_RE.test(ep)) return { valido: true, tipo: 'desktop' };
  if (NTFY_RE.test(ep)) return { valido: true, tipo: 'ntfy' };

  try {
    const u = new URL(ep);
    if (u.protocol !== 'https:') return { valido: false, motivo: 'protocolo_nao_https' };
    if (u.username || u.password) return { valido: false, motivo: 'credenciais_na_url' };
    if (u.port && u.port !== '443') return { valido: false, motivo: 'porta_nao_padrao' };
    if (!ehHostWebPushPermitido(u.hostname)) return { valido: false, motivo: 'host_nao_autorizado' };
    if (!u.pathname || u.pathname === '/') return { valido: false, motivo: 'caminho_push_ausente' };
    return { valido: true, tipo: 'webpush' };
  } catch {
    return { valido: false, motivo: 'url_malformada' };
  }
}

export function validarChavesPush(
  tipo: 'desktop' | 'ntfy' | 'webpush',
  p256dh: unknown,
  auth: unknown,
): boolean {
  const k1 = typeof p256dh === 'string' ? p256dh.trim() : '';
  const k2 = typeof auth === 'string' ? auth.trim() : '';
  if (tipo === 'desktop' || tipo === 'ntfy') {
    return k1.length <= 64 && k2.length <= 64;
  }
  return B64URL_P256DH_RE.test(k1) && B64URL_AUTH_RE.test(k2);
}

export type PayloadPushIndividual = {
  escopo: 'individual';
  uid: string;
  title: string;
  body: string;
  tag?: string;
  url?: string;
  fixa?: boolean;
  som?: boolean;
  sentAt: number;
};

export type PayloadPushGlobal = {
  escopo: 'global';
  globalPublico: true;
  title: string;
  body: string;
  tag?: string;
  url?: string;
  fixa?: boolean;
  som?: boolean;
  sentAt: number;
};

export function criarPayloadPushIndividual(opts: {
  uid: string;
  title: string;
  body: string;
  tag?: string;
  url?: string;
  fixa?: boolean;
  som?: boolean;
  sentAt?: number;
}): PayloadPushIndividual {
  const uidLimpo = String(opts.uid || '').trim();
  if (!uidLimpo) {
    throw new Error('uid obrigatório para notificação individual.');
  }
  return {
    escopo: 'individual',
    uid: uidLimpo,
    title: opts.title,
    body: opts.body,
    ...(opts.tag ? { tag: opts.tag } : {}),
    ...(opts.url ? { url: opts.url } : {}),
    ...(opts.fixa !== undefined ? { fixa: opts.fixa } : {}),
    ...(opts.som !== undefined ? { som: opts.som } : {}),
    sentAt: typeof opts.sentAt === 'number' ? opts.sentAt : Date.now(),
  };
}

export function criarPayloadPushGlobal(opts: {
  title: string;
  body: string;
  tag?: string;
  url?: string;
  fixa?: boolean;
  som?: boolean;
  sentAt?: number;
}): PayloadPushGlobal {
  return {
    escopo: 'global',
    globalPublico: true,
    title: opts.title,
    body: opts.body,
    ...(opts.tag ? { tag: opts.tag } : {}),
    ...(opts.url ? { url: opts.url } : {}),
    ...(opts.fixa !== undefined ? { fixa: opts.fixa } : {}),
    ...(opts.som !== undefined ? { som: opts.som } : {}),
    sentAt: typeof opts.sentAt === 'number' ? opts.sentAt : Date.now(),
  };
}
