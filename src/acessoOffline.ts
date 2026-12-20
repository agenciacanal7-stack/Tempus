// Controle de autorização offline verificável criptograficamente (ECDSA P-256 / ES256),
// limitado a 72h desde a última validação online, sem renovação pelo cliente e com isolamento total por conta.
// Regra absoluta (fail-closed): sem assinatura válida do servidor ou sem garantia criptográfica,
// bloqueia o acesso sensível offline até reconectar.

import {
  definirUidStorageConta,
  inventariarLegadoAmbiguo as inventariarLegadoStorage,
  notificarMudancaContaUI,
  type InventarioLegadoMetadados,
} from './storageConta';

const LEGACY_KEYS = ['tempus.acesso.cache', 'tempus.offline.session'];
const PREFIXO_GRANT_V2 = 'tempus.acesso.v2.';
const PREFIXO_GRANT_V3 = 'tempus.acesso.v3.';
const PREFIXO_RELOGIO = 'tempus.relogio.v3.';
const ULTIMO_UID_KEY = 'tempus.ultimo_uid';

// Chaves de estado/conteúdo privado da conta (A1/A2): nunca devem vazar entre contas.
export const CHAVES_CONTA_EXATAS = [
  'tempus.settings',
  'tempus.diaRuim',
  'tempus.aviso_visto',
  'tempus.nivelFesta',
  'tempus.foco',
  'tempus.foco.padrao60',
  'tempus.pausas',
  'tempus.coach',
  'tempus.agua',
  'tempus.agua.coach',
  'tempus.agua.hoje',
  'tempus.cuidados.soneca',
  'tempus.remedios.tomados',
  'tempus.gaveta.ia',
  'tempus.mare',
  'tempus.push',
  'tempus.ntfy',
  'tempus.ntfy.on',
  'tempus.ia',
  'tempus.ansiedade',
  'tempus.ansiedade.slots',
  'tempus.ansiedade.frases',
  'tempus.reacoes',
  'tempus.mini.fechada',
  'tempus.ditado',
  'tempus.musica.fita',
  'tempus.musica',
  'tempus.ninho',
  'tempus.audiododia',
  'tempus.antes',
  'tempus.frases.agora',
  'tempus.diaEncerrado',
  'tempus.agenda',
  'tempus.nav',
  'tempus.leitura',
  'tempus.fimdia',
  'tempus.device',
];

export const PREFIXOS_CONTA_DINAMICOS = [
  'tempus.humor.',
  'tempus.energia.',
  'tempus.checkin.',
  'tempus.cuidados.',
  'tempus.agua.',
  'tempus.timer.',
  'tempus.fimdia.',
  'tempus.audio.',
  'tempus.bonus.',
  'tempus.notif.',
  'tempus.aviso.',
  'tempus.avisado.',
];

export const JANELA_OFFLINE_MAX_MS = 72 * 60 * 60 * 1000; // 72h
const TOLERANCIA_RELOGIO_MS = 5 * 60 * 1000; // 5 min

export type EstadoAcesso = {
  verificado: boolean;
  aprovado: boolean;
  status: string;
  plano: string;
  feedbackAtivo: boolean;
  flags: Record<string, boolean>;
  offlineLimitado?: boolean;
};

export type PayloadGrantOfflineV3 = {
  v: 3;
  uid: string;
  email: string;
  status: 'aprovado';
  plano: string;
  feedbackAtivo: boolean;
  flags: Record<string, boolean>;
  iat: number;
  exp: number;
  jti: string;
};

export type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> & {
  length?: number;
  key?: (index: number) => string | null;
};

function getStorage(storage?: StorageLike): StorageLike | null {
  if (storage) return storage;
  return typeof localStorage !== 'undefined' ? localStorage : null;
}

function getPinnedPublicKeyRaw(override?: string | null): string {
  if (override !== undefined) return String(override || '').trim();
  const envVal = (import.meta as unknown as { env?: Record<string, string | undefined> })?.env?.VITE_OFFLINE_GRANT_PUBLIC_KEY_JWK;
  return String(envVal || '').trim();
}

