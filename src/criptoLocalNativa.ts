// Cifragem Autenticada Local para Apps Nativos (Opção C — Tarefa 1.6.3).
//
// Regras de segurança:
// 1. Ativa APENAS em apps nativos (iOS Capacitor com CryptoKit + Keychain; Desktop macOS quando
//    o binário nativo expuser a ponte validada). Na Web/PWA, opera estritamente sob Opção A
//    (nunca promete proteção por chave no navegador contra XSS ou perfil comprometido).
// 2. Chave aleatória por conta/aparelho guardada no cofre do SO em serviço SEPARADO dos tokens
//    de sessão (`app.dito.ios.content-key` / `app.dito.desktop.content-key`) com acessibilidade
//    `AfterFirstUnlockThisDeviceOnly`. A chave NUNCA é exportada para JS, localStorage, IDB ou logs.
// 3. Cifragem autenticada AES-256-GCM com nonce único de 96 bits (CSPRNG nativo) por operação e
//    AAD canônico vinculando `uid`, `id`, `tipo`, `v` e `kv` (versão da chave).
// 4. Valida conta ativa + geração antes de cifrar/decifrar; bloqueia após logout, troca de conta
//    ou expiração, e impede Conta B de decifrar dados da Conta A.
// 5. Fail-closed: quando o cofre nativo está indisponível/bloqueado em plataforma que exige Opção C,
//    NUNCA faz fallback silencioso gravando novos dados sensíveis em texto claro.
// 6. Migração incremental e idempotente (verify-before-cleanup): cifra, decifra de volta e compara
//    integridade antes de substituir o registro anterior; preserva o original em qualquer falha.

import { ehAmbienteNativo } from './sessaoSegura';
import { obterGeracaoSessaoItens, obterUidSessaoItens } from './sessaoItens';

export type TipoDadoCifrado = 'cache' | 'fila' | 'storage_conta';

export type EnvelopeCriptoV1 = {
  __dito_enc: true;
  v: 1;
  alg: 'AES-256-GCM';
  key_version: number;
  uid: string;
  id: string;
  tipo: TipoDadoCifrado;
  nonce_b64: string;
  ct_b64: string;
  aad_v: 1;
};

export type MotivoErroCripto =
  | 'nao_nativo'
  | 'cofre_indisponivel'
  | 'sem_sessao_ativa'
  | 'uid_divergente'
  | 'geracao_invalida'
  | 'aad_ou_integridade_invalida'
  | 'chave_ausente_ou_bloqueada'
  | 'envelope_invalido'
  | 'falha_migracao_verificacao';

export type ResultadoCripto<T> =
  | { ok: true; dados: T }
  | { ok: false; motivo: MotivoErroCripto; riscoExplicito?: boolean; detalhe?: string };

export type StatusCriptoLocal = {
  plataforma: 'ios' | 'desktop' | 'web';
  opcaoCAtiva: boolean;
  cofreDisponivel: boolean;
  shellCompativelOpcaoC: boolean;
  modoCompatibilidadeShellAntigo: boolean;
  motivoIndisponivel?: string;
};

export type EstadoChaveCofre = 'presente' | 'ausente' | 'temporariamente_indisponivel' | 'erro_cofre';

export type PonteCriptoNativa = {
  plataforma: 'ios' | 'desktop';
  disponivel: () => Promise<{ ok: boolean; status?: number; motivo?: string }>;
  verificarChave?: (params: { uid: string; key_version?: number }) => Promise<{ estado: EstadoChaveCofre; status?: number; key_version?: number }>;
  cifrar: (params: {
    uid: string;
    plaintext: string;
    aad: string;
    keyVersion?: number;
  }) => Promise<{ nonce_b64: string; ct_b64: string; key_version: number }>;
  decifrar: (params: {
    uid: string;
    nonce_b64: string;
    ct_b64: string;
    aad: string;
    key_version: number;
  }) => Promise<{ plaintext: string }>;
  rotacionarChave: (params: { uid: string }) => Promise<{ key_version: number }>;
  revogarChave?: (params: { uid: string; key_version?: number }) => Promise<{ ok: boolean }>;
};

