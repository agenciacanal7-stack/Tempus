// Segurança de cadastro, login, recuperação de senha, PKCE e encerramento global de sessões.
// Compatível com Web, PWA, Desktop (macOS Tauri), iOS (Capacitor) e futuro Android.

export type AcaoAuth = 'entrar' | 'criar' | 'recuperar' | 'redefinir';

export type ResultadoValidacaoSenha = {
  valida: boolean;
  forca: 'fraca' | 'boa' | 'forte';
  motivo?: string;
};

export type EstadoRetornoAuth = {
  modoRecuperacao: boolean;
  temCodigoPkce: boolean;
  temTokensHash: boolean;
  linkExpiradoOuInvalido: boolean;
  mensagemErro: string | null;
};

export type ResultadoRateLimit = {
  permitido: boolean;
  aguardarSegundos: number;
  tentativas: number;
};

const SENHAS_COMUNS = new Set([
  '1234567890', '12345678901', '123456789012', '0123456789', '9876543210',
  'password12', 'password123', 'password1234', 'qwerty1234', 'qwertyuiop',
  'abcdefghij', 'senhasegura', 'minhasenha', 'minhasenha1', 'mudar12345',
  'admin12345', 'administrador', 'tempus1234', 'dito123456', 'dito12345678',
  '1111111111', '0000000000', 'aaaaaaaaaa', 'asdfghjklm', 'zxcvbnmasd',
  'letmein123', 'welcome123', 'iloveyou12', 'brasil1234', 'saopaulo12',
]);

export const TAMANHO_MIN_NOVA_SENHA = 10;
export const TAMANHO_MAX_NOVA_SENHA = 128;

/**
 * Valida novas senhas e redefinições seguindo boas práticas atuais (NIST SP 800-63B):
 * - Aceita frases-senha longas, espaços, acentos, Unicode e senhas de gerenciadores.
 * - Rejeita apenas senhas curtas, triviais/comuns, repetitivas ou iguais ao e-mail.
 * - NUNCA deve ser aplicada para bloquear usuários existentes no login.
 */
export function validarNovaSenha(senha: string, email?: string): ResultadoValidacaoSenha {
  if (typeof senha !== 'string' || senha.length < TAMANHO_MIN_NOVA_SENHA) {
    return {
      valida: false,
      forca: 'fraca',
      motivo: `Use pelo menos ${TAMANHO_MIN_NOVA_SENHA} caracteres. Frases-senha (com espaços) e gerenciadores de senhas são bem-vindos.`,
    };
  }
  if (senha.length > TAMANHO_MAX_NOVA_SENHA) {
    return {
      valida: false,
      forca: 'fraca',
      motivo: `A senha pode ter no máximo ${TAMANHO_MAX_NOVA_SENHA} caracteres.`,
    };
  }

  const semEspacosExtremos = senha.trim();
  if (semEspacosExtremos.length < TAMANHO_MIN_NOVA_SENHA) {
    return {
      valida: false,
      forca: 'fraca',
      motivo: `Use pelo menos ${TAMANHO_MIN_NOVA_SENHA} caracteres além de espaços no início ou no fim.`,
    };
  }

  const compacta = senha.toLowerCase().replace(/\s+/g, '');
  if (SENHAS_COMUNS.has(compacta)) {
    return {
      valida: false,
      forca: 'fraca',
      motivo: 'Essa senha é muito comum. Tente uma frase pessoal com 3 ou mais palavras ou use seu gerenciador de senhas.',
    };
  }

  // Rejeita repetição trivial (ex.: "aaaaaaaaaa" ou "ababababab").
  const unicos = new Set(compacta.split(''));
  if (unicos.size <= 2) {
    return {
      valida: false,
      forca: 'fraca',
      motivo: 'Evite repetir os mesmos caracteres. Use uma frase-senha ou combine palavras diferentes.',
    };
  }

  // Rejeita correspondência direta com o e-mail ou parte local do e-mail.
  const emailNorm = (email || '').trim().toLowerCase();
  if (emailNorm) {
    const parteLocal = emailNorm.split('@')[0] || '';
    if (compacta === emailNorm || (parteLocal.length >= 4 && compacta === parteLocal)) {
      return {
        valida: false,
        forca: 'fraca',
        motivo: 'A senha não pode ser igual ao seu e-mail.',
      };
    }
  }

  const temVariedade = /[a-zA-ZÀ-ÿ]/.test(senha) && (/\d/.test(senha) || /[^a-zA-ZÀ-ÿ0-9]/.test(senha) || /\s/.test(senha));
  const forca: 'boa' | 'forte' = senha.length >= 14 || (senha.length >= 12 && temVariedade) ? 'forte' : 'boa';
  return { valida: true, forca };
}