function b64urlToBytes(b64url: string): Uint8Array {
  const b64 = b64url.replace(/-/g, '+').replace(/_/g, '/');
  const padded = b64 + '='.repeat((4 - (b64.length % 4)) % 4);
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function b64urlToUtf8(b64url: string): string {
  return new TextDecoder().decode(b64urlToBytes(b64url));
}

function obterSubtleCrypto(): SubtleCrypto | null {
  if (typeof globalThis === 'undefined') return null;
  const c = (globalThis as unknown as { crypto?: Crypto }).crypto;
  return c?.subtle ?? null;
}

async function verificarAssinaturaES256(
  inputAscii: string,
  sigBytes: Uint8Array,
  publicKeyJwkRaw: string,
): Promise<boolean> {
  const subtle = obterSubtleCrypto();
  if (!subtle || !publicKeyJwkRaw) return false;
  try {
    const jwk = JSON.parse(publicKeyJwkRaw) as JsonWebKey;
    if (jwk.kty !== 'EC' || jwk.crv !== 'P-256') return false;
    const key = await subtle.importKey(
      'jwk',
      jwk,
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['verify'],
    );
    const data = new TextEncoder().encode(inputAscii);
    return await subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      key,
      sigBytes as unknown as BufferSource,
      data,
    );
  } catch {
    return false;
  }
}

export function salvarGrantOfflineAssinado(
  uid: string | null | undefined,
  tokenAssinado: string | null | undefined,
  agora = Date.now(),
  storage?: StorageLike,
): boolean {
  const st = getStorage(storage);
  const uidLimpo = String(uid || '').trim();
  const tok = String(tokenAssinado || '').trim();
  if (!st || !uidLimpo) return false;
  try {
    st.removeItem(`${PREFIXO_GRANT_V2}${uidLimpo}`);
    st.removeItem('tempus.acesso.cache');
    if (!tok || tok.split('.').length !== 3) {
      st.removeItem(`${PREFIXO_GRANT_V3}${uidLimpo}`);
      return false;
    }
    st.setItem(`${PREFIXO_GRANT_V3}${uidLimpo}`, tok);
    // Atualiza relógio monotônico visto para esta conta (proteção contra retrocesso de relógio).
    const relAnterior = Number(st.getItem(`${PREFIXO_RELOGIO}${uidLimpo}`) || 0);
    if (agora > relAnterior) {
      st.setItem(`${PREFIXO_RELOGIO}${uidLimpo}`, String(Math.floor(agora)));
    }
    return true;
  } catch {
    return false;
  }
}

