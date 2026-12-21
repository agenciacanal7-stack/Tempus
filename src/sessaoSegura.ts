// Armazenamento seguro de credenciais de sessão (access_token e refresh_token) em plataformas nativas:
// - macOS (Tauri): macOS Keychain via Security.framework (save_session / load_session / clear_session)
// - iOS (Capacitor): iOS Keychain via CofreSessaoPlugin (Security.framework)
// - Futuro Android (Capacitor): Android Keystore via CofreSessaoPlugin (AES-256-GCM)
//
// Regra absoluta: em ambientes nativos, nunca gravar access_token/refresh_token em localStorage,
// Preferences, JSON em disco, logs ou URLs. Se o cofre seguro estiver indisponível, falha sem fallback inseguro.

import { comPrazo } from './aberturaSegura';

export type PlataformaSessaoNativa = 'macos-tauri' | 'ios-capacitor' | 'android-capacitor' | 'web';

export type SessaoNativaSegura = {
  v: 2;
  uid: string;
  access_token: string;
  refresh_token: string;
  expires_at: number | null; // epoch em segundos (preparado para futura renovação em segundo plano)
  saved_at: number;          // epoch em ms
  grant_offline?: string | null; // grant ES256 assinado pelo servidor (DITO-OFFLINE+JWT) para validação nativa offline
};

export type BridgeNativa = {
  plataforma: PlataformaSessaoNativa;
  disponivel: () => Promise<boolean>;
  salvar: (payloadJson: string) => Promise<void>;
  ler: () => Promise<string | null>;
  limpar: () => Promise<void>;
  lerLegadoPreferences?: () => Promise<string | null>;
  limparLegadoPreferences?: () => Promise<void>;
};

type TauriWin = {
  __TAURI__?: {
    core: { invoke: <R = unknown>(cmd: string, args?: Record<string, unknown>) => Promise<R> };
  };
};

type CapWin = {
  Capacitor?: {
    isNativePlatform?: () => boolean;
    getPlatform?: () => string;
    isPluginAvailable?: (nome: string) => boolean;
    nativePromise: <R = unknown>(plugin: string, method: string, options?: Record<string, unknown>) => Promise<R>;
  };
};

export function detectarPlataformaSessao(): PlataformaSessaoNativa {
  if (typeof window === 'undefined') return 'web';
  const w = window as unknown as TauriWin & CapWin;
  if (w.__TAURI__?.core?.invoke) return 'macos-tauri';
  if (w.Capacitor?.isNativePlatform?.()) {
    const p = (w.Capacitor.getPlatform?.() || '').toLowerCase();
    if (p === 'android') return 'android-capacitor';
    return 'ios-capacitor';
  }
  return 'web';
}

export function ehAmbienteNativo(): boolean {
  return detectarPlataformaSessao() !== 'web';
}