type CapacitorCofreConteudoPlugin = {
  disponivel: () => Promise<{ ok?: boolean; status?: number }>;
  verificarChave?: (args: { uid: string; key_version?: number }) => Promise<{ estado?: EstadoChaveCofre; status?: number; key_version?: number }>;
  cifrar: (args: { uid: string; plaintext: string; aad: string; keyVersion?: number }) => Promise<{
    nonce_b64: string;
    ct_b64: string;
    key_version: number;
  }>;
  decifrar: (args: { uid: string; nonce_b64: string; ct_b64: string; aad: string; key_version: number }) => Promise<{
    plaintext: string;
  }>;
  rotacionarChave: (args: { uid: string }) => Promise<{ key_version: number }>;
  revogarChave?: (args: { uid: string; key_version?: number }) => Promise<{ ok?: boolean }>;
};

type JanelaCripto = Window & {
  Capacitor?: {
    isNativePlatform?: () => boolean;
    getPlatform?: () => string;
    Plugins?: {
      CofreConteudo?: CapacitorCofreConteudoPlugin;
    };
  };
  __TAURI_INTERNALS__?: {
    invoke?: <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
  };
  __TAURI__?: {
    core?: {
      invoke?: <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
    };
  };
};

let ponteOverrideTeste: PonteCriptoNativa | null = null;
let contextoAuthOverrideTeste: (() => { uid: string | null; geracao: number }) | null = null;
let desktopOpcaoCConfirmada: boolean | null = null;

function obterTauriInvoke(w: JanelaCripto): (<T>(cmd: string, args?: Record<string, unknown>) => Promise<T>) | null {
  if (typeof w.__TAURI__?.core?.invoke === 'function') return w.__TAURI__.core.invoke;
  if (typeof w.__TAURI_INTERNALS__?.invoke === 'function') return w.__TAURI_INTERNALS__.invoke;
  return null;
}

export function configurarPonteCriptoParaTeste(
  ponte: PonteCriptoNativa | null,
  contextoAuth?: (() => { uid: string | null; geracao: number }) | null,
): void {
  ponteOverrideTeste = ponte;
  contextoAuthOverrideTeste = contextoAuth ?? null;
  desktopOpcaoCConfirmada = null;
}

export function montarAadCanonico(params: {
  uid: string;
  id: string;
  tipo: TipoDadoCifrado;
  v: 1;
  key_version: number;
}): string {
  const uid = String(params.uid || '').trim();
  const id = String(params.id || '').trim();
  const tipo = params.tipo;
  const v = params.v;
  const kv = Math.max(1, Math.floor(Number(params.key_version) || 1));
  return `dito:v${v}|uid=${uid}|id=${id}|tipo=${tipo}|kv=${kv}`;
}

export function ehEnvelopeCifrado(valor: unknown): valor is EnvelopeCriptoV1 {
  if (!valor || typeof valor !== 'object') return false;
  const v = valor as Partial<EnvelopeCriptoV1>;
  return (
    v.__dito_enc === true
    && v.v === 1
    && v.alg === 'AES-256-GCM'
    && v.aad_v === 1
    && typeof v.key_version === 'number'
    && Number.isInteger(v.key_version)
    && v.key_version >= 1
    && typeof v.uid === 'string'
    && v.uid.trim().length > 0
    && typeof v.id === 'string'
    && v.id.trim().length > 0
    && (v.tipo === 'cache' || v.tipo === 'fila' || v.tipo === 'storage_conta')
    && typeof v.nonce_b64 === 'string'
    && v.nonce_b64.length > 0
    && typeof v.ct_b64 === 'string'
    && v.ct_b64.length > 0
  );
}

