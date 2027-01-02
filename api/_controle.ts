// Controle de limites diários de IA/voz e pausa de emergência pelo painel /admin.
import { createHash } from 'node:crypto';
import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js';
import { avaliarConformidadePrivacidade, chaveGeminiUnica, registrarMetricaIA } from './_provedor_ia.js';
import { consumirRecursoSeguro, resolverPlanoEfetivoConta } from './_planos.js';

export const DONO_EMAIL = 'agenciacanal7@gmail.com';
export const DONO_ID = '3bbf9411-45dc-47b2-af2a-185206033a52';

const ADMIN_MFA_MAX_AGE_DEFAULT = 43200; // 12 horas
const ADMIN_IDLE_TIMEOUT_DEFAULT = 14400; // 4 horas
const MFA_AMR_METHODS = new Set(['totp', 'mfa/totp', 'webauthn', 'mfa/webauthn', 'phone', 'mfa/phone']);

function contaExcluida(user: { deleted_at?: string | null } | null | undefined): boolean {
  return Boolean(user && user.deleted_at != null && String(user.deleted_at).trim() !== '');
}

function contaBanidaOuInvalida(
  user: { banned_until?: string | null } | null | undefined,
  agoraMs: number,
): boolean {
  const bannedUntil = user?.banned_until;
  if (bannedUntil == null || String(bannedUntil).trim() === '') return false;
  const ate = Date.parse(String(bannedUntil));
  return !Number.isFinite(ate) || ate > agoraMs;
}

function emailConfirmadoValido(user: { email_confirmed_at?: string | null } | null | undefined): boolean {
  return typeof user?.email_confirmed_at === 'string' && Number.isFinite(Date.parse(user.email_confirmed_at));
}

function lerSegundosConfig(envValue: string | undefined, padrao: number, min: number, max: number): number {
  if (!envValue || !/^\d+$/.test(envValue.trim())) return padrao;
  const n = Number(envValue.trim());
  if (!Number.isSafeInteger(n)) return padrao;
  return Math.max(min, Math.min(max, n));
}

export function obterPoliticaSessaoAdmin(): { mfaMaxAgeSeconds: number; idleTimeoutSeconds: number } {
  return {
    mfaMaxAgeSeconds: lerSegundosConfig(process.env.ADMIN_MFA_MAX_AGE_SECONDS, ADMIN_MFA_MAX_AGE_DEFAULT, 300, 43200),
    idleTimeoutSeconds: lerSegundosConfig(process.env.ADMIN_IDLE_TIMEOUT_SECONDS, ADMIN_IDLE_TIMEOUT_DEFAULT, 300, 14400),
  };
}

/**
 * Cria cliente Supabase vinculado ao JWT do usuário autenticado (chave anon + RLS ativo).
 * NUNCA faz fallback para service_role em caso de ausência de chave ou token.
 */