/**
 * Monta URL de retorno segura para fluxos PKCE / recuperação / OAuth em Web, PWA, Desktop, iOS e Android.
 * Rejeita esquemas perigosos e origens não confiáveis.
 */
export function obterUrlRetornoAuthSeguro(
  destino: 'inicio' | 'redefinir',
  originOverride?: string,
): string {
  const bruto = (originOverride ?? (typeof window !== 'undefined' ? window.location.origin : '')).trim();
  const sufixo = destino === 'redefinir' ? '/#redefinir-senha' : '/';

  if (!bruto) return sufixo;
  try {
    const u = new URL(bruto);
    const protocoloPermitido =
      u.protocol === 'https:' ||
      (u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1')) ||
      u.protocol === 'capacitor:' ||
      u.protocol === 'tauri:';
    if (!protocoloPermitido) return sufixo;
    const base = u.protocol === 'capacitor:' || u.protocol === 'tauri:'
      ? (u.host ? `${u.protocol}//${u.host}` : '')
      : u.origin;
    if (!base || base === 'null') return sufixo;
    return `${base}${sufixo}`;
  } catch {
    return sufixo;
  }
}

/**
 * Inspeciona query e hash da URL atual para detectar retorno de recuperação de senha,
 * código PKCE ou links expirados/inválidos/já utilizados.
 */
export function detectarEstadoRetornoAuth(href: string): EstadoRetornoAuth {
  try {
    const u = new URL(href, 'https://dito.local');
    const q = u.searchParams;
    const rawHash = u.hash.replace(/^#/, '');
    const hashQuery = rawHash.includes('=') ? new URLSearchParams(rawHash.replace(/^[^?]*\?/, '')) : new URLSearchParams();

    const code = q.get('code');
    const tipo = (q.get('type') || hashQuery.get('type') || '').toLowerCase();
    const erro = (q.get('error') || hashQuery.get('error') || '').toLowerCase();
    const erroCode = (q.get('error_code') || hashQuery.get('error_code') || '').toLowerCase();
    const erroDesc = (q.get('error_description') || hashQuery.get('error_description') || '').toLowerCase();

    const ehHashRedefinir = rawHash === 'redefinir-senha' || rawHash.startsWith('redefinir-senha?') || rawHash.startsWith('redefinir-senha/');
    const temTokensHash = Boolean(hashQuery.get('access_token') || hashQuery.get('refresh_token'));
    const temCodigoPkce = Boolean(code);

    const linkExpiradoOuInvalido = Boolean(
      erro ||
      erroCode ||
      /otp_expired|expired|invalid|already|access_denied/.test(`${erro} ${erroCode} ${erroDesc}`),
    );

    const modoRecuperacao = !linkExpiradoOuInvalido && (tipo === 'recovery' || ehHashRedefinir);

    let mensagemErro: string | null = null;
    if (linkExpiradoOuInvalido) {
      mensagemErro = 'Este link de acesso ou recuperação expirou, é inválido ou já foi usado. Solicite um novo link.';
    }

    return {
      modoRecuperacao,
      temCodigoPkce,
      temTokensHash,
      linkExpiradoOuInvalido,
      mensagemErro,
    };
  } catch {
    return {
      modoRecuperacao: false,
      temCodigoPkce: false,
      temTokensHash: false,
      linkExpiradoOuInvalido: false,
      mensagemErro: null,
    };
  }
}

/**
 * Remove parâmetros sensíveis de autenticação (?code=, ?error=, #access_token=...) da barra de endereço
 * sem recarregar a página e preservando #redefinir-senha quando aplicável.
 */
export function limparParametrosAuthUrl(manterHashRedefinir = false) {
  if (typeof window === 'undefined' || !window.history?.replaceState) return;
  const destino = manterHashRedefinir ? '/#redefinir-senha' : '/';
  try {
    window.history.replaceState(null, '', destino);
  } catch {
    // Ignora em ambientes sem history manipulável.
  }
}

type EstadoTentativas = {
  tentativas: number;
  bloqueadoAte: number;
  ultimoEm: number;
};

const CHAVE_RL_PREFIXO = 'tempus.auth_rl.';
const JANELA_RESET_MS = 15 * 60 * 1000;

function lerEstadoRL(acao: AcaoAuth, storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>): EstadoTentativas {
  try {
    const s = storage ?? (typeof localStorage !== 'undefined' ? localStorage : undefined);
    if (!s) return { tentativas: 0, bloqueadoAte: 0, ultimoEm: 0 };
    const raw = s.getItem(`${CHAVE_RL_PREFIXO}${acao}`);
    if (!raw) return { tentativas: 0, bloqueadoAte: 0, ultimoEm: 0 };
    const j = JSON.parse(raw) as Partial<EstadoTentativas>;
    return {
      tentativas: Number(j.tentativas) || 0,
      bloqueadoAte: Number(j.bloqueadoAte) || 0,
      ultimoEm: Number(j.ultimoEm) || 0,
    };
  } catch {
    return { tentativas: 0, bloqueadoAte: 0, ultimoEm: 0 };
  }
}

function salvarEstadoRL(acao: AcaoAuth, est: EstadoTentativas | null, storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>) {
  try {
    const s = storage ?? (typeof localStorage !== 'undefined' ? localStorage : undefined);
    if (!s) return;
    if (!est) s.removeItem(`${CHAVE_RL_PREFIXO}${acao}`);
    else s.setItem(`${CHAVE_RL_PREFIXO}${acao}`, JSON.stringify(est));
  } catch {
    // Sem storage disponível.
  }
}

/**
 * Verifica se há espera progressiva ativa para evitar tentativas excessivas em cadastro, login e recuperação.
 */
export function verificarRateLimitAuth(
  acao: AcaoAuth,
  agoraMs = Date.now(),
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>,
): ResultadoRateLimit {
  const est = lerEstadoRL(acao, storage);
  if (est.ultimoEm && agoraMs - est.ultimoEm > JANELA_RESET_MS && agoraMs >= est.bloqueadoAte) {
    salvarEstadoRL(acao, null, storage);
    return { permitido: true, aguardarSegundos: 0, tentativas: 0 };
  }
  if (est.bloqueadoAte > agoraMs) {
    return {
      permitido: false,
      aguardarSegundos: Math.max(1, Math.ceil((est.bloqueadoAte - agoraMs) / 1000)),
      tentativas: est.tentativas,
    };
  }
  return { permitido: true, aguardarSegundos: 0, tentativas: est.tentativas };
}

/**
 * Registra tentativa de autenticação e aplica espera progressiva quando necessário.
 */
export function registrarTentativaAuth(
  acao: AcaoAuth,
  sucesso: boolean,
  agoraMs = Date.now(),
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>,
): ResultadoRateLimit {
  if (acao === 'recuperar') {
    // Mesmo em sucesso, impõe intervalo de 60s para evitar disparo em massa e sondagem de contas.
    const proximo: EstadoTentativas = { tentativas: 1, bloqueadoAte: agoraMs + 60_000, ultimoEm: agoraMs };
    salvarEstadoRL(acao, proximo, storage);
    return { permitido: false, aguardarSegundos: 60, tentativas: 1 };
  }

  if (sucesso) {
    salvarEstadoRL(acao, null, storage);
    return { permitido: true, aguardarSegundos: 0, tentativas: 0 };
  }

  const atual = lerEstadoRL(acao, storage);
  const tentativas = (atual.ultimoEm && agoraMs - atual.ultimoEm > JANELA_RESET_MS ? 0 : atual.tentativas) + 1;
  const limite = acao === 'criar' ? 3 : 5;
  let esperaSeg = 0;
  if (tentativas >= limite) {
    const excesso = tentativas - limite;
    esperaSeg = Math.min(300, (acao === 'criar' ? 30 : 15) * Math.pow(2, excesso));
  }
  const bloqueadoAte = esperaSeg > 0 ? agoraMs + esperaSeg * 1000 : 0;
  salvarEstadoRL(acao, { tentativas, bloqueadoAte, ultimoEm: agoraMs }, storage);
  return { permitido: esperaSeg === 0, aguardarSegundos: esperaSeg, tentativas };
}

/**
 * Mapeia erros de autenticação para mensagens neutras e seguras, evitando enumeração de contas.
 */
export function mapearErroAuthSeguro(acao: AcaoAuth | 'google', err: unknown): string {
  const msg = String((err as { message?: string })?.message || err || '').toLowerCase();

  if (/failed to fetch|network|offline|load failed|timeout/.test(msg)) {
    return 'Sem conexão com a internet no momento. Verifique sua rede e tente novamente.';
  }
  if (/rate limit|too many requests|429|for security purposes/.test(msg)) {
    return 'Muitas tentativas em sequência. Aguarde alguns instantes antes de tentar novamente.';
  }

  if (acao === 'entrar') {
    return 'E-mail ou senha incorretos. Confira os dados ou toque em "Esqueci minha senha".';
  }
  if (acao === 'criar') {
    if (/weak|password|senha/.test(msg)) {
      return 'Escolha uma senha mais segura (mínimo de 10 caracteres, podendo ser uma frase-senha).';
    }
    // Resposta neutra: nunca confirma nem nega se o e-mail já existe.
    return 'Não foi possível concluir agora. Se você já tem conta com este e-mail, tente entrar ou usar "Esqueci minha senha".';
  }
  if (acao === 'recuperar') {
    // Sempre neutro para não revelar se o e-mail está cadastrado.
    return 'Se encontrarmos uma conta com este e-mail, enviaremos um link temporário para redefinir sua senha.';
  }
  if (acao === 'redefinir') {
    if (/same password|different from the old/.test(msg)) {
      return 'Escolha uma senha diferente da senha atual.';
    }
    if (/expired|invalid|otp|session|token|missing/.test(msg)) {
      return 'Este link de redefinição expirou ou já foi usado. Solicite um novo link em "Esqueci minha senha".';
    }
    return 'Não foi possível atualizar a senha agora. Solicite um novo link de recuperação e tente novamente.';
  }
  return 'Não foi possível iniciar o acesso com o Google agora. Tente novamente em instantes.';
}

export type DepsSaidaGlobal = {
  uid: string | null;
  signOutGlobal: () => Promise<{ error: unknown | null }>;
  marcarGeracaoSessao: (uid: string | null) => void;
  limparSessaoNativa: () => Promise<unknown>;
  limparSessaoOffline: () => void;
  limparGrantOffline: (uid: string | null) => void;
  isolarContaLocal: (uid: string | null) => boolean;
};

/**
 * Encerra a sessão em TODOS os dispositivos (escopo global do Supabase) e limpa credenciais locais/nativas,
 * preservando integralmente o cache isolado por conta e as alterações pendentes no IndexedDB.
 */
export async function sairDeTodosOsDispositivos(deps: DepsSaidaGlobal): Promise<{ ok: boolean; aviso?: string }> {
  let erroRemoto: unknown = null;
  try {
    const r = await deps.signOutGlobal();
    if (r?.error) erroRemoto = r.error;
  } catch (e) {
    erroRemoto = e;
  }

  // Mesmo se o servidor não responder por queda de rede, garante desconexão segura neste aparelho
  // sem tocar na fila de pendências nem nos dados isolados da conta no IndexedDB.
  deps.marcarGeracaoSessao(null);
  deps.limparSessaoOffline();
  deps.limparGrantOffline(deps.uid);
  deps.isolarContaLocal(null);
  await deps.limparSessaoNativa().catch(() => {});

  if (erroRemoto) {
    return {
      ok: false,
      aviso: 'Este aparelho foi desconectado, mas não conseguimos confirmar a revogação nos demais dispositivos. Tente novamente quando estiver online.',
    };
  }
  return { ok: true };
}