function obterPonteNativa(): PonteCriptoNativa | null {
  if (ponteOverrideTeste) return ponteOverrideTeste;
  if (typeof window === 'undefined') return null;
  const w = window as JanelaCripto;

  // iOS Capacitor: usa CofreConteudoPlugin (CryptoKit AES-256-GCM + Keychain separado).
  const cap = w.Capacitor;
  if (cap?.isNativePlatform?.() && cap.getPlatform?.() === 'ios' && cap.Plugins?.CofreConteudo) {
    const plug = cap.Plugins.CofreConteudo;
    return {
      plataforma: 'ios',
      disponivel: async () => {
        const r = await plug.disponivel();
        return { ok: Boolean(r?.ok), status: r?.status };
      },
      verificarChave: plug.verificarChave
        ? async (p) => {
            const r = await plug.verificarChave!(p);
            return {
              estado: r?.estado ?? 'erro_cofre',
              status: r?.status,
              key_version: r?.key_version,
            };
          }
        : undefined,
      cifrar: (p) => plug.cifrar(p),
      decifrar: (p) => plug.decifrar(p),
      rotacionarChave: (p) => plug.rotacionarChave(p),
      revogarChave: plug.revogarChave
        ? async (p) => ({ ok: Boolean((await plug.revogarChave!(p))?.ok) })
        : undefined,
    };
  }

  // Desktop macOS (Tauri): ativa Opção C (Keychain + Rust AES-256-GCM) quando o binário nativo
  // expuser os comandos validados `content_crypto_*`. Sem eles, opera em modo compatibilidade sem fallback inseguro.
  const invoke = obterTauriInvoke(w);
  if (typeof invoke === 'function') {
    return {
      plataforma: 'desktop',
      disponivel: async () => {
        try {
          const r = await invoke<{ available?: boolean; motivo?: string }>('content_crypto_status');
          const ok = Boolean(r?.available);
          desktopOpcaoCConfirmada = ok;
          return { ok, motivo: r?.motivo };
        } catch {
          desktopOpcaoCConfirmada = false;
          return { ok: false, motivo: 'build_desktop_sem_cofre_conteudo' };
        }
      },
      verificarChave: async (p) => {
        const r = await invoke<{ estado?: EstadoChaveCofre; status?: number; key_version?: number }>('content_crypto_check_key', {
          uid: p.uid,
          keyVersion: p.key_version,
        });
        return {
          estado: r?.estado ?? 'erro_cofre',
          status: r?.status,
          key_version: r?.key_version,
        };
      },
      cifrar: (p) => invoke('content_crypto_encrypt', {
        uid: p.uid,
        plaintext: p.plaintext,
        aad: p.aad,
        keyVersion: p.keyVersion,
      }),
      decifrar: (p) => invoke('content_crypto_decrypt', {
        uid: p.uid,
        nonceB64: p.nonce_b64,
        ctB64: p.ct_b64,
        aad: p.aad,
        keyVersion: p.key_version,
      }),
      rotacionarChave: (p) => invoke('content_crypto_rotate_key', { uid: p.uid }),
      revogarChave: async (p) => ({
        ok: Boolean(await invoke<boolean>('content_crypto_revoke_key', { uid: p.uid, keyVersion: p.key_version ?? 1 })),
      }),
    };
  }

  return null;
}

function obterContextoSessaoAtiva(): { uid: string | null; geracao: number } {
  if (contextoAuthOverrideTeste) return contextoAuthOverrideTeste();
  return {
    uid: obterUidSessaoItens(),
    geracao: obterGeracaoSessaoItens(),
  };
}

function validarPortaoSessao(
  uidAlvo: string,
  geracaoEsperada?: number,
): { ok: true; geracao: number } | { ok: false; motivo: MotivoErroCripto } {
  const uidLimpo = String(uidAlvo || '').trim();
  const ctx = obterContextoSessaoAtiva();
  if (!ctx.uid) return { ok: false, motivo: 'sem_sessao_ativa' };
  if (!uidLimpo || ctx.uid !== uidLimpo) return { ok: false, motivo: 'uid_divergente' };
  if (geracaoEsperada !== undefined && ctx.geracao !== geracaoEsperada) {
    return { ok: false, motivo: 'geracao_invalida' };
  }
  return { ok: true, geracao: ctx.geracao };
}

function emitirAlertaCofreIndisponivel(motivo: MotivoErroCripto, detalhe?: string) {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(new CustomEvent('tempus-cripto-alerta', {
      detail: { motivo, detalhe: detalhe || 'Cofre de criptografia nativo indisponível; novos dados sensíveis não foram gravados em texto claro.' },
    }));
  } catch { /* ignora */ }
}