function criarBridgePadrao(): BridgeNativa | null {
  const plat = detectarPlataformaSessao();
  if (plat === 'web') return null;
  const w = window as unknown as TauriWin & CapWin;

  if (plat === 'macos-tauri' && w.__TAURI__?.core) {
    const invoke = w.__TAURI__.core.invoke;
    return {
      plataforma: 'macos-tauri',
      disponivel: async () => {
        try {
          const r = await invoke<{ available?: boolean }>('session_storage_status');
          return Boolean(r?.available);
        } catch {
          return false;
        }
      },
      salvar: async (payloadJson: string) => {
        await invoke('save_session', { data: payloadJson });
      },
      ler: async () => {
        const raw = await invoke<string | null>('load_session');
        return raw || null;
      },
      limpar: async () => {
        try {
          await invoke('clear_session');
        } catch {
          await invoke('save_session', { data: null });
        }
      },
    };
  }

  if ((plat === 'ios-capacitor' || plat === 'android-capacitor') && w.Capacitor) {
    const cap = w.Capacitor;
    const exigirCofre = () => {
      if (cap.isPluginAvailable?.('CofreSessao') === false) {
        throw new Error('CofreSessao indisponível nesta versão nativa.');
      }
    };
    return {
      plataforma: plat,
      disponivel: async () => {
        try {
          exigirCofre();
          const r = await cap.nativePromise<{ ok?: boolean }>('CofreSessao', 'disponivel');
          return Boolean(r?.ok);
        } catch {
          return false;
        }
      },
      salvar: async (payloadJson: string) => {
        exigirCofre();
        const r = await cap.nativePromise<{ ok?: boolean }>('CofreSessao', 'salvarSessao', { data: payloadJson });
        if (r?.ok !== true) throw new Error('Gravação no cofre não confirmada.');
      },
      ler: async () => {
        exigirCofre();
        const r = await cap.nativePromise<{ data?: string | null }>('CofreSessao', 'lerSessao');
        if (!r || !('data' in r) || (r.data !== null && typeof r.data !== 'string')) throw new Error('Leitura do cofre não confirmada.');
        return r.data || null;
      },
      limpar: async () => {
        exigirCofre();
        await cap.nativePromise('CofreSessao', 'limparSessao');
      },
      lerLegadoPreferences: async () => {
        if (cap.isPluginAvailable?.('Preferences') === false) return null;
        try {
          const r = await cap.nativePromise<{ value?: string | null }>('Preferences', 'get', { key: 'tempus.sessao' });
          return r?.value || null;
        } catch {
          return null;
        }
      },
      limparLegadoPreferences: async () => {
        if (cap.isPluginAvailable?.('Preferences') === false) return;
        try {
          await cap.nativePromise('Preferences', 'remove', { key: 'tempus.sessao' });
        } catch { /* ignora */ }
      },
    };
  }

  return null;
}

// Limpa qualquer vestígio de tokens em localStorage no ambiente nativo (migração / defesa em profundidade).
export function limparTokensLocalStorageNativo(storage?: Pick<Storage, 'length' | 'key' | 'removeItem'>) {
  const st = storage ?? (typeof localStorage !== 'undefined' ? localStorage : null);
  if (!st) return;
  try {
    const remover: string[] = [];
    for (let i = 0; i < st.length; i++) {
      const k = st.key(i);
      if (!k) continue;
      if (
        k === 'tempus.sessao'
        || k === 'tempus.offline.session'
        || /^sb-.*-auth-token/i.test(k)
      ) {
        remover.push(k);
      }
    }
    for (const k of remover) st.removeItem(k);
  } catch { /* ignora */ }
}

