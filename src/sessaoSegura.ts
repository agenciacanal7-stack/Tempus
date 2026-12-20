// Armazenamento seguro de credenciais de sessão (access_token e refresh_token) em plataformas nativas:
// - macOS (Tauri): macOS Keychain via Security.framework (save_session / load_session / clear_session)
// - iOS (Capacitor): iOS Keychain via CofreSessaoPlugin (Security.framework)
// - Futuro Android (Capacitor): Android Keystore via CofreSessaoPlugin (AES-256-GCM)
//
// Regra absoluta: em ambientes nativos, nunca gravar access_token/refresh_token em localStorage,
// Preferences, JSON em disco, logs ou URLs. Se o cofre seguro estiver indisponível, falha sem fallback inseguro.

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
    return {
      plataforma: plat,
      disponivel: async () => {
        try {
          const r = await cap.nativePromise<{ ok?: boolean }>('CofreSessao', 'disponivel');
          return Boolean(r?.ok);
        } catch {
          return false;
        }
      },
      salvar: async (payloadJson: string) => {
        await cap.nativePromise('CofreSessao', 'salvarSessao', { data: payloadJson });
      },
      ler: async () => {
        const r = await cap.nativePromise<{ data?: string | null }>('CofreSessao', 'lerSessao');
        return r?.data || null;
      },
      limpar: async () => {
        await cap.nativePromise('CofreSessao', 'limparSessao');
      },
      lerLegadoPreferences: async () => {
        try {
          const r = await cap.nativePromise<{ value?: string | null }>('Preferences', 'get', { key: 'tempus.sessao' });
          return r?.value || null;
        } catch {
          return null;
        }
      },
      limparLegadoPreferences: async () => {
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

// Storage em memória para o cliente Supabase quando rodando em app nativo:
// impede o SDK de gravar access_token/refresh_token em localStorage do WebView.
export function criarStorageMemoriaNativo(): Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> {
  const mem = new Map<string, string>();
  return {
    getItem: (key: string) => mem.get(key) ?? null,
    setItem: (key: string, value: string) => { mem.set(key, value); },
    removeItem: (key: string) => { mem.delete(key); },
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
  const okDisp = await bridge.disponivel();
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
  },
): Promise<{ sessao: SessaoNativaSegura | null; migrada?: boolean; indisponivel?: boolean; descartada?: boolean }> {
  const bridge = opts?.bridge !== undefined ? opts.bridge : criarBridgePadrao();
  if (!bridge) return { sessao: null };
  const geracaoInicio = geracaoOperacaoNativa;

  const okDisp = await bridge.disponivel();
  if (geracaoOperacaoNativa !== geracaoInicio) {
    return { sessao: null, descartada: true };
  }
  if (!okDisp) {
    // Mesmo indisponível, nunca lê/mantém tokens desprotegidos como fallback permanente.
    return { sessao: null, indisponivel: true };
  }

  try {
    const raw = await bridge.ler();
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
      const legadaRaw = await bridge.lerLegadoPreferences();
      const legada = normalizarPayloadSessao(legadaRaw);
      if (legada) {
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