export function detectarCompatibilidadeShellNativo(): {
  plataforma: 'ios' | 'desktop' | 'web';
  shellCompativelOpcaoC: boolean;
  modoCompatibilidadeShellAntigo: boolean;
} {
  if (ponteOverrideTeste) {
    return {
      plataforma: ponteOverrideTeste.plataforma,
      shellCompativelOpcaoC: true,
      modoCompatibilidadeShellAntigo: false,
    };
  }
  if (typeof window === 'undefined') {
    return { plataforma: 'web', shellCompativelOpcaoC: false, modoCompatibilidadeShellAntigo: false };
  }
  const w = window as JanelaCripto;
  const cap = w.Capacitor;
  if (cap?.isNativePlatform?.() && cap.getPlatform?.() === 'ios') {
    const temPlugin = Boolean(cap.Plugins?.CofreConteudo);
    return {
      plataforma: 'ios',
      shellCompativelOpcaoC: temPlugin,
      modoCompatibilidadeShellAntigo: !temPlugin,
    };
  }
  if (obterTauriInvoke(w)) {
    const suportado = desktopOpcaoCConfirmada === true;
    return {
      plataforma: 'desktop',
      shellCompativelOpcaoC: suportado,
      modoCompatibilidadeShellAntigo: !suportado,
    };
  }
  return { plataforma: 'web', shellCompativelOpcaoC: false, modoCompatibilidadeShellAntigo: false };
}

export async function consultarStatusCriptoLocal(): Promise<StatusCriptoLocal> {
  const compat = detectarCompatibilidadeShellNativo();
  const ponte = obterPonteNativa();
  if (!ponte) {
    return {
      plataforma: compat.plataforma,
      opcaoCAtiva: false,
      cofreDisponivel: false,
      shellCompativelOpcaoC: false,
      modoCompatibilidadeShellAntigo: compat.modoCompatibilidadeShellAntigo,
      motivoIndisponivel: compat.modoCompatibilidadeShellAntigo
        ? 'shell_nativo_antigo_opcao_a'
        : (ehAmbienteNativo() ? 'ponte_nativa_ausente' : 'web_opcao_a_somente'),
    };
  }
  try {
    const st = await ponte.disponivel();
    if (ponte.plataforma === 'desktop') {
      desktopOpcaoCConfirmada = Boolean(st.ok);
    }
    const shellAntigo = !st.ok && st.motivo === 'build_desktop_sem_cofre_conteudo';
    return {
      plataforma: ponte.plataforma,
      opcaoCAtiva: Boolean(st.ok),
      cofreDisponivel: Boolean(st.ok),
      shellCompativelOpcaoC: !shellAntigo,
      modoCompatibilidadeShellAntigo: shellAntigo,
      motivoIndisponivel: st.ok ? undefined : (st.motivo || 'cofre_indisponivel'),
    };
  } catch {
    if (ponte.plataforma === 'desktop') desktopOpcaoCConfirmada = false;
    return {
      plataforma: ponte.plataforma,
      opcaoCAtiva: false,
      cofreDisponivel: false,
      shellCompativelOpcaoC: compat.shellCompativelOpcaoC,
      modoCompatibilidadeShellAntigo: compat.modoCompatibilidadeShellAntigo,
      motivoIndisponivel: 'cofre_indisponivel',
    };
  }
}

export async function verificarChaveCriptoLocal(
  uid: string,
  keyVersion?: number,
): Promise<{ estado: EstadoChaveCofre; status?: number; key_version?: number } | null> {
  const ponte = obterPonteNativa();
  if (!ponte || !ponte.verificarChave) return null;
  const gate = validarPortaoSessao(uid);
  if (!gate.ok) return null;
  try {
    return await ponte.verificarChave({ uid: uid.trim(), key_version: keyVersion });
  } catch {
    return { estado: 'erro_cofre' };
  }
}

export function deveExigirCifragemNativa(): boolean {
  const ponte = obterPonteNativa();
  if (!ponte) return false;
  // iOS com CofreConteudoPlugin presente exige Opção C sem fallback silencioso para texto claro.
  // iOS antigo sem o plugin retorna ponte === null (compatibilidade Opção A, sem bloquear gravações).
  if (ponte.plataforma === 'ios') return true;
  // Em testes com ponte injetada, exige sempre Opção C.
  if (ponteOverrideTeste) return true;
  // Desktop Tauri 1.4.0+ exige Opção C (Keychain + Rust AES-256-GCM) assim que content_crypto_status confirmar disponibilidade.
  if (ponte.plataforma === 'desktop' && desktopOpcaoCConfirmada === true) return true;
  // Desktop Tauri antigo (1.3.1) sem comando Rust content_crypto_* opera em compatibilidade Opção A até atualização.
  return false;
}