export async function verificarGrantOfflineSeguro(
  uid: string | null | undefined,
  email: string | null | undefined,
  opts?: {
    agora?: number;
    storage?: StorageLike;
    publicKeyJwkOverride?: string | null;
  },
): Promise<EstadoAcesso | null> {
  const st = getStorage(opts?.storage);
  const uidLimpo = String(uid || '').trim();
  const emailLimpo = String(email || '').trim().toLowerCase();
  const agora = typeof opts?.agora === 'number' ? opts.agora : Date.now();
  if (!st || !uidLimpo || !emailLimpo) return null;

  // Limpa sempre formatos legados não assinados (v1/v2).
  try {
    st.removeItem('tempus.acesso.cache');
    st.removeItem(`${PREFIXO_GRANT_V2}${uidLimpo}`);
  } catch { /* ignora */ }

  const pubKeyRaw = getPinnedPublicKeyRaw(opts?.publicKeyJwkOverride);
  if (!pubKeyRaw) {
    // Fail-closed: sem chave pública fixada no build, não há garantia criptográfica suficiente.
    return null;
  }

  try {
    const raw = st.getItem(`${PREFIXO_GRANT_V3}${uidLimpo}`);
    if (!raw) return null;
    const partes = raw.split('.');
    if (partes.length !== 3) {
      st.removeItem(`${PREFIXO_GRANT_V3}${uidLimpo}`);
      return null;
    }

    const [hB64, pB64, sB64] = partes;
    const header = JSON.parse(b64urlToUtf8(hB64)) as { alg?: string; typ?: string };
    if (header.alg !== 'ES256' || header.typ !== 'DITO-OFFLINE+JWT') {
      st.removeItem(`${PREFIXO_GRANT_V3}${uidLimpo}`);
      return null;
    }

    const sigBytes = b64urlToBytes(sB64);
    const assinaturaValida = await verificarAssinaturaES256(`${hB64}.${pB64}`, sigBytes, pubKeyRaw);
    if (!assinaturaValida) {
      st.removeItem(`${PREFIXO_GRANT_V3}${uidLimpo}`);
      return null;
    }

    const p = JSON.parse(b64urlToUtf8(pB64)) as Partial<PayloadGrantOfflineV3>;
    if (
      p.v !== 3
      || p.uid !== uidLimpo
      || p.email !== emailLimpo
      || p.status !== 'aprovado'
      || typeof p.iat !== 'number'
      || typeof p.exp !== 'number'
      || !Number.isFinite(p.iat)
      || !Number.isFinite(p.exp)
    ) {
      st.removeItem(`${PREFIXO_GRANT_V3}${uidLimpo}`);
      return null;
    }

    // Limite estrito de 72h desde a última validação online e tratamento fail-closed de inconsistências de relógio (B2).
    const relRaw = st.getItem(`${PREFIXO_RELOGIO}${uidLimpo}`);
    const relAnterior = relRaw === null ? 0 : Number(relRaw);
    const relogioCorrompido =
      !Number.isFinite(agora)
      || agora <= 0
      || (relRaw !== null && (!Number.isFinite(relAnterior) || relAnterior < 0))
      || (relAnterior > 0 && relAnterior > p.exp + JANELA_OFFLINE_MAX_MS);
    if (
      relogioCorrompido
      || agora > p.exp
      || p.exp - p.iat > JANELA_OFFLINE_MAX_MS
      || p.exp <= p.iat
      || agora + TOLERANCIA_RELOGIO_MS < p.iat
      || (relAnterior > 0 && agora + TOLERANCIA_RELOGIO_MS < relAnterior)
    ) {
      st.removeItem(`${PREFIXO_GRANT_V3}${uidLimpo}`);
      return null;
    }

    if (agora > relAnterior) {
      st.setItem(`${PREFIXO_RELOGIO}${uidLimpo}`, String(Math.floor(agora)));
    }

    const flags: Record<string, boolean> = {};
    if (p.flags && typeof p.flags === 'object') {
      for (const [k, v] of Object.entries(p.flags)) {
        if (typeof v === 'boolean') flags[k] = v;
      }
    }

    return {
      verificado: true,
      aprovado: true,
      status: 'aprovado',
      plano: String(p.plano || 'teste'),
      feedbackAtivo: Boolean(p.feedbackAtivo),
      flags,
      offlineLimitado: true,
    };
  } catch {
    return null;
  }
}

export function limparGrantOffline(uid: string | null | undefined, storage?: StorageLike) {
  const st = getStorage(storage);
  if (!st) return;
  try {
    st.removeItem('tempus.acesso.cache');
    if (uid) {
      st.removeItem(`${PREFIXO_GRANT_V2}${uid}`);
      st.removeItem(`${PREFIXO_GRANT_V3}${uid}`);
      st.removeItem(`${PREFIXO_RELOGIO}${uid}`);
    }
  } catch { /* nada */ }
}

function limparChavesLegadasAcesso(st: StorageLike) {
  for (const k of LEGACY_KEYS) {
    try { st.removeItem(k); } catch { /* ignora */ }
  }
}

function notificarOutrasAbas(tipo: 'logout' | 'troca', uid: string | null) {
  if (typeof BroadcastChannel === 'undefined') return;
  try {
    const ch = new BroadcastChannel('dito-conta');
    ch.postMessage({ tipo, uid });
    ch.close();
  } catch { /* ignora */ }
}