function extrairUidDeJwt(jwt: string): string {
  try {
    const partes = jwt.split('.');
    if (partes.length < 2) return '';
    const base64 = partes[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    if (typeof atob !== 'function') return '';
    const json = atob(padded);
    const payload = JSON.parse(json) as { sub?: string };
    return typeof payload?.sub === 'string' ? payload.sub.trim() : '';
  } catch {
    return '';
  }
}

export function normalizarPayloadSessao(raw: unknown): SessaoNativaSegura | null {
  if (!raw) return null;
  let obj: Record<string, unknown> | null = null;
  if (typeof raw === 'string') {
    try { obj = JSON.parse(raw) as Record<string, unknown>; } catch { return null; }
  } else if (typeof raw === 'object') {
    obj = raw as Record<string, unknown>;
  }
  if (!obj) return null;
  const access = typeof obj.access_token === 'string' ? obj.access_token.trim() : '';
  const refresh = typeof obj.refresh_token === 'string' ? obj.refresh_token.trim() : '';
  if (!access || !refresh) return null;
  const uid = (typeof obj.uid === 'string' && obj.uid.trim())
    ? obj.uid.trim()
    : extrairUidDeJwt(access);
  const expiresAt = typeof obj.expires_at === 'number' && Number.isFinite(obj.expires_at)
    ? obj.expires_at
    : null;
  const savedAt = typeof obj.saved_at === 'number' && Number.isFinite(obj.saved_at)
    ? obj.saved_at
    : Date.now();
  const grantOffline = (typeof obj.grant_offline === 'string' && obj.grant_offline.trim())
    ? obj.grant_offline.trim()
    : null;
  return {
    v: 2,
    uid,
    access_token: access,
    refresh_token: refresh,
    expires_at: expiresAt,
    saved_at: savedAt,
    ...(grantOffline ? { grant_offline: grantOffline } : {}),
  };
}

// O SDK usa a mesma interface Storage para a sessão e a prova temporária do
// retorno OAuth/PKCE. O WebView é recriado ao voltar do Google; um Map sozinho
// perde a prova. Somente chaves PKCE estritamente reconhecidas são mantidas no
// sessionStorage, por tempo limitado e na mesma origem/WebView. JWTs, refresh
// tokens e objetos de sessão continuam exclusivamente em memória/Keychain.
const PRAZO_PKCE_MS = 10 * 60 * 1000;
const PREFIXO_PKCE = 'dito.pkce.temporario.';
const ID_PKCE = /^[A-Za-z0-9_-]{8,64}$/;
const PROVA_PKCE = /^[A-Za-z0-9._~-]{43,128}(?:\/recovery)?$/;

type StorageAuth = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
export function criarStorageMemoriaNativo(opts?: {
  chaveAuth: string;
  temporario?: StorageAuth;
  agora?: () => number;
}): StorageAuth {
  const mem = new Map<string, string>();
  const chave = opts?.chaveAuth;
  const agora = opts?.agora ?? Date.now;
  const tipoPkce = (k: string): 'indice' | 'prova' | null => {
    if (!chave) return null;
    if (k === chave + '-flows-code-verifier') return 'indice';
    if (k === chave + '-code-verifier') return 'prova';
    const prefixo = chave + '-flow-';
    const sufixo = '-code-verifier';
    return k.startsWith(prefixo) && k.endsWith(sufixo)
      && ID_PKCE.test(k.slice(prefixo.length, -sufixo.length)) ? 'prova' : null;
  };
  const storage = () => opts?.temporario ?? globalThis.sessionStorage;
  const valido = (tipo: 'indice' | 'prova', v: string): boolean => {
    try {
      const parsed: unknown = JSON.parse(v);
      return tipo === 'indice'
        ? Array.isArray(parsed) && parsed.length <= 32 && parsed.every(id => typeof id === 'string' && ID_PKCE.test(id))
        : typeof parsed === 'string' && PROVA_PKCE.test(parsed);
    } catch { return false; }
  };
  return {
    getItem: (key: string) => {
      const tipo = tipoPkce(key);
      if (!tipo) return mem.get(key) ?? null;
      try {
        const st = storage();
        const raw = st.getItem(PREFIXO_PKCE + key);
        if (!raw) return null;
        const v = JSON.parse(raw) as { valor?: string; ate?: number };
        if (typeof v.valor === 'string' && typeof v.ate === 'number' && v.ate > agora()
          && v.ate <= agora() + PRAZO_PKCE_MS && valido(tipo, v.valor)) return v.valor;
        st.removeItem(PREFIXO_PKCE + key);
      } catch { /* sem prova válida, nunca tenta trocar o código com outra prova */ }
      return null;
    },
    setItem: (key: string, value: string) => {
      const tipo = tipoPkce(key);
      if (!tipo) { mem.set(key, value); return; }
      if (!valido(tipo, value)) throw new Error('Prova temporária de autenticação inválida.');
      try {
        const st = storage();
        const raw = JSON.stringify({ valor: value, ate: agora() + PRAZO_PKCE_MS });
        st.setItem(PREFIXO_PKCE + key, raw);
        if (st.getItem(PREFIXO_PKCE + key) !== raw) throw new Error('storage');
      } catch {
        // Não redirecionar para o Google se a prova não sobreviver à navegação.
        throw new Error('Não foi possível preparar o retorno do login com segurança.');
      }
    },
    removeItem: (key: string) => {
      mem.delete(key);
      if (tipoPkce(key)) { try { storage().removeItem(PREFIXO_PKCE + key); } catch { /* expira automaticamente */ } }
    },
  };
}

let ultimoUidNativo: string | null = null;
let geracaoOperacaoNativa = 0;

export function obterGeracaoOperacaoSessaoNativa(): number {
  return geracaoOperacaoNativa;
}

function lerGrantOfflineArmazenadoParaUid(uid: string): string | null {
  if (!uid || typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(`tempus.acesso.v3.${uid}`);
    return raw && raw.split('.').length === 3 ? raw.trim() : null;
  } catch {
    return null;
  }
}

export async function salvarSessaoNativaSegura(
  sessao: { uid?: string; access_token: string; refresh_token: string; expires_at?: number | null; grant_offline?: string | null } | null,
  bridgeOverride?: BridgeNativa | null,
): Promise<{ ok: boolean; indisponivel?: boolean; descartada?: boolean }> {
  const bridge = bridgeOverride !== undefined ? bridgeOverride : criarBridgePadrao();
  if (!bridge) return { ok: false, indisponivel: false };

  if (!sessao) {
    geracaoOperacaoNativa += 1;
    ultimoUidNativo = null;
    try {
      await bridge.limpar();
      if (bridge.limparLegadoPreferences) await bridge.limparLegadoPreferences();
      return { ok: true };
    } catch {
      return { ok: false, indisponivel: true };
    }
  }
  const geracaoInicio = geracaoOperacaoNativa;

  const uidTemp = sessao.uid?.trim() || extrairUidDeJwt(sessao.access_token);
  const grantAnexado = sessao.grant_offline !== undefined
    ? sessao.grant_offline
    : lerGrantOfflineArmazenadoParaUid(uidTemp);

  const normalizada = normalizarPayloadSessao({
    uid: sessao.uid,
    access_token: sessao.access_token,
    refresh_token: sessao.refresh_token,
    expires_at: sessao.expires_at ?? null,
    saved_at: Date.now(),
    grant_offline: grantAnexado,
  });
  if (!normalizada) return { ok: false };

  // Verifica se o cofre seguro está disponível; sem fallback para armazenamento desprotegido.
  // O próprio plugin iOS valida a origem, a chamada e o resultado do Keychain.
  // Não condicionar a gravação ao callback de um probe independente, que pode
  // não retornar quando o WebView acabou de retomar. Sem fallback inseguro.
  const okDisp = bridge.plataforma === 'ios-capacitor' || await bridge.disponivel();
  if (!okDisp) {
    return { ok: false, indisponivel: true };
  }

  if (geracaoOperacaoNativa !== geracaoInicio) {
    return { ok: false, descartada: true };
  }

  // Isolamento por conta: ao trocar de usuário, incrementa geração e limpa o cofre anterior antes de gravar o novo.
  if (ultimoUidNativo && normalizada.uid && ultimoUidNativo !== normalizada.uid) {
    geracaoOperacaoNativa += 1;
    await bridge.limpar().catch(() => {});
  }
  const geracaoGravacao = geracaoOperacaoNativa;

  try {
    await bridge.salvar(JSON.stringify(normalizada));
    if (geracaoOperacaoNativa !== geracaoGravacao) {
      return { ok: false, descartada: true };
    }
    ultimoUidNativo = normalizada.uid || null;
    if (bridge.limparLegadoPreferences) await bridge.limparLegadoPreferences();
    return { ok: true };
  } catch {
    // Nunca faz fallback para Preferences, JSON ou localStorage.
    return { ok: false, indisponivel: true };
  }
}

export async function carregarSessaoNativaSegura(
  opts?: {
    bridge?: BridgeNativa | null;
    uidEsperado?: string | null;
    storage?: Pick<Storage, 'length' | 'key' | 'getItem' | 'removeItem'>;
    prazoLeituraMs?: number;
  },
): Promise<{ sessao: SessaoNativaSegura | null; migrada?: boolean; indisponivel?: boolean; descartada?: boolean }> {
  const bridge = opts?.bridge !== undefined ? opts.bridge : criarBridgePadrao();
  if (!bridge) return { sessao: null };
  const geracaoInicio = geracaoOperacaoNativa;

  // Leitura direta no iOS: o contrato do lerSessao já verifica a ponte e o
  // OSStatus; o probe adicional não é necessário e pode travar a abertura.
  // Prazo e nova tentativa SOMENTE para leitura, nunca para escrita/refresh.
  const lerComPrazo = async <T,>(ler: () => Promise<T>): Promise<T> => {
    if (bridge.plataforma !== 'ios-capacitor') return ler();
    const ms = opts?.prazoLeituraMs ?? 2000;
    try { return await comPrazo(ler, ms); }
    catch (e) {
      if (geracaoOperacaoNativa !== geracaoInicio) throw e;
      return comPrazo(ler, ms);
    }
  };

  try {
    const okDisp = bridge.plataforma === 'ios-capacitor' || await bridge.disponivel();
    if (geracaoOperacaoNativa !== geracaoInicio) return { sessao: null, descartada: true };
    if (!okDisp) return { sessao: null, indisponivel: true };
    const raw = await lerComPrazo(() => bridge.ler());
    if (geracaoOperacaoNativa !== geracaoInicio) {
      return { sessao: null, descartada: true };
    }
    const existente = normalizarPayloadSessao(raw);
    if (existente) {
      if (opts?.uidEsperado && existente.uid && existente.uid !== opts.uidEsperado) {
        return { sessao: null };
      }
      ultimoUidNativo = existente.uid || null;
      return { sessao: existente };
    }

    // Migração segura (iOS/Android): lê sessão legada em Preferences uma única vez, move para o Keychain/Keystore e apaga a legada.
    if (bridge.lerLegadoPreferences) {
      const legadaRaw = await lerComPrazo(() => bridge.lerLegadoPreferences!());
      if (geracaoOperacaoNativa !== geracaoInicio) return { sessao: null, descartada: true };
      const legada = normalizarPayloadSessao(legadaRaw);
      if (legada) {
        if (opts?.uidEsperado && legada.uid !== opts.uidEsperado) return { sessao: null };
        await bridge.salvar(JSON.stringify(legada));
        if (bridge.limparLegadoPreferences) await bridge.limparLegadoPreferences();
        ultimoUidNativo = legada.uid || null;
        return { sessao: legada, migrada: true };
      }
    }

    // Migração segura de WebView nativo antigo (localStorage sb-*-auth-token -> Keychain/Keystore -> limpa localStorage).
    const st = opts?.storage ?? (typeof localStorage !== 'undefined' ? localStorage : null);
    if (st) {
      for (let i = 0; i < st.length; i++) {
        const k = st.key(i);
        if (!k || !/^sb-.*-auth-token$/i.test(k)) continue;
        const val = st.getItem(k);
        const legadaLS = normalizarPayloadSessao(val);
        if (legadaLS) {
          if (opts?.uidEsperado && legadaLS.uid !== opts.uidEsperado) return { sessao: null };
          await bridge.salvar(JSON.stringify(legadaLS));
          limparTokensLocalStorageNativo(st);
          ultimoUidNativo = legadaLS.uid || null;
          return { sessao: legadaLS, migrada: true };
        }
      }
    }

    return { sessao: null };
  } catch {
    return { sessao: null, indisponivel: true };
  }
}

export async function limparSessaoNativaSegura(
  bridgeOverride?: BridgeNativa | null,
  storage?: Pick<Storage, 'length' | 'key' | 'removeItem'>,
): Promise<boolean> {
  geracaoOperacaoNativa += 1;
  ultimoUidNativo = null;
  limparTokensLocalStorageNativo(storage);
  const bridge = bridgeOverride !== undefined ? bridgeOverride : criarBridgePadrao();
  if (!bridge) return true;
  try {
    await bridge.limpar();
    if (bridge.limparLegadoPreferences) await bridge.limparLegadoPreferences();
    return true;
  } catch {
    return false;
  }
}