export async function cifrarDadoLocal<T>(params: {
  uid: string;
  id: string;
  tipo: TipoDadoCifrado;
  dados: T;
  keyVersion?: number;
  geracaoEsperada?: number;
}): Promise<ResultadoCripto<EnvelopeCriptoV1>> {
  const ponte = obterPonteNativa();
  if (!ponte) return { ok: false, motivo: 'nao_nativo' };

  const gate = validarPortaoSessao(params.uid, params.geracaoEsperada);
  if (!gate.ok) return { ok: false, motivo: gate.motivo };

  const uid = String(params.uid).trim();
  const id = String(params.id).trim();
  const kvSolicitada = params.keyVersion && params.keyVersion >= 1 ? Math.floor(params.keyVersion) : 1;

  try {
    const st = await ponte.disponivel();
    if (!st.ok) {
      emitirAlertaCofreIndisponivel('cofre_indisponivel', st.motivo);
      return { ok: false, motivo: 'cofre_indisponivel', riscoExplicito: true, detalhe: st.motivo };
    }

    const plaintext = JSON.stringify(params.dados);
    const aad = montarAadCanonico({ uid, id, tipo: params.tipo, v: 1, key_version: kvSolicitada });
    const enc = await ponte.cifrar({ uid, plaintext, aad, keyVersion: kvSolicitada });

    // Revalida portão de sessão após operação assíncrona (protege contra logout/troca em voo).
    const gatePos = validarPortaoSessao(uid, gate.geracao);
    if (!gatePos.ok) return { ok: false, motivo: gatePos.motivo };

    if (!enc?.nonce_b64 || !enc?.ct_b64 || !Number.isInteger(enc.key_version) || enc.key_version < 1) {
      emitirAlertaCofreIndisponivel('cofre_indisponivel');
      return { ok: false, motivo: 'cofre_indisponivel', riscoExplicito: true };
    }

    // Se a ponte retornou key_version diferente da solicitada (ex.: após rotação), o AAD deve
    // refletir exatamente o key_version usado na cifragem.
    const envelope: EnvelopeCriptoV1 = {
      __dito_enc: true,
      v: 1,
      alg: 'AES-256-GCM',
      key_version: enc.key_version,
      uid,
      id,
      tipo: params.tipo,
      nonce_b64: enc.nonce_b64,
      ct_b64: enc.ct_b64,
      aad_v: 1,
    };
    return { ok: true, dados: envelope };
  } catch (e) {
    emitirAlertaCofreIndisponivel('cofre_indisponivel', (e as Error)?.message);
    return { ok: false, motivo: 'cofre_indisponivel', riscoExplicito: true, detalhe: (e as Error)?.message };
  }
}

export async function decifrarDadoLocal<T>(params: {
  uidEsperado: string;
  idEsperado: string;
  tipoEsperado: TipoDadoCifrado;
  envelope: unknown;
  geracaoEsperada?: number;
}): Promise<ResultadoCripto<T>> {
  const ponte = obterPonteNativa();
  if (!ponte) return { ok: false, motivo: 'nao_nativo' };

  if (!ehEnvelopeCifrado(params.envelope)) {
    return { ok: false, motivo: 'envelope_invalido' };
  }
  const env = params.envelope;

  const gate = validarPortaoSessao(params.uidEsperado, params.geracaoEsperada);
  if (!gate.ok) return { ok: false, motivo: gate.motivo };

  // Verifica vinculação lógica antes mesmo de chamar o cofre nativo (impede troca de registro ou conta).
  if (env.uid !== String(params.uidEsperado).trim()) {
    return { ok: false, motivo: 'uid_divergente' };
  }
  if (env.id !== String(params.idEsperado).trim() || env.tipo !== params.tipoEsperado) {
    return { ok: false, motivo: 'aad_ou_integridade_invalida' };
  }

  try {
    const st = await ponte.disponivel();
    if (!st.ok) {
      return { ok: false, motivo: 'chave_ausente_ou_bloqueada', riscoExplicito: true, detalhe: st.motivo };
    }

    const aad = montarAadCanonico({
      uid: env.uid,
      id: env.id,
      tipo: env.tipo,
      v: env.v,
      key_version: env.key_version,
    });
    const dec = await ponte.decifrar({
      uid: env.uid,
      nonce_b64: env.nonce_b64,
      ct_b64: env.ct_b64,
      aad,
      key_version: env.key_version,
    });

    // Revalida portão de sessão após decifragem (evita retorno após logout/troca em voo).
    const gatePos = validarPortaoSessao(params.uidEsperado, gate.geracao);
    if (!gatePos.ok) return { ok: false, motivo: gatePos.motivo };

    const parsed = JSON.parse(dec.plaintext) as T;
    return { ok: true, dados: parsed };
  } catch (e) {
    const msg = String((e as Error)?.message || '').toLowerCase();
    if (msg.includes('chave') || msg.includes('key') || msg.includes('not_found') || msg.includes('locked')) {
      return { ok: false, motivo: 'chave_ausente_ou_bloqueada', riscoExplicito: true, detalhe: (e as Error)?.message };
    }
    return { ok: false, motivo: 'aad_ou_integridade_invalida', detalhe: (e as Error)?.message };
  }
}