/**
 * Inventaria metadados (apenas nomes de chaves e contagens, sem valores/PII) de chaves
 * legadas ambíguas na raiz ou em quarentena anterior, preparando a etapa 1.6.3.
 */
export function inventariarLegadoAmbiguo(storage?: StorageLike): InventarioLegadoMetadados {
  return inventariarLegadoStorage(CHAVES_CONTA_EXATAS, PREFIXOS_CONTA_DINAMICOS, storage);
}

// Impede mistura de preferências, notificações e estado local entre contas ao trocar de usuário ou sair.
// Salvaguarda M1 (Tarefa 1.6.2):
// - Preserva caches/filas pendentes isoladas por uid no IndexedDB e preferências sob `tempus.u.<uid>.*`.
// - NÃO migra chaves legadas soltas da raiz com base apenas em `tempus.ultimo_uid` (evita incorporar
//   dados não comprovados à conta errada).
// - NÃO apaga chaves legadas ambíguas e NÃO cria cópia extra legível em `tempus.legado.quarentena.*`.
//   Elas permanecem bloqueadas para a UI/sincronização (que só lê `tempus.u.<uid>.*`) até tratamento em 1.6.3.
export function isolarContaLocal(uidAtual: string | null | undefined, storage?: StorageLike): boolean {
  const st = getStorage(storage);
  if (!st) return false;
  try {
    const anterior = st.getItem(ULTIMO_UID_KEY)?.trim() || null;
    const atual = uidAtual ? String(uidAtual).trim() : null;

    if (!atual) {
      definirUidStorageConta(null);
      if (anterior) {
        limparGrantOffline(anterior, st);
      }
      limparChavesLegadasAcesso(st);
      st.removeItem(ULTIMO_UID_KEY);
      notificarMudancaContaUI(null);
      notificarOutrasAbas('logout', null);
      return Boolean(anterior);
    }

    if (anterior && anterior !== atual) {
      limparGrantOffline(anterior, st);
      limparChavesLegadasAcesso(st);
      definirUidStorageConta(atual);
      st.setItem(ULTIMO_UID_KEY, atual);
      notificarMudancaContaUI(atual);
      notificarOutrasAbas('troca', atual);
      return true;
    }

    definirUidStorageConta(atual);
    st.setItem(ULTIMO_UID_KEY, atual);
    notificarMudancaContaUI(atual);
    return false;
  } catch {
    return false;
  }
}

// Sincroniza logout e troca de conta entre múltiplas abas (Web/PWA) para que dados da conta anterior desapareçam imediatamente.
export function iniciarSincronizacaoAbasConta(
  obterUidAtual: () => string | null,
  callbacks: { onLogoutOutraAba: () => void; onTrocaContaOutraAba: (novoUid: string) => void },
): () => void {
  if (typeof window === 'undefined') return () => {};
  const limpezas: (() => void)[] = [];

  const tratarMudanca = (novoUid: string | null) => {
    const atual = obterUidAtual();
    if (!novoUid && atual) {
      callbacks.onLogoutOutraAba();
    } else if (novoUid && atual && novoUid !== atual) {
      callbacks.onTrocaContaOutraAba(novoUid);
    }
  };

  const onStorage = (ev: StorageEvent) => {
    if (ev.key !== ULTIMO_UID_KEY) return;
    tratarMudanca(ev.newValue ? ev.newValue.trim() : null);
  };
  window.addEventListener('storage', onStorage);
  limpezas.push(() => window.removeEventListener('storage', onStorage));

  if (typeof BroadcastChannel !== 'undefined') {
    try {
      const ch = new BroadcastChannel('dito-conta');
      ch.onmessage = (ev: MessageEvent<{ tipo?: string; uid?: string | null }>) => {
        if (ev.data?.tipo === 'logout') tratarMudanca(null);
        else if (ev.data?.tipo === 'troca') tratarMudanca(ev.data.uid || null);
      };
      limpezas.push(() => ch.close());
    } catch { /* ignora */ }
  }

  return () => {
    for (const off of limpezas) off();
  };
}