export function criarClienteUsuarioJWT(authHeaderOrJwt: string | string[] | undefined): SupabaseClient | null {
  const url = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim();
  const anonKey = (process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || '').trim();
  const raw = Array.isArray(authHeaderOrJwt) ? authHeaderOrJwt[0] : authHeaderOrJwt;
  const trimmed = String(raw || '').trim();
  const jwt = /^Bearer(?:\s+|$)/i.test(trimmed) ? trimmed.replace(/^Bearer\s*/i, '').trim() : trimmed;
  if (!url || !anonKey || !jwt || /\s/.test(jwt)) return null;
  return createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${jwt}` } },
  });
}

/**
 * Cria cliente privilegiado (service_role) somente para rotinas que justificam elevação
 * (validação centralizada de convites/admin_config, cron, admin AAL2, Siri/MCP e google_tokens).
 */
export function criarClienteServico(): SupabaseClient | null {
  const url = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim();
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!url || !serviceKey) return null;
  return createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
}

const TZ = 'America/Sao_Paulo';
export const diaHoje = () => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

export function ehDono(u: User) {
  return u.id === DONO_ID || (u.email || '').toLowerCase() === DONO_EMAIL;
}

// Política de chave única: elimina rodízio entre múltiplas chaves para respeitar limites por projeto.
export function chavesGemini(): string[] {
  const unica = chaveGeminiUnica();
  return unica ? [unica] : [];
}

export function planoIAPrivadoVerificado(): boolean {
  return avaliarConformidadePrivacidade().autorizado;
}

export async function verificarEstadoIAPausada(
  db: SupabaseClient
): Promise<{ pausada: boolean; confirmada: boolean; erro?: string }> {
  try {
    const { data, error } = await db
      .from('admin_config')
      .select('ia_pausada')
      .eq('id', 1)
      .maybeSingle();
    if (error || !data || typeof data.ia_pausada !== 'boolean') {
      return {
        pausada: true,
        confirmada: false,
        erro: 'Não foi possível confirmar o estado da IA agora. Chamadas externas foram bloqueadas por segurança.',
      };
    }
    if (data.ia_pausada) {
      return {
        pausada: true,
        confirmada: true,
        erro: 'A IA está pausada temporariamente pelo administrador.',
      };
    }
    return { pausada: false, confirmada: true };
  } catch {
    return {
      pausada: true,
      confirmada: false,
      erro: 'Não foi possível confirmar o estado da IA agora. Chamadas externas foram bloqueadas por segurança.',
    };
  }
}

export function sanitizarDiagnosticoErro(raw: {
  codigo?: unknown;
  plataforma?: unknown;
  versao?: unknown;
  tela?: unknown;
  mensagem?: unknown;
}) {
  const plataforma = ['Mac · App', 'iPhone · App', 'Android', 'Navegador'].includes(String(raw.plataforma || '').trim())
    ? String(raw.plataforma).trim()
    : 'Desconhecida';
  const versao = String(raw.versao || 'web').replace(/[^a-zA-Z0-9._-]/g, '').slice(0, 24) || 'web';
  const tela = String(raw.tela || 'desconhecida').split(/[/?#]/)[0].replace(/[^a-zA-Z0-9_:-]/g, '').slice(0, 40) || 'desconhecida';
  const codigo = String(raw.codigo || 'ERR_APP').toUpperCase().replace(/[^A-Z0-9_]/g, '').slice(0, 32) || 'ERR_APP';

  // Remove e-mails, URLs, tokens, UUIDs, trechos entre aspas e sequências numéricas longas.
  const limpa = String(raw.mensagem || '')
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[redacted]')
    .replace(/https?:\/\/\S+/gi, '[url]')
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, '[token]')
    .replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g, '[jwt]')
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, '[uuid]')
    .replace(/["'“”][^"'“”]{2,120}["'“”]/g, '[texto]')
    .replace(/\b\d{6,}\b/g, '[num]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);

  const resumo = `[${codigo}] v=${versao}${limpa ? ` | ${limpa}` : ''}`.slice(0, 180);
  return { plataforma, versao, tela, codigo, resumo };
}

const FEEDBACK_TIPOS = new Set(['ideia', 'melhoria', 'falha']);

/**
 * M2: Valida e sanitiza feedback voluntário antes da persistência.
 * Remove credenciais, tokens, chaves, e-mails, senhas explícitas e sequências numéricas longas,
 * preservando o conteúdo legítimo do relato.
 */
export function sanitizarFeedback(raw: {
  tipo?: unknown;
  nota?: unknown;
  mensagem?: unknown;
}): { ok: true; tipo: 'ideia' | 'melhoria' | 'falha'; nota: number | null; mensagem: string } | { ok: false; erro: string } {
  let tipo: 'ideia' | 'melhoria' | 'falha' = 'melhoria';
  if (raw.tipo !== undefined && raw.tipo !== null && raw.tipo !== '') {
    if (typeof raw.tipo !== 'string' || !FEEDBACK_TIPOS.has(raw.tipo.trim().toLowerCase())) {
      return { ok: false, erro: 'Tipo de feedback inválido.' };
    }
    tipo = raw.tipo.trim().toLowerCase() as 'ideia' | 'melhoria' | 'falha';
  }

  let nota: number | null = null;
  if (raw.nota !== undefined && raw.nota !== null && raw.nota !== '') {
    if (typeof raw.nota === 'boolean' || typeof raw.nota === 'object') {
      return { ok: false, erro: 'Nota de feedback inválida.' };
    }
    const n = typeof raw.nota === 'number' ? raw.nota : (/^\d+$/.test(String(raw.nota).trim()) ? Number(String(raw.nota).trim()) : Number.NaN);
    if (!Number.isInteger(n) || n < 1 || n > 5) {
      return { ok: false, erro: 'Nota deve ser um número inteiro de 1 a 5.' };
    }
    nota = n;
  }

  if (typeof raw.mensagem !== 'string') {
    return { ok: false, erro: 'Escreva sua mensagem antes de enviar.' };
  }
  const bruta = raw.mensagem.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '').trim();
  if (!bruta || bruta.length > 800) {
    return { ok: false, erro: bruta ? 'A mensagem deve ter no máximo 800 caracteres.' : 'Escreva sua mensagem antes de enviar.' };
  }

  const sanitizada = bruta
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, '[token]')
    .replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g, '[jwt]')
    .replace(/\b(?:AIza[0-9A-Za-z_-]{20,}|sk-[0-9A-Za-z_-]{16,}|sb_secret_[0-9A-Za-z_-]{12,}|ghp_[0-9A-Za-z]{20,})\b/g, '[chave]')
    .replace(/(?:senha|password|passwd|secret|token|apikey|api_key)\s*[:=]\s*\S+/gi, '[credencial]')
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[email]')
    .replace(/\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g, '[doc]')
    .replace(/\b(?:\+?55\s?)?(?:\(?\d{2}\)?\s?)?(?:9?\d{4}[-\s]?\d{4})\b/g, '[telefone]')
    .replace(/\b\d{9,}\b/g, '[num]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 800);

  if (!sanitizada) {
    return { ok: false, erro: 'Escreva sua mensagem antes de enviar.' };
  }

  return { ok: true, tipo, nota, mensagem: sanitizada };
}

// Estrutura central preparada para os futuros planos (sem cobranças, preços ou travas comerciais ativas agora).
export type PlanoDito = 'teste_14_dias' | 'dito_basic' | 'dito_complete';
export type CicloPlano = 'trial' | 'mensal' | 'anual';
export type RecursoDito = 'ia' | 'voz' | 'ditado' | 'sonhos' | 'cuidados' | 'foco' | 'arcade' | 'integracoes';

export type PlanoNormalizado = {
  codigo: PlanoDito;
  ciclo: CicloPlano;
  nome: string;
  duracaoTrialDias: number | null;
  cobrancaAtiva: false;
};

export const CATALOGO_PLANOS: Record<PlanoDito, {
  nome: string;
  ciclosSuportados: CicloPlano[];
  duracaoTrialDias: number | null;
  recursosBase: RecursoDito[];
}> = {
  teste_14_dias: {
    nome: 'Teste gratuito (14 dias)',
    ciclosSuportados: ['trial'],
    duracaoTrialDias: 14,
    recursosBase: ['ia', 'voz', 'ditado', 'sonhos', 'cuidados', 'foco', 'arcade', 'integracoes'],
  },
  dito_basic: {
    nome: 'Dito Basic',
    ciclosSuportados: ['mensal', 'anual'],
    duracaoTrialDias: null,
    recursosBase: ['sonhos', 'cuidados', 'foco', 'arcade', 'integracoes'],
  },
  dito_complete: {
    nome: 'Dito Complete',
    ciclosSuportados: ['mensal', 'anual'],
    duracaoTrialDias: null,
    recursosBase: ['ia', 'voz', 'ditado', 'sonhos', 'cuidados', 'foco', 'arcade', 'integracoes'],
  },
};

export function normalizarPlano(planoBruto?: string | null, cicloBruto?: string | null): PlanoNormalizado {
  const p = String(planoBruto || 'teste').trim().toLowerCase();
  const c = String(cicloBruto || '').trim().toLowerCase();
  if (p === 'basico' || p === 'dito_basic' || p === 'basic' || p === 'dito_basic_mensal' || p === 'dito_basic_anual') {
    const ciclo: CicloPlano = p.endsWith('_anual') || c === 'anual' ? 'anual' : 'mensal';
    return { codigo: 'dito_basic', ciclo, nome: CATALOGO_PLANOS.dito_basic.nome, duracaoTrialDias: null, cobrancaAtiva: false };
  }
  if (p === 'completo' || p === 'dito_complete' || p === 'complete' || p === 'dito_complete_mensal' || p === 'dito_complete_anual') {
    const ciclo: CicloPlano = p.endsWith('_anual') || c === 'anual' ? 'anual' : 'mensal';
    return { codigo: 'dito_complete', ciclo, nome: CATALOGO_PLANOS.dito_complete.nome, duracaoTrialDias: null, cobrancaAtiva: false };
  }
  return { codigo: 'teste_14_dias', ciclo: 'trial', nome: CATALOGO_PLANOS.teste_14_dias.nome, duracaoTrialDias: 14, cobrancaAtiva: false };
}

export function extrairBearerJwt(authHeader: string | string[] | undefined): string {
  const raw = Array.isArray(authHeader) ? authHeader[0] : authHeader;
  if (!raw) return '';
  const m = raw.trim().match(/^Bearer\s+(\S+)$/i);
  return m ? m[1].trim() : '';
}

export type ResultadoAcessoConta =
  | {
    ok: true;
    user: User;
    email: string;
    dono: boolean;
    status: 'aprovado';
    plano: PlanoNormalizado;
    planoRaw: string;
    flags: Record<string, boolean>;
    conviteId: string;
    limiteVozDia: number | null;
    limiteIaDia: number | null;
  }
  | {
    ok: false;
    httpStatus: 401 | 403 | 503;
    status: 'nao_autenticado' | 'sessao_invalida' | 'pendente' | 'bloqueado' | 'sem_convite' | 'recurso_bloqueado' | 'erro_verificacao';
    erro: string;
  };

function erroTabelaInexistente(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { code?: string; message?: string };
  const code = String(e.code || '');
  const msg = String(e.message || '').toLowerCase();
  return code === '42P01' || code === 'PGRST205' || msg.includes('does not exist') || msg.includes('could not find the table');
}

function erroColunaInexistente(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { code?: string; message?: string };
  const code = String(e.code || '');
  const msg = String(e.message || '').toLowerCase();
  return code === '42703' || code === 'PGRST204' || (msg.includes('column') && msg.includes('does not exist'));
}

export type ResultadoVigenciaAssinatura =
  | { ok: true; assinatura: Record<string, unknown> | null }
  | {
    ok: false;
    httpStatus: 403 | 503;
    motivo: 'assinatura_inativa' | 'vigencia_expirada' | 'erro_verificacao';
    erro: string;
  };

/**
 * Critério central único de assinatura e vigência (compartilhado entre verificarAcessoConta,
 * verificarContaElegivelPorUserId e verificarUsoIA).
 * - Sempre bloqueia suspensa/cancelada (sem bypass para o dono).
 * - Respeita restricoes_comerciais_ativas === false e contas legadas aprovadas quando restrições globais não estão ativas.
 * - Quando exigirAssinaturaAtiva (ou DITO_EXIGIR_ASSINATURA_ATIVA=true) está ativo, ausência de tabela/linha bloqueia.
 * - Em qualquer erro real/indeterminado de banco, falha fechado (503).
 */
export async function validarAssinaturaVigenciaConta(
  db: SupabaseClient,
  userId: string,
  opts?: { agoraMs?: number; exigirAssinaturaAtiva?: boolean }
): Promise<ResultadoVigenciaAssinatura> {
  const agoraMs = typeof opts?.agoraMs === 'number' ? opts.agoraMs : Date.now();
  const exigirObrigatoria = opts?.exigirAssinaturaAtiva === true || process.env.DITO_EXIGIR_ASSINATURA_ATIVA === 'true';

  try {
    const { data: ass, error: assErr } = await db
      .from('assinaturas_conta')
      .select('status, cortesia, cortesia_permanente, vigencia_inicio, vigencia_fim, restricoes_comerciais_ativas')
      .eq('user_id', userId)
      .maybeSingle();

    if (assErr) {
      if (erroTabelaInexistente(assErr)) {
        if (exigirObrigatoria) {
          return {
            ok: false,
            httpStatus: 503,
            motivo: 'erro_verificacao',
            erro: 'Não foi possível confirmar a assinatura da conta. Acesso bloqueado por segurança.',
          };
        }
        return { ok: true, assinatura: null };
      }
      return {
        ok: false,
        httpStatus: 503,
        motivo: 'erro_verificacao',
        erro: 'Não foi possível confirmar as permissões da conta. Acesso bloqueado por segurança.',
      };
    }

    if (!ass) {
      if (exigirObrigatoria) {
        return {
          ok: false,
          httpStatus: 403,
          motivo: 'assinatura_inativa',
          erro: 'Assinatura ativa necessária para usar este recurso.',
        };
      }
      return { ok: true, assinatura: null };
    }

    if (ass.status === 'suspensa' || ass.status === 'cancelada') {
      return {
        ok: false,
        httpStatus: 403,
        motivo: 'assinatura_inativa',
        erro: 'Conta com acesso suspenso ou cancelado.',
      };
    }

    const restricoesAtivas = ass.restricoes_comerciais_ativas !== false;
    if (restricoesAtivas) {
      if (ass.status !== 'ativa') {
        return {
          ok: false,
          httpStatus: 403,
          motivo: ass.status === 'expirada' ? 'vigencia_expirada' : 'assinatura_inativa',
          erro: ass.status === 'expirada' ? 'Vigência do acesso expirada.' : 'Acesso da conta inativo.',
        };
      }
      if (!ass.cortesia_permanente && ass.vigencia_fim) {
        const fimMs = Date.parse(String(ass.vigencia_fim));
        if (!Number.isFinite(fimMs) || fimMs <= agoraMs) {
          return {
            ok: false,
            httpStatus: 403,
            motivo: 'vigencia_expirada',
            erro: 'Vigência do acesso expirada.',
          };
        }
      }
      if (ass.vigencia_inicio) {
        const iniMs = Date.parse(String(ass.vigencia_inicio));
        if (Number.isFinite(iniMs) && iniMs > agoraMs + 5 * 60000) {
          return {
            ok: false,
            httpStatus: 403,
            motivo: 'assinatura_inativa',
            erro: 'Vigência do acesso ainda não iniciada.',
          };
        }
      }
    }

    return { ok: true, assinatura: ass as Record<string, unknown> };
  } catch {
    return {
      ok: false,
      httpStatus: 503,
      motivo: 'erro_verificacao',
      erro: 'Falha ao confirmar vigência da conta. Acesso bloqueado por segurança.',
    };
  }
}

// Validação centralizada de identidade, status, vigência e permissões (fail-closed em qualquer erro ou ausência de aprovação).
export async function verificarAcessoConta(
  db: SupabaseClient,
  authHeaderOrJwt: string | string[] | undefined,
  opts?: { recurso?: RecursoDito; exigirEmailVerificado?: boolean; agoraMs?: number; exigirAssinaturaAtiva?: boolean }
): Promise<ResultadoAcessoConta> {
  const raw = Array.isArray(authHeaderOrJwt) ? authHeaderOrJwt[0] : authHeaderOrJwt;
  const jwt = raw && /^Bearer\s+/i.test(raw.trim()) ? extrairBearerJwt(raw) : String(raw || '').trim();
  if (!jwt) {
    return { ok: false, httpStatus: 401, status: 'nao_autenticado', erro: 'Entre de novo no Dito.' };
  }
  const agoraMs = typeof opts?.agoraMs === 'number' ? opts.agoraMs : Date.now();

  try {
    const { data: u, error: uErr } = await db.auth.getUser(jwt);
    if (uErr) {
      const msg = String(uErr.message || '').toLowerCase();
      const ehRede = msg.includes('fetch') || msg.includes('network') || msg.includes('timeout') || msg.includes('503');
      if (ehRede) {
        return { ok: false, httpStatus: 503, status: 'erro_verificacao', erro: 'Não foi possível validar sua sessão agora. Acesso bloqueado por segurança.' };
      }
      return { ok: false, httpStatus: 401, status: 'sessao_invalida', erro: 'Sessão inválida ou expirada. Entre de novo no Dito.' };
    }
    const user = u?.user as (User & { banned_until?: string | null; deleted_at?: string | null }) | undefined;
    if (!user || contaExcluida(user)) {
      return { ok: false, httpStatus: 401, status: 'sessao_invalida', erro: 'Sessão inválida ou expirada. Entre de novo no Dito.' };
    }

    if (contaBanidaOuInvalida(user, agoraMs)) {
      return { ok: false, httpStatus: 403, status: 'bloqueado', erro: 'Conta suspensa.' };
    }

    const email = (user.email || '').trim().toLowerCase();
    if (!email) {
      return { ok: false, httpStatus: 403, status: 'sem_convite', erro: 'Conta sem e-mail identificado.' };
    }
    if (opts?.exigirEmailVerificado && !emailConfirmadoValido(user)) {
      return { ok: false, httpStatus: 403, status: 'sem_convite', erro: 'E-mail da conta ainda não verificado.' };
    }

    const { data: conv, error: convErr } = await db
      .from('convites')
      .select('id, status, flags, plano, limite_voz_dia, limite_ia_dia')
      .eq('email', email)
      .maybeSingle();

    if (convErr) {
      return { ok: false, httpStatus: 503, status: 'erro_verificacao', erro: 'Não foi possível confirmar as permissões da conta. Acesso negado por segurança.' };
    }

    if (!conv) {
      return { ok: false, httpStatus: 403, status: 'sem_convite', erro: 'Conta ainda não autorizada.' };
    }
    if (conv.status === 'pendente') {
      return { ok: false, httpStatus: 403, status: 'pendente', erro: 'Conta pendente de aprovação.' };
    }
    if (conv.status === 'bloqueado' || conv.status !== 'aprovado') {
      return { ok: false, httpStatus: 403, status: 'bloqueado', erro: 'Conta bloqueada ou sem permissão.' };
    }

    const vig = await validarAssinaturaVigenciaConta(db, user.id, {
      agoraMs,
      exigirAssinaturaAtiva: opts?.exigirAssinaturaAtiva,
    });
    if (!vig.ok) {
      return {
        ok: false,
        httpStatus: vig.httpStatus,
        status: vig.motivo === 'erro_verificacao' ? 'erro_verificacao' : 'bloqueado',
        erro: vig.erro,
      };
    }

    const flagsBrutas = (conv.flags && typeof conv.flags === 'object' ? conv.flags : {}) as Record<string, unknown>;
    const flags: Record<string, boolean> = {};
    for (const [k, v] of Object.entries(flagsBrutas)) {
      if (typeof v === 'boolean') flags[k] = v;
    }

    if (opts?.recurso) {
      const ehIA = opts.recurso === 'ia' || opts.recurso === 'voz' || opts.recurso === 'ditado';
      if (flags[opts.recurso] === false || (ehIA && (flags.sem_ia === true || flags.ia === false))) {
        return { ok: false, httpStatus: 403, status: 'recurso_bloqueado', erro: 'Este recurso está desativado para a sua conta.' };
      }
    }

    const planoRaw = String(conv.plano || 'teste');
    return {
      ok: true,
      user,
      email,
      dono: ehDono(user),
      status: 'aprovado',
      plano: normalizarPlano(planoRaw),
      planoRaw,
      flags,
      conviteId: String(conv.id || ''),
      limiteVozDia: typeof conv.limite_voz_dia === 'number' ? conv.limite_voz_dia : null,
      limiteIaDia: typeof conv.limite_ia_dia === 'number' ? conv.limite_ia_dia : null,
    };
  } catch {
    return { ok: false, httpStatus: 503, status: 'erro_verificacao', erro: 'Falha de conexão ao verificar permissões. Acesso negado por segurança.' };
  }
}

export type EvidenciaMfaJwt = {
  aal: 'aal1' | 'aal2' | null;
  sub: string | null;
  sessionId: string | null;
  mfaMethod: string | null;
  mfaVerifiedAtSec: number | null;
};

/**
 * Decodifica claims de AAL, sessão e prova de MFA (`amr`) de um JWT JÁ VERIFICADO
 * pelo servidor Supabase Auth (`db.auth.getUser(jwt)`).
 * NUNCA usa `iat` ou `exp` do JWT como prova de verificação MFA.
 */
export function extrairEvidenciaMfaJwtVerificado(jwtVerificado: string): EvidenciaMfaJwt | null {
  try {
    const partes = jwtVerificado.split('.');
    if (partes.length !== 3) return null;
    const base64 = partes[1].replace(/-/g, '+').replace(/_/g, '/');
    const pad = base64.length % 4 === 0 ? '' : '='.repeat(4 - (base64.length % 4));
    const json = Buffer.from(base64 + pad, 'base64').toString('utf8');
    const payload = JSON.parse(json) as {
      aal?: unknown;
      sub?: unknown;
      session_id?: unknown;
      sid?: unknown;
      amr?: unknown;
    };

    const aal: 'aal1' | 'aal2' | null =
      payload.aal === 'aal2' ? 'aal2' : payload.aal === 'aal1' ? 'aal1' : null;
    const sub = typeof payload.sub === 'string' && payload.sub.trim() ? payload.sub.trim() : null;
    const rawSid = typeof payload.session_id === 'string' ? payload.session_id : typeof payload.sid === 'string' ? payload.sid : '';
    const sessionId = rawSid.trim() || null;

    let mfaMethod: string | null = null;
    let mfaVerifiedAtSec: number | null = null;

    if (Array.isArray(payload.amr)) {
      for (const item of payload.amr) {
        if (!item || typeof item !== 'object') continue;
        const rec = item as { method?: unknown; timestamp?: unknown };
        const method = typeof rec.method === 'string' ? rec.method.trim().toLowerCase() : '';
        if (!MFA_AMR_METHODS.has(method)) continue;
        const ts = typeof rec.timestamp === 'number' ? rec.timestamp : Number.NaN;
        // Aceita apenas Unix epoch em segundos em faixa plausível (2020-01-01 a 2100-01-01)
        if (!Number.isFinite(ts) || !Number.isInteger(ts) || ts < 1577836800 || ts > 4102444800) continue;
        if (mfaVerifiedAtSec === null || ts > mfaVerifiedAtSec) {
          mfaVerifiedAtSec = ts;
          mfaMethod = method;
        }
      }
    }

    return { aal, sub, sessionId, mfaMethod, mfaVerifiedAtSec };
  } catch {
    return null;
  }
}

/**
 * Decodifica o nível AAL ('aal1' | 'aal2') de um JWT JÁ VERIFICADO pelo servidor Supabase Auth.
 * Nunca confiar neste payload antes de `db.auth.getUser(jwt)` confirmar assinatura e validade.
 */
export function extrairNivelAALJwtVerificado(jwtVerificado: string): 'aal1' | 'aal2' | null {
  return extrairEvidenciaMfaJwtVerificado(jwtVerificado)?.aal ?? null;
}

export type ResultadoAcessoAdmin =
  | {
    ok: true;
    user: User;
    email: string;
    aal: 'aal2';
    mfaVerifiedAt: string;
    mfaMaxAgeSeconds: number;
    idleTimeoutSeconds: number;
    sessaoChave: string;
    ehDono: boolean;
  }
  | {
    ok: false;
    httpStatus: 401 | 403 | 503;
    code:
      | 'AUTH_REQUIRED'
      | 'SESSION_INVALID'
      | 'AUTH_UNAVAILABLE'
      | 'ADMIN_FORBIDDEN'
      | 'ADMIN_ACCOUNT_NOT_APPROVED'
      | 'ADMIN_ACCOUNT_CHECK_UNAVAILABLE'
      | 'MFA_REQUIRED'
      | 'MFA_REAUTH_REQUIRED'
      | 'MFA_EXPIRED'
      | 'ADMIN_IDLE_TIMEOUT'
      | 'ADMIN_SESSION_CHECK_UNAVAILABLE';
    erro: string;
    userId?: string;
    aalAtual?: 'aal1' | 'aal2' | null;
  };

/**
 * M1 + B3: Autorização administrativa unificada com os critérios de identidade/conta de `_controle.ts`.
 * - Exige JWT verificado no servidor, DONO_ID + DONO_EMAIL confirmado, conta não banida,
 *   convite ativo/aprovado (fail-closed em erro de Auth/banco), AAL2 (2FA),
 *   frescor de verificação MFA via claim autenticada `amr` (nunca `iat`/`exp`)
 *   e controle servidor de inatividade via RPC `admin_validar_sessao_inatividade`.
 * - Separada de assinatura comercial: falta de plano pago não impede administração legítima,
 *   e cortesia/plano/acesso comum nunca concedem acesso administrativo.
 */
export async function verificarAcessoAdmin(
  db: SupabaseClient,
  authHeaderOrJwt: string | string[] | undefined,
  opts?: { agoraMs?: number; renovarAtividade?: boolean }
): Promise<ResultadoAcessoAdmin> {
  const raw = Array.isArray(authHeaderOrJwt) ? authHeaderOrJwt[0] : authHeaderOrJwt;
  const trimmed = String(raw || '').trim();
  if (!trimmed || !/^Bearer\s+/i.test(trimmed)) {
    return { ok: false, httpStatus: 401, code: 'AUTH_REQUIRED', erro: 'Entre com sua conta Google.' };
  }
  const jwt = extrairBearerJwt(trimmed);
  if (!jwt) {
    return { ok: false, httpStatus: 401, code: 'AUTH_REQUIRED', erro: 'Entre com sua conta Google.' };
  }

  const agoraMs = typeof opts?.agoraMs === 'number' ? opts.agoraMs : Date.now();
  const agoraSec = Math.floor(agoraMs / 1000);
  let user: (User & { banned_until?: string | null }) | null = null;

  try {
    const { data: u, error: authErr } = await db.auth.getUser(jwt);
    if (authErr) {
      const msg = String(authErr.message || '').toLowerCase();
      const status = Number((authErr as { status?: number }).status || 0);
      if (status >= 500 || msg.includes('network') || msg.includes('timeout') || msg.includes('fetch') || msg.includes('unavailable')) {
        return { ok: false, httpStatus: 503, code: 'AUTH_UNAVAILABLE', erro: 'Serviço de autenticação indisponível. Tente novamente.' };
      }
      return { ok: false, httpStatus: 401, code: 'SESSION_INVALID', erro: 'Sessão expirada ou inválida. Entre novamente.' };
    }
    user = (u?.user as (User & { banned_until?: string | null })) || null;
  } catch {
    return { ok: false, httpStatus: 503, code: 'AUTH_UNAVAILABLE', erro: 'Serviço de autenticação indisponível. Tente novamente.' };
  }

  if (!user || contaExcluida(user as User & { deleted_at?: string | null })) {
    return { ok: false, httpStatus: 401, code: 'SESSION_INVALID', erro: 'Sessão expirada. Entre novamente.' };
  }

  const estaBanida = contaBanidaOuInvalida(user, agoraMs);
  const emailVerificado = (user.email || '').trim().toLowerCase();
  const ehDonoVerificado =
    user.id === DONO_ID &&
    emailVerificado === DONO_EMAIL &&
    emailConfirmadoValido(user) &&
    !estaBanida;

  let adminConvidadoOk = false;
  if (!ehDonoVerificado && emailVerificado && emailConfirmadoValido(user) && !estaBanida) {
    try {
      const { data: membro, error: membroErr } = await db
        .from('admin_membros')
        .select('id, ativo, revogado_em')
        .eq('email', emailVerificado)
        .maybeSingle();
      if (!membroErr && membro && membro.ativo === true && !membro.revogado_em) {
        adminConvidadoOk = true;
      }
    } catch {
      adminConvidadoOk = false;
    }
  }

  if (!ehDonoVerificado && !adminConvidadoOk) {
    return {
      ok: false,
      httpStatus: 403,
      code: 'ADMIN_FORBIDDEN',
      erro: 'Acesso restrito aos administradores do Dito.',
      userId: user.id,
    };
  }

  // Unificação M1: confirma conta ativa/aprovada em convites (fail-closed, sem depender de plano pago).
  try {
    const { data: conv, error: convErr } = await db
      .from('convites')
      .select('status')
      .eq('email', emailVerificado)
      .maybeSingle();
    if (convErr) {
      return {
        ok: false,
        httpStatus: 503,
        code: 'ADMIN_ACCOUNT_CHECK_UNAVAILABLE',
        erro: 'Não foi possível confirmar o status da conta administrativa. Acesso bloqueado por segurança.',
        userId: user.id,
      };
    }
    if (!conv || conv.status !== 'aprovado') {
      return {
        ok: false,
        httpStatus: 403,
        code: 'ADMIN_ACCOUNT_NOT_APPROVED',
        erro: 'Conta administrativa não aprovada ou bloqueada. Utilize o procedimento oficial de recuperação.',
        userId: user.id,
      };
    }
  } catch {
    return {
      ok: false,
      httpStatus: 503,
      code: 'ADMIN_ACCOUNT_CHECK_UNAVAILABLE',
      erro: 'Não foi possível confirmar o status da conta administrativa. Acesso bloqueado por segurança.',
      userId: user.id,
    };
  }

  const evidencia = extrairEvidenciaMfaJwtVerificado(jwt);
  if (!evidencia || evidencia.aal !== 'aal2') {
    return {
      ok: false,
      httpStatus: 403,
      code: 'MFA_REQUIRED',
      erro: 'Verificação em duas etapas (2FA) obrigatória para acessar a Central de Controle.',
      userId: user.id,
      aalAtual: evidencia?.aal || 'aal1',
    };
  }

  if (evidencia.sub && evidencia.sub !== user.id) {
    return {
      ok: false,
      httpStatus: 403,
      code: 'MFA_REAUTH_REQUIRED',
      erro: 'Inconsistência na identidade da sessão administrativa. Faça nova verificação 2FA.',
      userId: user.id,
      aalAtual: 'aal2',
    };
  }

  if (!evidencia.mfaVerifiedAtSec) {
    return {
      ok: false,
      httpStatus: 403,
      code: 'MFA_REAUTH_REQUIRED',
      erro: 'Não foi possível confirmar a data da verificação 2FA. Confirme um novo código do autenticador.',
      userId: user.id,
      aalAtual: 'aal2',
    };
  }

  const politica = obterPoliticaSessaoAdmin();
  if (evidencia.mfaVerifiedAtSec > agoraSec + 60) {
    return {
      ok: false,
      httpStatus: 403,
      code: 'MFA_REAUTH_REQUIRED',
      erro: 'Evidência de verificação 2FA inválida. Confirme um novo código do autenticador.',
      userId: user.id,
      aalAtual: 'aal2',
    };
  }

  if (agoraSec - evidencia.mfaVerifiedAtSec > politica.mfaMaxAgeSeconds) {
    return {
      ok: false,
      httpStatus: 403,
      code: 'MFA_EXPIRED',
      erro: 'Sua verificação 2FA expirou. Informe um novo código do autenticador para continuar.',
      userId: user.id,
      aalAtual: 'aal2',
    };
  }

  const mfaVerifiedAtIso = new Date(evidencia.mfaVerifiedAtSec * 1000).toISOString();
  const baseChaveSessao = evidencia.sessionId
    ? `${user.id}|sid:${evidencia.sessionId}`
    : `${user.id}|mfa:${evidencia.mfaVerifiedAtSec}`;
  const sessaoChave = createHash('sha256').update(baseChaveSessao).digest('hex');

  if (typeof db?.rpc !== 'function') {
    return {
      ok: false,
      httpStatus: 503,
      code: 'ADMIN_SESSION_CHECK_UNAVAILABLE',
      erro: 'Controle servidor de sessão administrativa indisponível. Acesso bloqueado por segurança.',
      userId: user.id,
    };
  }

  try {
    const { data: sessData, error: sessErr } = await db.rpc('admin_validar_sessao_inatividade', {
      p_admin_user_id: user.id,
      p_sessao_chave: sessaoChave,
      p_mfa_verified_at: mfaVerifiedAtIso,
      p_idle_timeout_segundos: politica.idleTimeoutSeconds,
      p_mfa_max_age_segundos: politica.mfaMaxAgeSeconds,
      p_renovar_atividade: opts?.renovarAtividade !== false,
    });

    if (sessErr || !sessData || typeof sessData !== 'object') {
      return {
        ok: false,
        httpStatus: 503,
        code: 'ADMIN_SESSION_CHECK_UNAVAILABLE',
        erro: 'Não foi possível validar o tempo de inatividade da sessão administrativa. Acesso bloqueado por segurança.',
        userId: user.id,
      };
    }

    const resObj = sessData as { ok?: unknown; codigo?: unknown };
    if (resObj.ok !== true) {
      const codigo = String(resObj.codigo || '').toUpperCase();
      if (codigo === 'ADMIN_IDLE_TIMEOUT') {
        return {
          ok: false,
          httpStatus: 403,
          code: 'ADMIN_IDLE_TIMEOUT',
          erro: 'Sessão administrativa encerrada por inatividade. Confirme o código 2FA para continuar.',
          userId: user.id,
          aalAtual: 'aal2',
        };
      }
      if (codigo === 'MFA_EXPIRED') {
        return {
          ok: false,
          httpStatus: 403,
          code: 'MFA_EXPIRED',
          erro: 'Sua verificação 2FA expirou. Informe um novo código do autenticador para continuar.',
          userId: user.id,
          aalAtual: 'aal2',
        };
      }
      return {
        ok: false,
        httpStatus: 403,
        code: 'MFA_REAUTH_REQUIRED',
        erro: 'Revalidação 2FA obrigatória para continuar na Central de Controle.',
        userId: user.id,
        aalAtual: 'aal2',
      };
    }
  } catch {
    return {
      ok: false,
      httpStatus: 503,
      code: 'ADMIN_SESSION_CHECK_UNAVAILABLE',
      erro: 'Erro ao validar a sessão administrativa no servidor. Acesso bloqueado por segurança.',
      userId: user.id,
    };
  }

  return {
    ok: true,
    user,
    email: emailVerificado,
    aal: 'aal2',
    mfaVerifiedAt: mfaVerifiedAtIso,
    mfaMaxAgeSeconds: politica.mfaMaxAgeSeconds,
    idleTimeoutSeconds: politica.idleTimeoutSeconds,
    sessaoChave,
    ehDono: ehDonoVerificado,
  };
}

export type ResultadoElegibilidadeSistema =
  | {
    ok: true;
    userId: string;
    email: string;
    flags: Record<string, boolean>;
    permitirIA: boolean;
    permitirCuidados: boolean;
    permitirIntegracoes: boolean;
  }
  | {
    ok: false;
    motivo:
      | 'user_id_invalido'
      | 'conta_inexistente'
      | 'conta_banida'
      | 'sem_email'
      | 'email_nao_verificado'
      | 'convite_nao_aprovado'
      | 'assinatura_inativa'
      | 'vigencia_expirada'
      | 'erro_verificacao';
  };

/**
 * Validação centralizada server-side para rotinas de sistema (cron de notificações, Siri/MCP e admin).
 * - Prioriza vínculo por user_id em convites; fallback legado por e-mail exige email_confirmed_at em auth.users.
 * - Exige conta existente, não banida, convite com status === 'aprovado' e vigência/assinatura válida.
 * - Sem bypass para o proprietário e estritamente fail-closed em qualquer falha real de Auth ou banco.
 */
export async function verificarContaElegivelPorUserId(
  db: SupabaseClient,
  userId: string,
  opts?: { agoraMs?: number; exigirAssinaturaAtiva?: boolean }
): Promise<ResultadoElegibilidadeSistema> {
  const uid = String(userId || '').trim();
  if (!uid) return { ok: false, motivo: 'user_id_invalido' };
  const agoraMs = typeof opts?.agoraMs === 'number' ? opts.agoraMs : Date.now();

  try {
    const { data: userRes, error: userErr } = await db.auth.admin.getUserById(uid);
    if (userErr) return { ok: false, motivo: 'erro_verificacao' };
    const user = userRes?.user as (User & { banned_until?: string | null; deleted_at?: string | null }) | undefined;
    if (!user || !user.id || user.id !== uid || contaExcluida(user)) {
      return { ok: false, motivo: 'conta_inexistente' };
    }

    if (contaBanidaOuInvalida(user, agoraMs)) {
      return { ok: false, motivo: 'conta_banida' };
    }

    const email = (user.email || '').trim().toLowerCase();
    if (!email) return { ok: false, motivo: 'sem_email' };
    if (!emailConfirmadoValido(user)) {
      return { ok: false, motivo: 'email_nao_verificado' };
    }

    let conv: { status?: string; flags?: unknown; user_id?: string | null } | null = null;
    const convByUid = await db
      .from('convites')
      .select('status, flags, user_id')
      .eq('user_id', uid)
      .maybeSingle();

    if (convByUid.error && !erroColunaInexistente(convByUid.error)) {
      return { ok: false, motivo: 'erro_verificacao' };
    }

    if (!convByUid.error && convByUid.data) {
      conv = convByUid.data;
    } else {
      const { data: convByEmail, error: convErr } = await db
        .from('convites')
        .select('status, flags')
        .eq('email', email)
        .maybeSingle();

      if (convErr) return { ok: false, motivo: 'erro_verificacao' };
      conv = convByEmail;
    }

    if (!conv || conv.status !== 'aprovado') {
      return { ok: false, motivo: 'convite_nao_aprovado' };
    }

    const vig = await validarAssinaturaVigenciaConta(db, uid, {
      agoraMs,
      exigirAssinaturaAtiva: opts?.exigirAssinaturaAtiva,
    });
    if (!vig.ok) {
      return { ok: false, motivo: vig.motivo };
    }

    const flagsBrutas = (conv.flags && typeof conv.flags === 'object' ? conv.flags : {}) as Record<string, unknown>;
    const flags: Record<string, boolean> = {};
    for (const [k, v] of Object.entries(flagsBrutas)) {
      if (typeof v === 'boolean') flags[k] = v;
    }

    return {
      ok: true,
      userId: uid,
      email,
      flags,
      permitirIA: !flags.sem_ia && flags.ia !== false,
      permitirCuidados: flags.cuidados !== false,
      permitirIntegracoes: flags.integracoes !== false,
    };
  } catch {
    return { ok: false, motivo: 'erro_verificacao' };
  }
}

export async function verificarUsoIA(
  db: SupabaseClient,
  user: User,
  tipo: 'voz' | 'ia' | 'ditado',
  opts?: {
    contemDadosPessoais?: boolean;
    requestId?: string | null;
    plataforma?: string | null;
    agora?: Date;
    tetoTecnicoOverride?: number;
    exigirAssinaturaAtiva?: boolean;
  }
): Promise<{
  permitido: boolean;
  status?: number;
  erro?: string;
  consumoAtual?: number;
  saldoDisponivel?: number | null;
  duplicado?: boolean;
}> {
  const modalidade = tipo === 'voz' ? 'voz' : tipo === 'ditado' ? 'audio' : 'texto';
  // 1. Trava global centralizada: vale para TODOS (inclusive o proprietário) e falha fechada se o estado não puder ser confirmado.
  const estadoPausa = await verificarEstadoIAPausada(db);
  if (estadoPausa.pausada) {
    registrarMetricaIA({ modalidade, bloqueioPausa: true });
    return { permitido: false, status: 503, erro: estadoPausa.erro };
  }

  // 2. Bloqueia envio de dados pessoais/confidenciais/sensíveis enquanto contrato, retenção e não treinamento não estiverem verificados.
  if (opts?.contemDadosPessoais !== false) {
    const conf = avaliarConformidadePrivacidade();
    if (!conf.autorizado) {
      registrarMetricaIA({ modalidade, bloqueioPrivacidade: true });
      return { permitido: false, status: 403, erro: conf.motivo };
    }
  }

  const agoraMs = opts?.agora ? opts.agora.getTime() : Date.now();
  if (contaExcluida(user as User & { deleted_at?: string | null })) {
    return { permitido: false, status: 403, erro: 'Conta encerrada.' };
  }
  if (contaBanidaOuInvalida(user as User & { banned_until?: string | null }, agoraMs)) {
    return { permitido: false, status: 403, erro: 'Conta suspensa.' };
  }
  if (!emailConfirmadoValido(user)) {
    return { permitido: false, status: 403, erro: 'E-mail da conta ainda não verificado.' };
  }

  const dono = ehDono(user);

  const [cfgRes, convRes] = await Promise.all([
    db.from('admin_config').select('*').eq('id', 1).maybeSingle(),
    db.from('convites').select('status, flags, plano, limite_voz_dia, limite_ia_dia').eq('email', (user.email || '').toLowerCase()).maybeSingle(),
  ]);

  if (convRes.error) {
    return { permitido: false, status: 503, erro: 'Não foi possível verificar as permissões da conta. Chamada bloqueada por segurança.' };
  }
  const conv = convRes.data;
  if (!conv || conv.status !== 'aprovado') {
    return { permitido: false, status: 403, erro: 'Conta sem permissão ativa para usar a IA.' };
  }
  if (conv.flags?.sem_ia || conv.flags?.ia === false || conv.flags?.[tipo] === false) {
    return { permitido: false, status: 403, erro: 'O uso da IA está desativado para a sua conta no momento.' };
  }

  const vig = await validarAssinaturaVigenciaConta(db, user.id, {
    agoraMs,
    exigirAssinaturaAtiva: opts?.exigirAssinaturaAtiva,
  });
  if (!vig.ok) {
    return { permitido: false, status: vig.httpStatus, erro: vig.erro };
  }

  const cfg = cfgRes.data;
  const planoEfetivo = await resolverPlanoEfetivoConta(db, {
    userId: user.id,
    planoLegado: conv.plano,
    flagsLegado: (conv.flags as Record<string, boolean>) || {},
    limiteIaLegado: typeof conv.limite_ia_dia === 'number' ? conv.limite_ia_dia : null,
    limiteVozLegado: typeof conv.limite_voz_dia === 'number' ? conv.limite_voz_dia : null,
    limiteIaGlobal: typeof cfg?.limite_ia_dia === 'number' ? cfg.limite_ia_dia : 40,
    limiteVozGlobal: typeof cfg?.limite_voz_dia === 'number' ? cfg.limite_voz_dia : 5,
    ehProprietarioApp: dono,
    agora: opts?.agora,
  });

  const consumo = await consumirRecursoSeguro(db, {
    planoEfetivo,
    ferramenta: tipo,
    quantidade: 1,
    requestId: opts?.requestId ?? null,
    plataforma: opts?.plataforma ?? null,
    tetoTecnicoOverride: opts?.tetoTecnicoOverride,
  });

  if (!consumo.permitido) {
    return {
      permitido: false,
      status: consumo.statusHttp,
      erro: consumo.erro,
      consumoAtual: consumo.consumoAtual,
      saldoDisponivel: consumo.saldoDisponivel,
      duplicado: consumo.duplicado,
    };
  }

  return {
    permitido: true,
    consumoAtual: consumo.consumoAtual,
    saldoDisponivel: consumo.saldoDisponivel,
    duplicado: consumo.duplicado,
  };
}