/**
 * Migração incremental e idempotente (verify-before-cleanup):
 * - Se o registro já estiver em EnvelopeCriptoV1 íntegro (na versão alvo), não regrava (idempotente).
 * - Se estiver em texto claro ou versão antiga de chave, cifra → decifra de volta → compara integridade
 *   canônica antes de chamar `persistirEnvelope`. Em qualquer falha, o registro original é preservado intacto.
 */
export async function migrarRegistroComVerificacao<T>(params: {
  uid: string;
  id: string;
  tipo: TipoDadoCifrado;
  valorAtual: T | EnvelopeCriptoV1;
  keyVersionAlvo?: number;
  persistirEnvelope: (env: EnvelopeCriptoV1) => Promise<void>;
}): Promise<{ status: 'ja_cifrado' | 'migrado' | 'falha_preservado_original'; motivo?: MotivoErroCripto }> {
  const kvAlvo = params.keyVersionAlvo && params.keyVersionAlvo >= 1 ? Math.floor(params.keyVersionAlvo) : 1;

  let dadosPlanos: T;
  if (ehEnvelopeCifrado(params.valorAtual)) {
    if (params.valorAtual.key_version === kvAlvo && params.valorAtual.uid === params.uid && params.valorAtual.id === params.id) {
      return { status: 'ja_cifrado' };
    }
    const dec = await decifrarDadoLocal<T>({
      uidEsperado: params.uid,
      idEsperado: params.id,
      tipoEsperado: params.tipo,
      envelope: params.valorAtual,
    });
    if (!dec.ok) return { status: 'falha_preservado_original', motivo: dec.motivo };
    dadosPlanos = dec.dados;
  } else {
    dadosPlanos = params.valorAtual as T;
  }

  const serialOriginal = JSON.stringify(dadosPlanos);
  const enc = await cifrarDadoLocal<T>({
    uid: params.uid,
    id: params.id,
    tipo: params.tipo,
    dados: dadosPlanos,
    keyVersion: kvAlvo,
  });
  if (!enc.ok) return { status: 'falha_preservado_original', motivo: enc.motivo };

  // Verifica integridade fazendo roundtrip real (cifra → decifra → compara) ANTES de substituir a cópia anterior.
  const verif = await decifrarDadoLocal<T>({
    uidEsperado: params.uid,
    idEsperado: params.id,
    tipoEsperado: params.tipo,
    envelope: enc.dados,
  });
  if (!verif.ok || JSON.stringify(verif.dados) !== serialOriginal) {
    return { status: 'falha_preservado_original', motivo: 'falha_migracao_verificacao' };
  }

  try {
    await params.persistirEnvelope(enc.dados);
    return { status: 'migrado' };
  } catch {
    return { status: 'falha_preservado_original', motivo: 'cofre_indisponivel' };
  }
}

export async function rotacionarChaveConteudoConta(uid: string): Promise<ResultadoCripto<{ key_version: number }>> {
  const ponte = obterPonteNativa();
  if (!ponte) return { ok: false, motivo: 'nao_nativo' };
  const gate = validarPortaoSessao(uid);
  if (!gate.ok) return { ok: false, motivo: gate.motivo };
  try {
    const r = await ponte.rotacionarChave({ uid: uid.trim() });
    if (!Number.isInteger(r?.key_version) || r.key_version < 1) {
      return { ok: false, motivo: 'cofre_indisponivel', riscoExplicito: true };
    }
    return { ok: true, dados: { key_version: r.key_version } };
  } catch (e) {
    return { ok: false, motivo: 'cofre_indisponivel', riscoExplicito: true, detalhe: (e as Error)?.message };
  }
}
