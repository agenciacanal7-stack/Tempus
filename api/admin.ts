// API exclusiva do painel administrativo (/admin) — Dito Control Center.
import { createHash } from 'node:crypto';
import * as webpush from 'web-push';
import { createClient } from '@supabase/supabase-js';
import {
  DONO_EMAIL,
  DONO_ID,
  chavesGemini,
  diaHoje,
  extrairNivelAALJwtVerificado,
  verificarAcessoAdmin,
  verificarContaElegivelPorUserId,
} from './_controle.js';

export { extrairNivelAALJwtVerificado as extrairNivelAAL };
import { criarPayloadPushGlobal, criarPayloadPushIndividual, validarEndpointPushSeguro } from './_push_seguro.js';
import { emailConfigurado, enviarEmailAprovacao } from './_email.js';
import {
  listarCatalogoPlanos,
  resolverPlanoEfetivoConta,
  type ModalidadeCobranca,
  type PeriodoRenovacao,
  type PlanoEfetivoConta,
  type PlataformaDito,
} from './_planos.js';

export type AdminReq = {
  method?: string;
  headers: Record<string, string | undefined>;
  body?: unknown;
};

export type AdminRes = {
  setHeader?: (name: string, value: string) => void;
  status: (n: number) => { json: (b: unknown) => void };
};

export type AuditEntry = {
  admin_user_id: string | null;
  acao: string;
  resultado: 'ok' | 'negado' | 'erro';
  alvo_id?: string | null;
  detalhes_codigo?: string | null;
};

export type UsuarioAdmin = {
  id: string;
  email: string;
  created_at?: string;
  last_sign_in_at?: string | null;
};

export const MENSAGEM_NTFY_GENERICA = 'Você tem uma nova mensagem no Dito. Abra o app para ver.';

const ACOES_AUDITORIA_PROIBIDAS = /(audit|auditoria|historico_admin)/i;
const ACOES_CONTEUDO_PRIVADO_PROIBIDAS = /(exportacao_usuario|ler_exportacao|baixar_dados_usuario|conteudo_privado)/i;
const STATUS_PRIVACIDADE_ADMIN = new Set(['em_analise', 'em_execucao', 'concluida', 'cancelada', 'falha']);
const ETAPAS_PRIVACIDADE_PERMITIDAS = new Set([
  'banco',
  'arquivos',
  'sessoes',
  'integracoes',
  'backups',
  'dispositivos',
  'pendencias_offline',
  'google_agenda_externo',
]);
const ETAPAS_OBRIGATORIAS_CONCLUSAO = [
  'banco',
  'arquivos',
  'sessoes',
  'integracoes',
  'backups',
  'dispositivos',
  'pendencias_offline',
] as const;
const VALORES_ETAPA_PRIVACIDADE = new Set([
  'pendente',
  'em_andamento',
  'concluido',
  'nao_aplicavel',
  'falha',
  'nao_apagado_automaticamente',
]);

function ehErroTabelaPrivacidadeAusente(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { code?: unknown; message?: unknown; details?: unknown };
  const code = String(e.code || '').trim();
  const texto = `${String(e.message || '')} ${String(e.details || '')}`.toLowerCase();
  if (code === '42P01' || code === 'PGRST205') return true;
  return texto.includes('solicitacoes_privacidade') && (texto.includes('does not exist') || texto.includes('could not find'));
}
const USERS_PER_PAGE = 100;
const MAX_PAGINAS_USERS = 100;

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const REQUEST_ID_REGEX = /^[A-Za-z0-9_-]{8,128}$/;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const CODIGO_PLANO_REGEX = /^[a-z0-9_]{3,60}$/;
const SLUG_SIMPLES_REGEX = /^[a-z0-9_]{1,40}$/;
const MOEDA_REGEX = /^[A-Z]{3,8}$/;
const ISO_DATA_REGEX = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,6}))?)?(Z|[+-]\d{2}:\d{2}))?$/;

const FLAGS_CONVITE_PERMITIDAS = new Set([
  'ia',
  'voz',
  'ditado',
  'sonhos',
  'cuidados',
  'foco',
  'arcade',
  'integracoes',
  'beta',
  'sem_ia',
]);
const PLATAFORMAS_CONVITE = new Set(['android', 'iphone', 'mac', 'web']);
const STATUS_CONVITE = new Set(['aprovado', 'pendente', 'bloqueado']);
const PLANOS_LEGADO_CONVITE = new Set(['teste', 'basico', 'completo']);
const MODALIDADES_PLANO = new Set<ModalidadeCobranca>(['trial', 'mensal', 'anual', 'cortesia', 'personalizado']);
const PLATAFORMAS_PLANO = new Set<PlataformaDito>(['web', 'pwa', 'desktop', 'ios', 'android']);
const PERIODOS_RENOVACAO = new Set<PeriodoRenovacao>(['diario', 'semanal', 'mensal', 'anual', 'vitalicio']);
const TIPOS_ASSINATURA = new Set(['plano', 'cortesia_temporaria', 'cortesia_permanente', 'proprietario_app']);
const CAMPOS_PRIVILEGIO_PROIBIDOS = new Set([
  'admin_user_id',
  'alvo_id',
  'concede_admin',
  'is_admin',
  'role',
  'roles',
  'superuser',
  'dono_email',
  'dono_id',
  'bypass',
  'skip_audit',
  'auditoria',
]);

const PROTO_HTTPS = 'https' + '://';
const PROTO_HTTP = 'http' + '://';
const PROTO_TAURI = 'tauri' + '://';
const PROTO_CAPACITOR = 'capacitor' + '://';

function obterHeader(req: AdminReq, nome: string): string {
  const alvo = nome.toLowerCase();
  for (const [k, v] of Object.entries(req.headers || {})) {
    if (k.toLowerCase() === alvo && typeof v === 'string') {
      return v.trim();
    }
  }
  return '';
}

function normalizarOrigem(valor: string): string | null {
  const limpo = valor.trim();
  if (!limpo || limpo === '*' || limpo.toLowerCase() === 'null') return null;
  if (/[\s\r\n]/.test(limpo)) return null;
  try {
    const u = new URL(limpo);
    if (u.username || u.password) return null;
    if (u.pathname !== '/' && u.pathname !== '') return null;
    if (u.search || u.hash) return null;
    if (u.protocol === 'https:' || u.protocol === 'http:') {
      return `${u.protocol}//${u.host}`.toLowerCase();
    }
    if ((u.protocol === 'tauri:' || u.protocol === 'capacitor:') && u.hostname.toLowerCase() === 'localhost') {
      return `${u.protocol}//localhost`;
    }
    return null;
  } catch {
    return null;
  }
}

export function obterOrigensPermitidasAdmin(): Set<string> {
  const permitidas = new Set<string>([
    `${PROTO_HTTPS}tempus-mu-three.vercel.app`,
    `${PROTO_TAURI}localhost`,
    `${PROTO_CAPACITOR}localhost`,
    `${PROTO_HTTPS}localhost`,
    `${PROTO_HTTP}localhost:5173`,
    `${PROTO_HTTP}127.0.0.1:5173`,
    `${PROTO_HTTP}localhost:4173`,
    `${PROTO_HTTP}127.0.0.1:4173`,
    `${PROTO_HTTP}localhost:3000`,
    `${PROTO_HTTP}127.0.0.1:3000`,
  ]);

  const vercelUrl = String(process.env.VERCEL_URL || '').trim();
  if (vercelUrl) {
    const hostLimpo = vercelUrl.replace(/^https?:\/\//i, '').replace(/\/+$/, '');
    const origVercel = normalizarOrigem(`${PROTO_HTTPS}${hostLimpo}`);
    if (origVercel) permitidas.add(origVercel);
  }

  const extras = String(process.env.ADMIN_ALLOWED_ORIGINS || '').trim();
  if (extras) {
    for (const item of extras.split(',')) {
      const norm = normalizarOrigem(item);
      if (norm) permitidas.add(norm);
    }
  }

  return permitidas;
}

function aplicarCabecalhosCorsExatos(res: AdminRes, originExata: string) {
  if (typeof res.setHeader === 'function') {
    res.setHeader('Access-Control-Allow-Origin', originExata);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, Idempotency-Key, X-Admin-Refresh');
    res.setHeader('Access-Control-Max-Age', '600');
  }
}

function aplicarCabecalhosSeguros(res: AdminRes) {
  if (typeof res.setHeader === 'function') {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Vary', 'Origin');
  }
}

function validarOrigemRequisicao(
  req: AdminReq,
  res: AdminRes
): { ok: true } | { ok: false; status: number; code: string; erro: string } {
  const originRaw = obterHeader(req, 'origin');
  const metodo = String(req.method || '').toUpperCase();
  const permitidas = obterOrigensPermitidasAdmin();

  if (originRaw) {
    const normalizada = normalizarOrigem(originRaw);
    if (!normalizada || !permitidas.has(normalizada)) {
      return {
        ok: false,
        status: 403,
        code: 'ORIGIN_FORBIDDEN',
        erro: 'Origem não autorizada para acessar a Central de Controle.',
      };
    }
    aplicarCabecalhosCorsExatos(res, originRaw);
    return { ok: true };
  }

  if (metodo === 'POST' || metodo === 'OPTIONS') {
    return {
      ok: false,
      status: 403,
      code: 'ORIGIN_FORBIDDEN',
      erro: 'Cabeçalho Origin obrigatório e autorizado para operações administrativas.',
    };
  }

  return { ok: true };
}

function validarContentTypeJson(req: AdminReq): boolean {
  const ct = obterHeader(req, 'content-type').toLowerCase();
  if (!ct) return false;
  const mediaType = ct.split(';')[0].trim();
  return mediaType === 'application/json';
}

function lerBodyEstrito(req: AdminReq): { ok: true; body: Record<string, unknown> } | { ok: false; erro: string } {
  if (req.body === undefined || req.body === null) {
    return { ok: false, erro: 'Corpo JSON obrigatório.' };
  }
  let parsed: unknown = req.body;
  if (typeof req.body === 'string') {
    if (!req.body.trim()) return { ok: false, erro: 'Corpo JSON vazio.' };
    try {
      parsed = JSON.parse(req.body);
    } catch {
      return { ok: false, erro: 'JSON malformado na requisição.' };
    }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, erro: 'O corpo da requisição deve ser um objeto JSON.' };
  }
  return { ok: true, body: parsed as Record<string, unknown> };
}

function verificarCamposPermitidos(
  obj: Record<string, unknown>,
  permitidos: readonly string[]
): { ok: true } | { ok: false; code: string; erro: string } {
  const setPermitidos = new Set(permitidos);
  for (const chave of Object.keys(obj)) {
    if (CAMPOS_PRIVILEGIO_PROIBIDOS.has(chave.toLowerCase())) {
      return {
        ok: false,
        code: 'FORBIDDEN_FIELD',
        erro: 'Campo de privilégio ou autoria não permitido na requisição.',
      };
    }
    if (!setPermitidos.has(chave)) {
      return {
        ok: false,
        code: 'UNKNOWN_FIELD',
        erro: `Campo não permitido na ação solicitada: ${chave}.`,
      };
    }
  }
  return { ok: true };
}

function ehObjetoPlano(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

function validarUuidEstrito(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const limpo = v.trim();
  return UUID_REGEX.test(limpo) ? limpo.toLowerCase() : null;
}

function validarInteiroFaixa(
  v: unknown,
  min: number,
  max: number,
  permitirVazio = false
): { ok: true; valor: number | null } | { ok: false } {
  if (v === undefined || v === null || v === '') {
    return permitirVazio ? { ok: true, valor: null } : { ok: false };
  }
  if (typeof v === 'boolean' || typeof v === 'object') return { ok: false };
  let n: number;
  if (typeof v === 'number') {
    n = v;
  } else if (typeof v === 'string') {
    const limpo = v.trim();
    if (!/^-?\d+$/.test(limpo)) return { ok: false };
    n = Number(limpo);
  } else {
    return { ok: false };
  }
  if (!Number.isFinite(n) || !Number.isInteger(n) || !Number.isSafeInteger(n)) return { ok: false };
  if (n < min || n > max) return { ok: false };
  return { ok: true, valor: n };
}

function validarTexto(
  v: unknown,
  minLen: number,
  maxLen: number,
  permitirQuebraLinha = false
): { ok: true; valor: string } | { ok: false } {
  if (typeof v !== 'string') return { ok: false };
  const limpo = v.trim();
  if (limpo.length < minLen || limpo.length > maxLen) return { ok: false };
  const ctrlRegex = permitirQuebraLinha ? /[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/ : /[\x00-\x1F\x7F]/;
  if (ctrlRegex.test(limpo)) return { ok: false };
  return { ok: true, valor: limpo };
}

export function validarUrlHttpsSegura(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const limpo = v.trim();
  if (!limpo || limpo.length > 300 || /[\s\x00-\x1F\x7F]/.test(limpo)) return null;
  try {
    const u = new URL(limpo);
    if (u.protocol !== 'https:') return null;
    if (u.username || u.password || u.port) return null;
    const host = u.hostname.toLowerCase().replace(/\.+$/, '');
    if (!host || host.length > 253 || !host.includes('.')) return null;
    if (
      host === 'localhost' ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      host.endsWith('.localhost') ||
      /^[0-9.]+$/.test(host) ||
      host.includes(':') ||
      host.startsWith('[')
    ) {
      return null;
    }
    return limpo;
  } catch {
    return null;
  }
}

export function validarFlagsConvite(v: unknown): { ok: true; flags: Record<string, boolean> } | { ok: false } {
  if (!ehObjetoPlano(v)) return { ok: false };
  const resultado: Record<string, boolean> = {};
  for (const [k, val] of Object.entries(v)) {
    if (!FLAGS_CONVITE_PERMITIDAS.has(k)) return { ok: false };
    if (typeof val !== 'boolean') return { ok: false };
    resultado[k] = val;
  }
  return { ok: true, flags: resultado };
}

export function validarDataIsoReal(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const limpo = v.trim();
  const match = ISO_DATA_REGEX.exec(limpo);
  if (!match) return null;

  const ano = Number(match[1]);
  const mes = Number(match[2]);
  const dia = Number(match[3]);
  const hora = match[4] !== undefined ? Number(match[4]) : 0;
  const min = match[5] !== undefined ? Number(match[5]) : 0;
  const seg = match[6] !== undefined ? Number(match[6]) : 0;

  if (mes < 1 || mes > 12 || dia < 1 || dia > 31 || hora > 23 || min > 59 || seg > 59) {
    return null;
  }

  // Confirma que a data existe no calendário real (ex.: rejeita 2026-02-30).
  const check = new Date(Date.UTC(ano, mes - 1, dia));
  if (
    check.getUTCFullYear() !== ano ||
    check.getUTCMonth() + 1 !== mes ||
    check.getUTCDate() !== dia
  ) {
    return null;
  }

  const parsedMs = Date.parse(limpo);
  if (!Number.isFinite(parsedMs)) return null;
  return new Date(parsedMs).toISOString();
}

function calcularFingerprintNotificar(params: {
  titulo: string;
  mensagem: string;
  ehGlobal: boolean;
  alvo: string;
}): string {
  return createHash('sha256')
    .update(JSON.stringify(params))
    .digest('hex');
}

/**
 * Sanitiza `alvo_id` para garantir que apenas identificadores internos (UUID/slug curto)
 * entrem na trilha de auditoria — nunca e-mails, tokens, senhas ou textos livres.
 */
export function sanitizarAlvoId(valor?: string | null): string | null {
  if (!valor) return null;
  const limpo = String(valor).trim();
  if (!limpo || limpo.includes('@') || /\s/.test(limpo)) return null;
  if (!/^[A-Za-z0-9_-]{1,80}$/.test(limpo)) return null;
  return limpo;
}

function sanitizarCodigoDetalhe(valor?: string | null): string | null {
  if (!valor) return null;
  const limpo = String(valor).trim().toUpperCase().replace(/[^A-Z0-9_:-]/g, '_').slice(0, 64);
  return limpo || null;
}

export async function registrarAuditoriaAdmin(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  db: any,
  entry: AuditEntry
): Promise<boolean> {
  try {
    if (!entry.admin_user_id || !UUID_REGEX.test(entry.admin_user_id)) return false;
    const registro = {
      admin_user_id: entry.admin_user_id,
      acao: String(entry.acao || 'desconhecida').trim().slice(0, 64),
      resultado: entry.resultado,
      alvo_id: sanitizarAlvoId(entry.alvo_id),
      detalhes_codigo: sanitizarCodigoDetalhe(entry.detalhes_codigo),
    };
    const { error } = await db.from('admin_audit_log').insert(registro);
    return !error;
  } catch {
    return false;
  }
}

/**
 * A4: Paginação completa, deduplicada e fail-closed de `auth.admin.listUsers`.
 * Qualquer falha em página intermediária aborta com `{ ok: false }` em vez de truncar.
 */
export async function listarUsuariosPaginado(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  db: any,
  perPage = USERS_PER_PAGE
): Promise<{ ok: true; usuarios: UsuarioAdmin[] } | { ok: false; erro: string }> {
  if (!db?.auth?.admin?.listUsers) {
    return { ok: false, erro: 'Serviço de listagem de usuários indisponível.' };
  }
  const porId = new Map<string, UsuarioAdmin>();
  const tamanhoPagina = Math.max(1, Math.min(1000, Math.floor(perPage)));

  for (let page = 1; page <= MAX_PAGINAS_USERS; page += 1) {
    try {
      const res = await db.auth.admin.listUsers({ page, perPage: tamanhoPagina });
      if (res?.error) {
        return { ok: false, erro: `Falha ao carregar página ${page} de usuários.` };
      }
      const batch = Array.isArray(res?.data?.users) ? res.data.users : [];
      if (batch.length === 0) break;

      let novos = 0;
      for (const x of batch as Array<{ id?: string; email?: string; created_at?: string; last_sign_in_at?: string | null }>) {
        const id = typeof x?.id === 'string' ? x.id.trim() : '';
        if (!id || porId.has(id)) continue;
        porId.set(id, {
          id,
          email: (x.email || '').trim().toLowerCase(),
          created_at: x.created_at,
          last_sign_in_at: x.last_sign_in_at,
        });
        novos += 1;
      }

      const nextPage = (res?.data as { nextPage?: number | null } | undefined)?.nextPage;
      if (nextPage === null || batch.length < tamanhoPagina || novos === 0) {
        break;
      }
    } catch {
      return { ok: false, erro: `Erro de comunicação na página ${page} de usuários.` };
    }
  }

  return { ok: true, usuarios: Array.from(porId.values()) };
}

function ehErroColunaDestinoUserIdAusente(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { code?: unknown; message?: unknown; details?: unknown };
  const code = String(e.code || '').trim();
  const texto = `${String(e.message || '')} ${String(e.details || '')}`.toLowerCase();
  if (!texto.includes('destino_user_id')) return false;
  return (
    code === '42703' ||
    code === 'PGRST204' ||
    texto.includes('does not exist') ||
    texto.includes('could not find')
  );
}

type ResultadoMutacaoAtomica =
  | { ok: true; data: Record<string, unknown> }
  | { ok: false; status: number; code: string; erro: string };

/**
 * A1 + A2 + A3: Executa mutação crítica + registro append-only em `admin_audit_log`
 * atomicamente via RPC restrita `public.admin_executar_mutacao_auditada` (migrations 025/026).
 * Fail-closed: nunca faz fallback para escrita direta sem auditoria.
 */
async function executarMutacaoAuditada(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  db: any,
  adminUserId: string,
  acao: string,
  payload: Record<string, unknown>
): Promise<ResultadoMutacaoAtomica> {
  if (typeof db?.rpc !== 'function') {
    return {
      ok: false,
      status: 503,
      code: 'AUDIT_RPC_UNAVAILABLE',
      erro: 'Mecanismo transacional de auditoria indisponível. Operação bloqueada por segurança.',
    };
  }

  try {
    const { data, error } = await db.rpc('admin_executar_mutacao_auditada', {
      p_admin_user_id: adminUserId,
      p_acao: acao,
      p_payload: payload,
    });

    if (error) {
      const codePg = String((error as { code?: unknown }).code || '').trim();
      const msg = String((error as { message?: unknown }).message || '');
      const msgLower = msg.toLowerCase();

      if (msg.includes('BLOQUEIO_DONO_IMPEDIDO')) {
        return { ok: false, status: 400, code: 'OWNER_PROTECTED', erro: 'A conta do dono permanece sempre aprovada.' };
      }
      if (msg.includes('REMOCAO_DONO_IMPEDIDA')) {
        return { ok: false, status: 400, code: 'OWNER_PROTECTED', erro: 'Não é possível remover o dono.' };
      }
      if (msg.includes('REGISTRO_NAO_ENCONTRADO') || codePg === 'P0002') {
        return { ok: false, status: 404, code: 'NOT_FOUND', erro: 'Registro alvo não encontrado.' };
      }
      if (
        codePg === '42883' ||
        codePg === 'PGRST202' ||
        (msgLower.includes('admin_executar_mutacao_auditada') && (msgLower.includes('does not exist') || msgLower.includes('could not find')))
      ) {
        return {
          ok: false,
          status: 503,
          code: 'AUDIT_RPC_UNAVAILABLE',
          erro: 'Migração obrigatória de auditoria atômica (025/026) ausente. Operação bloqueada.',
        };
      }
      if (
        msg.includes('AUDIT_TABLE_UNAVAILABLE') ||
        msgLower.includes('admin_audit_log') ||
        msgLower.includes('auditoria')
      ) {
        return {
          ok: false,
          status: 503,
          code: 'AUDIT_FAILURE',
          erro: 'Falha ao gravar auditoria obrigatória; a alteração foi revertida.',
        };
      }
      if (codePg === '22023' || codePg === '22P02' || codePg === '23503' || codePg === '23514') {
        return {
          ok: false,
          status: 400,
          code: 'INVALID_MUTATION_INPUT',
          erro: 'Dados inválidos ou inconsistentes para a operação solicitada.',
        };
      }
      return {
        ok: false,
        status: 500,
        code: 'MUTATION_FAILED',
        erro: 'Não foi possível concluir a operação com segurança.',
      };
    }

    if (!data || typeof data !== 'object' || (data as { ok?: unknown }).ok !== true) {
      return {
        ok: false,
        status: 503,
        code: 'AUDIT_FAILURE',
        erro: 'Confirmação atômica de auditoria ausente. Operação bloqueada.',
      };
    }

    return { ok: true, data: data as Record<string, unknown> };
  } catch {
    return {
      ok: false,
      status: 503,
      code: 'AUDIT_RPC_UNAVAILABLE',
      erro: 'Erro ao executar transação auditada. Operação bloqueada por segurança.',
    };
  }
}

async function enviarNtfyGenerico(
  endpoint: string,
  fetchImpl: typeof fetch = fetch
): Promise<boolean> {
  const topic = String(endpoint).slice(5);
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(topic)) return false;
  try {
    const r = await fetchImpl(`${PROTO_HTTPS}ntfy.sh/`, {
      method: 'POST',
      redirect: 'error',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        topic,
        title: 'Dito',
        message: MENSAGEM_NTFY_GENERICA,
        priority: 4,
        click: 'dito://abrir',
      }),
    });
    return r.ok;
  } catch {
    return false;
  }
}

export type AdminDeps = {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  db?: any;
  fetchImpl?: typeof fetch;
  webpushImpl?: typeof webpush;
};

export async function processarAdmin(req: AdminReq, res: AdminRes, deps?: AdminDeps) {
  aplicarCabecalhosSeguros(res);

  const metodo = String(req.method || '').toUpperCase();
  const origemCheck = validarOrigemRequisicao(req, res);
  if (!origemCheck.ok) {
    return res.status(origemCheck.status).json({ erro: origemCheck.erro, code: origemCheck.code });
  }

  if (metodo === 'OPTIONS') {
    return res.status(200).json({ ok: true });
  }

  if (metodo !== 'GET' && metodo !== 'POST') {
    return res.status(405).json({ erro: 'Método não permitido.', code: 'METHOD_NOT_ALLOWED' });
  }

  if (metodo === 'POST' && !validarContentTypeJson(req)) {
    return res.status(415).json({
      erro: 'Content-Type deve ser application/json.',
      code: 'UNSUPPORTED_MEDIA_TYPE',
    });
  }

  let db = deps?.db;
  if (!db) {
    const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '';
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
    if (!url || !key) {
      return res.status(500).json({ erro: 'Configuração do servidor incompleta.' });
    }
    db = createClient(url, key, { auth: { persistSession: false } });
  }

  const fetchImpl = deps?.fetchImpl || fetch;
  const webpushImpl = deps?.webpushImpl || webpush;

  const authHeader = obterHeader(req, 'authorization');
  const ehAutoRefresh = metodo === 'GET' && obterHeader(req, 'x-admin-refresh').toLowerCase() === 'auto';
  const adminAuth = await verificarAcessoAdmin(db, authHeader, {
    renovarAtividade: !ehAutoRefresh,
  });
  if (!adminAuth.ok) {
    if (adminAuth.code === 'ADMIN_FORBIDDEN' && adminAuth.userId) {
      await registrarAuditoriaAdmin(db, {
        admin_user_id: adminAuth.userId,
        acao: 'acesso_negado',
        resultado: 'negado',
        detalhes_codigo: metodo === 'POST' ? 'NAO_PROPRIETARIO_POST' : 'NAO_PROPRIETARIO_GET',
      });
    } else if (adminAuth.code === 'ADMIN_ACCOUNT_NOT_APPROVED' && adminAuth.userId) {
      await registrarAuditoriaAdmin(db, {
        admin_user_id: adminAuth.userId,
        acao: 'acesso_negado',
        resultado: 'negado',
        detalhes_codigo: 'CONTA_ADMIN_NAO_APROVADA',
      });
    } else if (
      (adminAuth.code === 'MFA_REQUIRED' ||
        adminAuth.code === 'MFA_EXPIRED' ||
        adminAuth.code === 'MFA_REAUTH_REQUIRED' ||
        adminAuth.code === 'ADMIN_IDLE_TIMEOUT') &&
      adminAuth.userId
    ) {
      await registrarAuditoriaAdmin(db, {
        admin_user_id: adminAuth.userId,
        acao:
          adminAuth.code === 'MFA_REQUIRED'
            ? 'mfa_ausente'
            : adminAuth.code === 'ADMIN_IDLE_TIMEOUT'
              ? 'sessao_inativa'
              : 'mfa_revalidacao',
        resultado: 'negado',
        detalhes_codigo:
          adminAuth.code === 'MFA_REQUIRED'
            ? (metodo === 'POST' ? 'AAL2_OBRIGATORIO_POST' : 'AAL2_OBRIGATORIO_GET')
            : `${adminAuth.code}_${metodo}`,
      });
      return res.status(403).json({
        erro: adminAuth.erro,
        code: adminAuth.code,
        aal_atual: adminAuth.aalAtual || 'aal1',
        aal_exigido: 'aal2',
      });
    }
    return res.status(adminAuth.httpStatus).json({ erro: adminAuth.erro, code: adminAuth.code });
  }
  const user = adminAuth.user;

  if (metodo === 'GET') {
    // M2: Projeção explícita de colunas mínimas em todas as tabelas (zero select('*')).
    const [convRes, subRes, errRes, aviRes, usuariosRes, cfgRes, usoRes, tasksRes, fbRes, auditRes, privRes, sessDispRes, adminMembrosRes] = await Promise.all([
      db.from('convites').select('id, nome, email, plataforma, status, plano, limite_voz_dia, limite_ia_dia, observacao, flags, ultimo_acesso, ultimo_aparelho, versao_app, created_at').order('created_at', { ascending: false }),
      db.from('push_subscriptions').select('id, user_id, endpoint, tz, created_at').order('created_at', { ascending: false }),
      db.from('erros_aparelho').select('id, aparelho, tela, mensagem, resolvido, created_at').order('created_at', { ascending: false }).limit(50),
      db.from('avisos_globais').select('id, titulo, mensagem, destino, aparelhos_enviados, created_at').order('created_at', { ascending: false }).limit(30),
      listarUsuariosPaginado(db),
      db.from('admin_config').select('id, ia_pausada, limite_vagas, limite_voz_dia, limite_ia_dia, feedback_ativo, link_convite').eq('id', 1).maybeSingle(),
      db.from('uso_diario').select('user_id, dia, aberturas, minutos_uso, voz_usos, ia_usos, telas').order('dia', { ascending: false }).limit(400),
      db.from('tasks').select('user_id, done_at'),
      db.from('feedbacks').select('id, email, tipo, nota, mensagem, lido, created_at').order('created_at', { ascending: false }).limit(50),
      db.from('admin_audit_log').select('id, admin_user_id, acao, resultado, alvo_id, detalhes_codigo, created_at').order('created_at', { ascending: false }).limit(20),
      Promise.resolve(
        db.from('solicitacoes_privacidade')
          .select('id, user_id, tipo, status, confirmacao_explicita, reautenticado_em, motivo_categoria, escopo, etapas_estado, criado_em, atualizado_em, concluido_em')
          .order('criado_em', { ascending: false })
          .limit(100)
      ).catch(() => ({ data: [], error: { code: '42P01', message: 'solicitacoes_privacidade unavailable' } })),
      Promise.resolve(
        db.from('sessoes_dispositivos')
          .select('user_id, aparelho, cidade, estado, pais, ultimo_acesso')
          .is('revogado_em', null)
          .order('ultimo_acesso', { ascending: false })
          .limit(500)
      ).catch(() => ({ data: [], error: { code: '42P01', message: 'sessoes_dispositivos unavailable' } })),
      Promise.resolve(
        db.from('admin_membros')
          .select('id, email, nome, ativo, revogado_em, created_at')
          .eq('ativo', true)
          .is('revogado_em', null)
          .order('created_at', { ascending: false })
      ).catch(() => ({ data: [], error: { code: '42P01', message: 'admin_membros unavailable' } })),
    ]);

    // A2 + A4: Falha em qualquer consulta administrativa retorna 503 explícito (nunca lista vazia como 200).
    if (!usuariosRes.ok) {
      return res.status(503).json({
        erro: usuariosRes.erro,
        code: 'ADMIN_USERS_UNAVAILABLE',
      });
    }

    const falhasConsulta: string[] = [];
    if (convRes?.error) falhasConsulta.push('convites');
    if (subRes?.error) falhasConsulta.push('push_subscriptions');
    if (errRes?.error) falhasConsulta.push('erros_aparelho');
    if (aviRes?.error) falhasConsulta.push('avisos_globais');
    if (cfgRes?.error) falhasConsulta.push('admin_config');
    if (usoRes?.error) falhasConsulta.push('uso_diario');
    if (tasksRes?.error) falhasConsulta.push('tasks');
    if (fbRes?.error) falhasConsulta.push('feedbacks');
    if (auditRes?.error) falhasConsulta.push('admin_audit_log');

    if (falhasConsulta.length > 0) {
      return res.status(503).json({
        erro: 'Não foi possível carregar todos os dados da Central de Controle. Tente novamente.',
        code: 'ADMIN_DATA_UNAVAILABLE',
        fontes_indisponiveis: falhasConsulta,
      });
    }

    const mapaEmail: Record<string, string> = {};
    const usuarios = usuariosRes.usuarios.map((x) => {
      mapaEmail[x.id] = x.email;
      return x;
    });

    const aparelhos = (subRes.data || []).map((s: { id: string; user_id: string; endpoint: string; tz: string; created_at: string }) => {
      const ep = String(s.endpoint);
      const tipo = ep.startsWith('ntfy:')
        ? 'iPhone (ntfy)'
        : ep.startsWith('desktop:')
          ? 'Mac (app)'
          : 'Android / Web';
      return {
        id: s.id,
        user_id: s.user_id,
        email: mapaEmail[s.user_id] || 'desconhecido',
        tipo,
        tz: s.tz,
        created_at: s.created_at,
      };
    });

    // Contagem agregada de tarefas por usuário (sem nenhum título, nota, conversa ou dado privado).
    const tarefasPorEmail: Record<string, { criadas: number; concluidas: number }> = {};
    for (const t of tasksRes.data || []) {
      const em = mapaEmail[t.user_id];
      if (!em) continue;
      if (!tarefasPorEmail[em]) tarefasPorEmail[em] = { criadas: 0, concluidas: 0 };
      tarefasPorEmail[em].criadas += 1;
      if (t.done_at) tarefasPorEmail[em].concluidas += 1;
    }

    const hojeStr = diaHoje();
    let vozHojeTotal = 0;
    let iaHojeTotal = 0;
    const rankingTelas: Record<string, number> = {};
    const usoPorEmail: Record<string, {
      aberturas: number;
      minutos: number;
      vozHoje: number;
      iaHoje: number;
      vozTotal: number;
      iaTotal: number;
    }> = {};

    for (const r of usoRes.data || []) {
      const em = mapaEmail[r.user_id];
      if (r.dia === hojeStr) {
        vozHojeTotal += r.voz_usos || 0;
        iaHojeTotal += r.ia_usos || 0;
      }
      const telas = (r.telas as Record<string, number>) || {};
      for (const [k, v] of Object.entries(telas)) {
        rankingTelas[k] = (rankingTelas[k] || 0) + (Number(v) || 0);
      }
      if (!em) continue;
      if (!usoPorEmail[em]) {
        usoPorEmail[em] = { aberturas: 0, minutos: 0, vozHoje: 0, iaHoje: 0, vozTotal: 0, iaTotal: 0 };
      }
      usoPorEmail[em].aberturas += r.aberturas || 0;
      usoPorEmail[em].minutos += r.minutos_uso || 0;
      usoPorEmail[em].vozTotal += r.voz_usos || 0;
      usoPorEmail[em].iaTotal += r.ia_usos || 0;
      if (r.dia === hojeStr) {
        usoPorEmail[em].vozHoje += r.voz_usos || 0;
        usoPorEmail[em].iaHoje += r.ia_usos || 0;
      }
    }

    const telasOrdenadas = Object.entries(rankingTelas)
      .map(([tela, acessos]) => ({ tela, acessos }))
      .sort((a, b) => b.acessos - a.acessos);

    const cfgEfetiva = cfgRes.data || {
      ia_pausada: false,
      limite_vagas: 5,
      limite_voz_dia: 5,
      limite_ia_dia: 40,
      feedback_ativo: true,
      link_convite: `${PROTO_HTTPS}tempus-mu-three.vercel.app`,
    };

    const convitesLista = (convRes.data || []) as Array<{
      email?: string;
      plano?: string;
      flags?: Record<string, boolean>;
      limite_voz_dia?: number | null;
      limite_ia_dia?: number | null;
    }>;
    const convitePorEmail = new Map<string, (typeof convitesLista)[number]>();
    for (const c of convitesLista) {
      if (c.email) convitePorEmail.set(c.email.toLowerCase(), c);
    }

    const auditoriaRecente = Array.isArray(auditRes.data) ? auditRes.data : [];
    const catalogoPlanos = await listarCatalogoPlanos(db);
    const planosLista = Object.values(catalogoPlanos).sort((a, b) => a.ordem - b.ordem);
    const assinaturasPorUserId: Record<string, PlanoEfetivoConta> = {};
    await Promise.all(
      usuarios.map(async (u) => {
        const conv = convitePorEmail.get(u.email);
        assinaturasPorUserId[u.id] = await resolverPlanoEfetivoConta(db, {
          userId: u.id,
          planoLegado: conv?.plano ?? 'teste',
          flagsLegado: conv?.flags ?? {},
          limiteIaLegado: typeof conv?.limite_ia_dia === 'number' ? conv.limite_ia_dia : null,
          limiteVozLegado: typeof conv?.limite_voz_dia === 'number' ? conv.limite_voz_dia : null,
          limiteIaGlobal: typeof cfgEfetiva.limite_ia_dia === 'number' ? cfgEfetiva.limite_ia_dia : 40,
          limiteVozGlobal: typeof cfgEfetiva.limite_voz_dia === 'number' ? cfgEfetiva.limite_voz_dia : 5,
          ehProprietarioApp: u.id === DONO_ID || u.email === DONO_EMAIL,
          catalogoPrecarregado: catalogoPlanos,
        });
      })
    );

    // M5: Registrar leitura administrativa sensível (fail-closed se auditoria falhar).
    const auditGetOk = await registrarAuditoriaAdmin(db, {
      admin_user_id: user.id,
      acao: 'acesso_painel_get',
      resultado: 'ok',
      alvo_id: 'painel_admin',
      detalhes_codigo: 'GET_PAINEL_ADMIN',
    });
    if (!auditGetOk) {
      return res.status(503).json({
        erro: 'Falha ao registrar acesso administrativo na auditoria. Leitura bloqueada por segurança.',
        code: 'AUDIT_REQUIRED',
      });
    }

    const privListaBruta = privRes && !privRes.error && Array.isArray(privRes.data) ? privRes.data : [];
    const privMigracaoPendente = Boolean(privRes?.error && ehErroTabelaPrivacidadeAusente(privRes.error));
    // Projeção estrita de metadados operacionais — o administrador NUNCA acessa conteúdo pessoal exportado.
    const solicitacoesPrivacidade = privListaBruta.map((s: Record<string, unknown>) => ({
      id: String(s.id || ''),
      user_id: String(s.user_id || ''),
      email: mapaEmail[String(s.user_id || '')] || 'conta_nao_localizada',
      tipo: String(s.tipo || ''),
      status: String(s.status || 'pendente'),
      confirmacao_explicita: Boolean(s.confirmacao_explicita),
      reautenticado_em: typeof s.reautenticado_em === 'string' ? s.reautenticado_em : null,
      motivo_categoria: typeof s.motivo_categoria === 'string' ? s.motivo_categoria : null,
      escopo: Array.isArray(s.escopo) ? s.escopo : [],
      etapas_estado: ehObjetoPlano(s.etapas_estado) ? s.etapas_estado : {},
      criado_em: typeof s.criado_em === 'string' ? s.criado_em : null,
      atualizado_em: typeof s.atualizado_em === 'string' ? s.atualizado_em : null,
      concluido_em: typeof s.concluido_em === 'string' ? s.concluido_em : null,
    }));

    const sessListaBruta = sessDispRes && !sessDispRes.error && Array.isArray(sessDispRes.data) ? sessDispRes.data : [];
    const mapaRegioes = new Map<string, { cidade: string; estado: string; pais: string; aparelhos: number; usuarios: Set<string>; ultimoAcesso: string | null }>();
    for (const s of sessListaBruta as Array<Record<string, unknown>>) {
      const cidade = String(s.cidade || '').trim() || 'Não informada';
      const estado = String(s.estado || '').trim();
      const pais = String(s.pais || '').trim().toUpperCase();
      const chave = `${pais}|${estado}|${cidade}`.toLowerCase();
      const atual = mapaRegioes.get(chave) || {
        cidade,
        estado,
        pais,
        aparelhos: 0,
        usuarios: new Set<string>(),
        ultimoAcesso: null,
      };
      atual.aparelhos += 1;
      if (typeof s.user_id === 'string' && s.user_id) atual.usuarios.add(s.user_id);
      if (typeof s.ultimo_acesso === 'string' && (!atual.ultimoAcesso || s.ultimo_acesso > atual.ultimoAcesso)) {
        atual.ultimoAcesso = s.ultimo_acesso;
      }
      mapaRegioes.set(chave, atual);
    }
    const regioesConexao = Array.from(mapaRegioes.values())
      .map((r) => ({
        cidade: r.cidade,
        estado: r.estado,
        pais: r.pais,
        aparelhos: r.aparelhos,
        contas: r.usuarios.size,
        ultimoAcesso: r.ultimoAcesso,
      }))
      .sort((a, b) => b.aparelhos - a.aparelhos || b.contas - a.contas)
      .slice(0, 20);

    const adminsListaBruta = adminMembrosRes && !adminMembrosRes.error && Array.isArray(adminMembrosRes.data) ? adminMembrosRes.data : [];
    const adminMembrosErrTxt = `${String((adminMembrosRes?.error as { code?: unknown } | null)?.code || '')} ${String((adminMembrosRes?.error as { message?: unknown } | null)?.message || '')}`.toLowerCase();
    const adminMembrosMigracaoPendente = Boolean(adminMembrosRes?.error && (adminMembrosErrTxt.includes('42p01') || adminMembrosErrTxt.includes('pgrst205') || adminMembrosErrTxt.includes('admin_membros')));
    const adminsConvidados = adminAuth.ehDono
      ? adminsListaBruta.map((m: Record<string, unknown>) => ({
          id: String(m.id || ''),
          email: String(m.email || ''),
          nome: String(m.nome || ''),
          created_at: typeof m.created_at === 'string' ? m.created_at : null,
        }))
      : [];

    return res.status(200).json({
      adminInfo: {
        email: adminAuth.email,
        userId: user.id,
        ehDono: adminAuth.ehDono,
        mfaVerifiedAt: adminAuth.mfaVerifiedAt,
        mfaMaxAgeSeconds: adminAuth.mfaMaxAgeSeconds,
        idleTimeoutSeconds: adminAuth.idleTimeoutSeconds,
        emailConfigurado: emailConfigurado(),
      },
      adminsConvidados,
      adminMembrosMigracaoPendente,
      convites: convRes.data || [],
      aparelhos,
      regioesConexao,
      erros: errRes.data || [],
      avisos: aviRes.data || [],
      usuarios,
      config: cfgEfetiva,
      planos: planosLista,
      assinaturasPorUserId,
      auditoriaRecente,
      solicitacoesPrivacidade,
      privacidadeMigracaoPendente: privMigracaoPendente,
      uso: {
        vozHojeTotal,
        iaHojeTotal,
        chavesAtivas: chavesGemini().length,
        usoPorEmail,
        tarefasPorEmail,
        telas: telasOrdenadas,
      },
      feedbacks: fbRes.data || [],
    });
  }

  // POST
  const bodyParsed = lerBodyEstrito(req);
  if (!bodyParsed.ok) {
    return res.status(400).json({ erro: bodyParsed.erro, code: 'INVALID_JSON' });
  }
  const b = bodyParsed.body;
  const acao = typeof b.acao === 'string' ? b.acao.trim() : '';

  if (ACOES_AUDITORIA_PROIBIDAS.test(acao)) {
    await registrarAuditoriaAdmin(db, {
      admin_user_id: user.id,
      acao: 'tentativa_manipulacao_audit',
      resultado: 'negado',
      detalhes_codigo: 'AUDIT_LOG_IMUTAVEL',
    });
    return res.status(403).json({
      erro: 'O histórico de auditoria é protegido contra edição ou exclusão.',
      code: 'AUDIT_IMMUTABLE',
    });
  }

  if (ACOES_CONTEUDO_PRIVADO_PROIBIDAS.test(acao)) {
    await registrarAuditoriaAdmin(db, {
      admin_user_id: user.id,
      acao: 'tentativa_acesso_conteudo_privado',
      resultado: 'negado',
      detalhes_codigo: 'PRIVACY_CONTENT_ISOLATED',
    });
    return res.status(403).json({
      erro: 'O administrador não tem acesso ao conteúdo pessoal exportado pelos usuários.',
      code: 'PRIVACY_CONTENT_ISOLATED',
    });
  }

  if (acao === 'salvar_config') {
    const check = verificarCamposPermitidos(b, [
      'acao',
      'ia_pausada',
      'feedback_ativo',
      'limite_vagas',
      'limite_voz_dia',
      'limite_ia_dia',
      'link_convite',
    ]);
    if (!check.ok) return res.status(400).json({ erro: check.erro, code: check.code });

    const payloadRpc: Record<string, unknown> = {};
    let camposAlterados = 0;

    if (b.ia_pausada !== undefined) {
      if (typeof b.ia_pausada !== 'boolean') {
        return res.status(400).json({ erro: 'ia_pausada deve ser booleano.', code: 'INVALID_INPUT' });
      }
      payloadRpc.ia_pausada = b.ia_pausada;
      camposAlterados += 1;
    }

    if (b.feedback_ativo !== undefined) {
      if (typeof b.feedback_ativo !== 'boolean') {
        return res.status(400).json({ erro: 'feedback_ativo deve ser booleano.', code: 'INVALID_INPUT' });
      }
      payloadRpc.feedback_ativo = b.feedback_ativo;
      camposAlterados += 1;
    }

    if (b.limite_vagas !== undefined) {
      const v = validarInteiroFaixa(b.limite_vagas, 1, 500, false);
      if (!v.ok || v.valor === null) {
        return res.status(400).json({ erro: 'limite_vagas deve ser inteiro entre 1 e 500.', code: 'INVALID_INPUT' });
      }
      payloadRpc.limite_vagas = v.valor;
      camposAlterados += 1;
    }

    if (b.limite_voz_dia !== undefined) {
      const v = validarInteiroFaixa(b.limite_voz_dia, 0, 200, false);
      if (!v.ok || v.valor === null) {
        return res.status(400).json({ erro: 'limite_voz_dia deve ser inteiro entre 0 e 200.', code: 'INVALID_INPUT' });
      }
      payloadRpc.limite_voz_dia = v.valor;
      camposAlterados += 1;
    }

    if (b.limite_ia_dia !== undefined) {
      const v = validarInteiroFaixa(b.limite_ia_dia, 0, 500, false);
      if (!v.ok || v.valor === null) {
        return res.status(400).json({ erro: 'limite_ia_dia deve ser inteiro entre 0 e 500.', code: 'INVALID_INPUT' });
      }
      payloadRpc.limite_ia_dia = v.valor;
      camposAlterados += 1;
    }

    if (b.link_convite !== undefined) {
      const urlSegura = validarUrlHttpsSegura(b.link_convite);
      if (!urlSegura) {
        return res.status(400).json({ erro: 'link_convite deve ser uma URL HTTPS pública e segura.', code: 'INVALID_URL' });
      }
      payloadRpc.link_convite = urlSegura;
      camposAlterados += 1;
    }

    if (camposAlterados === 0) {
      return res.status(400).json({ erro: 'Informe ao menos um campo de configuração para atualizar.', code: 'INVALID_INPUT' });
    }

    payloadRpc.detalhes_codigo = typeof payloadRpc.ia_pausada === 'boolean'
      ? (payloadRpc.ia_pausada ? 'IA_PAUSADA' : 'IA_LIBERADA')
      : 'CONFIG_ATUALIZADA';

    const resRpc = await executarMutacaoAuditada(db, user.id, 'salvar_config', payloadRpc);
    if (!resRpc.ok) return res.status(resRpc.status).json({ erro: resRpc.erro, code: resRpc.code });
    return res.status(200).json({ ok: true });
  }

  if (acao === 'criar_convite') {
    const check = verificarCamposPermitidos(b, ['acao', 'nome', 'email', 'plataforma', 'status']);
    if (!check.ok) return res.status(400).json({ erro: check.erro, code: check.code });

    const emailTxt = validarTexto(b.email, 5, 160, false);
    if (!emailTxt.ok || !EMAIL_REGEX.test(emailTxt.valor.toLowerCase())) {
      return res.status(400).json({ erro: 'Informe um e-mail válido.', code: 'INVALID_INPUT' });
    }
    const email = emailTxt.valor.toLowerCase();

    let nome = '';
    if (b.nome !== undefined && b.nome !== null) {
      const nomeTxt = validarTexto(b.nome, 0, 120, false);
      if (!nomeTxt.ok) {
        return res.status(400).json({ erro: 'Nome inválido (máximo 120 caracteres).', code: 'INVALID_INPUT' });
      }
      nome = nomeTxt.valor;
    }

    let plataforma = 'android';
    if (b.plataforma !== undefined) {
      if (typeof b.plataforma !== 'string' || !PLATAFORMAS_CONVITE.has(b.plataforma.trim().toLowerCase())) {
        return res.status(400).json({ erro: 'Plataforma inválida.', code: 'INVALID_INPUT' });
      }
      plataforma = b.plataforma.trim().toLowerCase();
    }

    let status = 'aprovado';
    if (b.status !== undefined) {
      if (typeof b.status !== 'string' || !STATUS_CONVITE.has(b.status.trim().toLowerCase())) {
        return res.status(400).json({ erro: 'Status de convite inválido.', code: 'INVALID_INPUT' });
      }
      status = b.status.trim().toLowerCase();
    }

    const resRpc = await executarMutacaoAuditada(db, user.id, 'criar_convite', {
      nome: nome || email.split('@')[0],
      email,
      plataforma,
      status,
    });
    if (!resRpc.ok) return res.status(resRpc.status).json({ erro: resRpc.erro, code: resRpc.code });
    return res.status(200).json({ ok: true, convite_id: resRpc.data.convite_id ?? null });
  }

  if (acao === 'status_convite') {
    const check = verificarCamposPermitidos(b, ['acao', 'id', 'status']);
    if (!check.ok) return res.status(400).json({ erro: check.erro, code: check.code });

    const id = validarUuidEstrito(b.id);
    const status = typeof b.status === 'string' ? b.status.trim().toLowerCase() : '';
    if (!id || !STATUS_CONVITE.has(status)) {
      return res.status(400).json({ erro: 'ID (UUID) e status válidos são obrigatórios.', code: 'INVALID_INPUT' });
    }

    const resRpc = await executarMutacaoAuditada(db, user.id, 'status_convite', {
      id,
      status,
      dono_email: DONO_EMAIL,
    });
    if (!resRpc.ok) {
      if (resRpc.code === 'OWNER_PROTECTED') {
        await registrarAuditoriaAdmin(db, {
          admin_user_id: user.id,
          acao: 'status_convite',
          resultado: 'negado',
          alvo_id: id,
          detalhes_codigo: 'BLOQUEIO_DONO_IMPEDIDO',
        });
      }
      return res.status(resRpc.status).json({ erro: resRpc.erro, code: resRpc.code });
    }
    let emailEnviado = false;
    let emailNaoConfigurado = false;
    if (status === 'aprovado') {
      const { data: conv } = await db
        .from('convites')
        .select('nome, email')
        .eq('id', id)
        .maybeSingle();
      if (conv?.email) {
        const resEmail = await enviarEmailAprovacao({
          para: String(conv.email),
          nome: typeof conv.nome === 'string' ? conv.nome : null,
        });
        emailEnviado = resEmail.ok;
        emailNaoConfigurado = Boolean(resEmail.naoConfigurado);
      }
    }
    return res.status(200).json({ ok: true, emailEnviado, emailNaoConfigurado });
  }

  if (acao === 'enviar_email_aprovacao') {
    const check = verificarCamposPermitidos(b, ['acao', 'ids']);
    if (!check.ok) return res.status(400).json({ erro: check.erro, code: check.code });
    if (!emailConfigurado()) {
      return res.status(200).json({
        ok: false,
        naoConfigurado: true,
        enviados: 0,
        falhas: 0,
        erro: 'Configure a chave gratuita BREVO_API_KEY na Vercel para ativar o envio de e-mails.',
      });
    }
    const idsBrutos = Array.isArray(b.ids) ? b.ids : [];
    const idsValidos = Array.from(
      new Set(
        idsBrutos
          .map((x) => validarUuidEstrito(x))
          .filter((x): x is string => Boolean(x))
      )
    ).slice(0, 50);
    if (idsValidos.length === 0) {
      return res.status(400).json({ erro: 'Selecione pelo menos uma conta aprovada.', code: 'INVALID_INPUT' });
    }
    const { data: lista, error: errLista } = await db
      .from('convites')
      .select('id, nome, email, status')
      .in('id', idsValidos)
      .eq('status', 'aprovado');
    if (errLista) {
      return res.status(503).json({ erro: 'Não foi possível consultar os e-mails selecionados.' });
    }
    let enviados = 0;
    let falhas = 0;
    let detalheErro = '';
    for (const c of (lista || []) as Array<{ id: string; nome?: string | null; email?: string | null }>) {
      if (!c.email) { falhas += 1; continue; }
      const r = await enviarEmailAprovacao({ para: c.email, nome: c.nome ?? null });
      if (r.ok) enviados += 1;
      else {
        falhas += 1;
        if (!detalheErro && r.erro) detalheErro = r.erro;
      }
    }
    return res.status(200).json({ ok: true, enviados, falhas, naoConfigurado: false, ...(detalheErro ? { detalheErro } : {}) });
  }

  if (acao === 'adicionar_admin') {
    const check = verificarCamposPermitidos(b, ['acao', 'email', 'nome']);
    if (!check.ok) return res.status(400).json({ erro: check.erro, code: check.code });
    if (!adminAuth.ehDono) {
      return res.status(403).json({ erro: 'Apenas o dono do Dito pode adicionar administradores.', code: 'OWNER_ONLY' });
    }
    const email = typeof b.email === 'string' ? b.email.trim().toLowerCase().slice(0, 160) : '';
    const nome = typeof b.nome === 'string' ? b.nome.trim().slice(0, 120) : '';
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ erro: 'Informe um e-mail válido.', code: 'INVALID_EMAIL' });
    }
    if (email === DONO_EMAIL) {
      return res.status(400).json({ erro: 'O dono já tem acesso total ao portal.', code: 'OWNER_ALREADY_ADMIN' });
    }
    const { data: salvo, error: errSalvo } = await db
      .from('admin_membros')
      .upsert(
        {
          email,
          nome,
          ativo: true,
          revogado_em: null,
          concedido_por: user.id,
        },
        { onConflict: 'email' }
      )
      .select('id, email, nome, created_at')
      .single();
    if (errSalvo) {
      return res.status(503).json({ erro: 'Não foi possível salvar o administrador. Verifique se a migration 032 foi aplicada.' });
    }
    await registrarAuditoriaAdmin(db, {
      admin_user_id: user.id,
      acao: 'adicionar_admin',
      resultado: 'ok',
      alvo_id: String(salvo?.id || ''),
      detalhes_codigo: 'ADMIN_CONCEDIDO',
    });
    return res.status(200).json({ ok: true, admin: salvo });
  }

  if (acao === 'remover_admin') {
    const check = verificarCamposPermitidos(b, ['acao', 'id']);
    if (!check.ok) return res.status(400).json({ erro: check.erro, code: check.code });
    if (!adminAuth.ehDono) {
      return res.status(403).json({ erro: 'Apenas o dono do Dito pode remover administradores.', code: 'OWNER_ONLY' });
    }
    const id = validarUuidEstrito(b.id);
    if (!id) {
      return res.status(400).json({ erro: 'ID de administrador inválido.', code: 'INVALID_INPUT' });
    }
    const { data: alvo } = await db
      .from('admin_membros')
      .select('id, email')
      .eq('id', id)
      .maybeSingle();
    if (alvo?.email && String(alvo.email).toLowerCase() === DONO_EMAIL) {
      return res.status(403).json({ erro: 'O dono do Dito não pode ser removido.', code: 'OWNER_PROTECTED' });
    }
    const { error: errRem } = await db
      .from('admin_membros')
      .update({ ativo: false, revogado_em: new Date().toISOString() })
      .eq('id', id);
    if (errRem) {
      return res.status(503).json({ erro: 'Não foi possível remover o acesso de administrador.' });
    }
    await registrarAuditoriaAdmin(db, {
      admin_user_id: user.id,
      acao: 'remover_admin',
      resultado: 'ok',
      alvo_id: id,
      detalhes_codigo: 'ADMIN_REVOGADO',
    });
    return res.status(200).json({ ok: true });
  }

  if (acao === 'salvar_convite') {
    const check = verificarCamposPermitidos(b, [
      'acao',
      'id',
      'observacao',
      'flags',
      'plano',
      'limite_voz_dia',
      'limite_ia_dia',
    ]);
    if (!check.ok) return res.status(400).json({ erro: check.erro, code: check.code });

    const id = validarUuidEstrito(b.id);
    if (!id) return res.status(400).json({ erro: 'ID (UUID) obrigatório.', code: 'INVALID_INPUT' });

    let observacao = '';
    if (b.observacao !== undefined && b.observacao !== null) {
      const obsTxt = validarTexto(b.observacao, 0, 400, true);
      if (!obsTxt.ok) {
        return res.status(400).json({ erro: 'Observação inválida (máximo 400 caracteres).', code: 'INVALID_INPUT' });
      }
      observacao = obsTxt.valor;
    }

    let flags: Record<string, boolean> = {};
    if (b.flags !== undefined) {
      const vf = validarFlagsConvite(b.flags);
      if (!vf.ok) {
        return res.status(400).json({ erro: 'Flags inválidas ou fora da lista permitida.', code: 'INVALID_FLAGS' });
      }
      flags = vf.flags;
    }

    let plano = 'teste';
    if (b.plano !== undefined) {
      if (typeof b.plano !== 'string') {
        return res.status(400).json({ erro: 'Plano de convite inválido.', code: 'INVALID_PLAN' });
      }
      const planoNorm = b.plano.trim().toLowerCase();
      if (PLANOS_LEGADO_CONVITE.has(planoNorm)) {
        plano = planoNorm;
      } else if (CODIGO_PLANO_REGEX.test(planoNorm)) {
        const catalogo = await listarCatalogoPlanos(db);
        const planoCatalogo = catalogo[planoNorm];
        if (!planoCatalogo || !planoCatalogo.ativo) {
          return res.status(400).json({
            erro: !planoCatalogo ? 'Plano não encontrado no catálogo.' : 'Plano inativo no catálogo.',
            code: 'INVALID_PLAN',
          });
        }
        plano = planoCatalogo.codigo;
      } else {
        return res.status(400).json({ erro: 'Plano de convite inválido.', code: 'INVALID_PLAN' });
      }
    }

    const limVoz = validarInteiroFaixa(b.limite_voz_dia, 0, 200, true);
    if (!limVoz.ok) {
      return res.status(400).json({ erro: 'limite_voz_dia deve ser inteiro entre 0 e 200 ou vazio.', code: 'INVALID_INPUT' });
    }
    const limIA = validarInteiroFaixa(b.limite_ia_dia, 0, 500, true);
    if (!limIA.ok) {
      return res.status(400).json({ erro: 'limite_ia_dia deve ser inteiro entre 0 e 500 ou vazio.', code: 'INVALID_INPUT' });
    }

    const resRpc = await executarMutacaoAuditada(db, user.id, 'salvar_convite', {
      id,
      observacao,
      flags,
      plano,
      limite_voz_dia: limVoz.valor,
      limite_ia_dia: limIA.valor,
    });
    if (!resRpc.ok) return res.status(resRpc.status).json({ erro: resRpc.erro, code: resRpc.code });
    return res.status(200).json({ ok: true });
  }

  if (acao === 'apagar_convite') {
    const check = verificarCamposPermitidos(b, ['acao', 'id']);
    if (!check.ok) return res.status(400).json({ erro: check.erro, code: check.code });

    const id = validarUuidEstrito(b.id);
    if (!id) return res.status(400).json({ erro: 'ID (UUID) obrigatório.', code: 'INVALID_INPUT' });

    const resRpc = await executarMutacaoAuditada(db, user.id, 'apagar_convite', {
      id,
      dono_email: DONO_EMAIL,
    });
    if (!resRpc.ok) {
      if (resRpc.code === 'OWNER_PROTECTED') {
        await registrarAuditoriaAdmin(db, {
          admin_user_id: user.id,
          acao: 'apagar_convite',
          resultado: 'negado',
          alvo_id: id,
          detalhes_codigo: 'REMOCAO_DONO_IMPEDIDA',
        });
      }
      return res.status(resRpc.status).json({ erro: resRpc.erro, code: resRpc.code });
    }
    return res.status(200).json({ ok: true });
  }

  if (acao === 'resolver_erro') {
    const check = verificarCamposPermitidos(b, ['acao', 'id', 'resolvido']);
    if (!check.ok) return res.status(400).json({ erro: check.erro, code: check.code });

    const id = validarUuidEstrito(b.id);
    if (!id || typeof b.resolvido !== 'boolean') {
      return res.status(400).json({ erro: 'Informe id (UUID) e resolvido (booleano).', code: 'INVALID_INPUT' });
    }
    const resRpc = await executarMutacaoAuditada(db, user.id, 'resolver_erro', { id, resolvido: b.resolvido });
    if (!resRpc.ok) return res.status(resRpc.status).json({ erro: resRpc.erro, code: resRpc.code });
    return res.status(200).json({ ok: true });
  }

  if (acao === 'ler_feedback') {
    const check = verificarCamposPermitidos(b, ['acao', 'id', 'lido']);
    if (!check.ok) return res.status(400).json({ erro: check.erro, code: check.code });

    const id = validarUuidEstrito(b.id);
    if (!id || typeof b.lido !== 'boolean') {
      return res.status(400).json({ erro: 'Informe id (UUID) e lido (booleano).', code: 'INVALID_INPUT' });
    }
    const resRpc = await executarMutacaoAuditada(db, user.id, 'ler_feedback', { id, lido: b.lido });
    if (!resRpc.ok) return res.status(resRpc.status).json({ erro: resRpc.erro, code: resRpc.code });
    return res.status(200).json({ ok: true });
  }

  if (acao === 'notificar') {
    const check = verificarCamposPermitidos(b, [
      'acao',
      'titulo',
      'mensagem',
      'destino',
      'destino_user_id',
      'request_id',
    ]);
    if (!check.ok) return res.status(400).json({ erro: check.erro, code: check.code });

    const headerKey = obterHeader(req, 'idempotency-key');
    const bodyKey = typeof b.request_id === 'string' ? b.request_id.trim() : '';
    if (b.request_id !== undefined && typeof b.request_id !== 'string') {
      return res.status(400).json({ erro: 'request_id inválido.', code: 'INVALID_REQUEST_ID' });
    }
    if (headerKey && bodyKey && headerKey !== bodyKey) {
      return res.status(400).json({ erro: 'request_id conflitante entre cabeçalho e corpo.', code: 'INVALID_REQUEST_ID' });
    }
    const requestId = bodyKey || headerKey;
    if (!requestId || !REQUEST_ID_REGEX.test(requestId)) {
      return res.status(400).json({
        erro: 'request_id obrigatório (8 a 128 caracteres alfanuméricos, _ ou -).',
        code: 'INVALID_REQUEST_ID',
      });
    }

    let titulo = 'Dito';
    if (b.titulo !== undefined && b.titulo !== null) {
      const vt = validarTexto(b.titulo, 1, 80, false);
      if (!vt.ok) {
        return res.status(400).json({ erro: 'Título inválido (1 a 80 caracteres).', code: 'INVALID_INPUT' });
      }
      titulo = vt.valor;
    }

    const vm = validarTexto(b.mensagem, 1, 400, true);
    if (!vm.ok) {
      return res.status(400).json({ erro: 'Escreva uma mensagem válida (1 a 400 caracteres).', code: 'INVALID_INPUT' });
    }
    const mensagem = vm.valor;

    let destinoRaw = 'todos';
    if (b.destino !== undefined && b.destino !== null) {
      const vd = validarTexto(b.destino, 1, 160, false);
      if (!vd.ok) {
        return res.status(400).json({ erro: 'Destino inválido.', code: 'INVALID_INPUT' });
      }
      destinoRaw = vd.valor.toLowerCase();
    }

    let destinoUserIdInput = '';
    if (b.destino_user_id !== undefined && b.destino_user_id !== null && b.destino_user_id !== '') {
      const uidVal = validarUuidEstrito(b.destino_user_id);
      if (!uidVal) {
        return res.status(400).json({ erro: 'Identificador do destinatário (UUID) inválido.', code: 'INVALID_INPUT' });
      }
      destinoUserIdInput = uidVal;
    }

    if (destinoUserIdInput && b.destino !== undefined && destinoRaw === 'todos') {
      return res.status(400).json({
        erro: 'Conflito entre destino global (todos) e destino_user_id individual.',
        code: 'INVALID_TARGET',
      });
    }

    const ehGlobal = !destinoUserIdInput && destinoRaw === 'todos';
    if (!ehGlobal && !destinoUserIdInput && !EMAIL_REGEX.test(destinoRaw)) {
      return res.status(400).json({ erro: 'Destino deve ser "todos" ou um e-mail válido.', code: 'INVALID_TARGET' });
    }

    // A4: Validação de elegibilidade requer auth.admin.getUserById real (fail-closed, sem fallback permissivo).
    if (!db?.auth?.admin?.getUserById) {
      return res.status(503).json({
        erro: 'Serviço de validação de elegibilidade indisponível. Envio bloqueado.',
        code: 'ELIGIBILITY_UNAVAILABLE',
      });
    }

    if (typeof db?.rpc !== 'function') {
      return res.status(503).json({
        erro: 'Mecanismo durável de idempotência e auditoria indisponível. Nenhuma notificação foi enviada.',
        code: 'AUDIT_REQUIRED',
      });
    }

    let filtroUserId: string | null = null;
    let destinoEfetivo = destinoRaw || 'todos';

    if (!ehGlobal) {
      if (destinoUserIdInput) {
        try {
          const { data: uAlvo, error: uErr } = await db.auth.admin.getUserById(destinoUserIdInput);
          if (uErr) {
            return res.status(503).json({ erro: 'Não foi possível validar o destinatário.', code: 'TARGET_LOOKUP_FAILED' });
          }
          if (!uAlvo?.user?.id) {
            return res.status(404).json({ erro: 'Destinatário não encontrado.' });
          }
          filtroUserId = uAlvo.user.id;
          destinoEfetivo = (uAlvo.user.email || destinoRaw || uAlvo.user.id).trim().toLowerCase();
        } catch {
          return res.status(503).json({ erro: 'Não foi possível validar o destinatário.', code: 'TARGET_LOOKUP_FAILED' });
        }
      } else {
        const usuariosRes = await listarUsuariosPaginado(db);
        if (!usuariosRes.ok) {
          return res.status(503).json({ erro: usuariosRes.erro, code: 'ADMIN_USERS_UNAVAILABLE' });
        }
        const achado = usuariosRes.usuarios.find((x) => x.email === destinoRaw);
        if (!achado) {
          return res.status(404).json({ erro: 'Destinatário não encontrado.' });
        }
        filtroUserId = achado.id;
        destinoEfetivo = achado.email;
      }
    }

    const alvoAudit = filtroUserId || 'todos';
    const fingerprint = calcularFingerprintNotificar({
      titulo,
      mensagem,
      ehGlobal,
      alvo: alvoAudit,
    });

    // M3 + A1: Reserva atômica de idempotência + intenção durável na auditoria ANTES de qualquer despacho.
    let inicioData: Record<string, unknown> | null = null;
    try {
      const { data: ini, error: iniErr } = await db.rpc('admin_notificar_iniciar', {
        p_admin_user_id: user.id,
        p_request_id: requestId,
        p_payload_fingerprint: fingerprint,
        p_alvo_id: alvoAudit,
        p_detalhes_codigo: ehGlobal ? 'AVISO_GLOBAL_INTENT' : 'AVISO_INDIVIDUAL_INTENT',
      });
      if (iniErr || !ini || typeof ini !== 'object') {
        return res.status(503).json({
          erro: 'Falha ao registrar intenção e trava de idempotência na auditoria. Nenhuma notificação foi enviada.',
          code: 'AUDIT_REQUIRED',
        });
      }
      inicioData = ini as Record<string, unknown>;
    } catch {
      return res.status(503).json({
        erro: 'Falha ao registrar intenção e trava de idempotência na auditoria. Nenhuma notificação foi enviada.',
        code: 'AUDIT_REQUIRED',
      });
    }

    const statusInicio = String(inicioData.status || '');
    if (statusInicio === 'conflito') {
      return res.status(409).json({
        ok: false,
        code: 'IDEMPOTENCY_CONFLICT',
        request_id: requestId,
        erro: 'Este request_id já foi usado para outra notificação com conteúdo ou destinatário diferente.',
      });
    }
    if (statusInicio === 'em_andamento') {
      return res.status(409).json({
        ok: false,
        code: 'REQUEST_IN_PROGRESS',
        request_id: requestId,
        erro: 'Esta notificação ainda está em processamento ou com estado final incerto. Para evitar envio duplicado, o despacho não foi repetido.',
      });
    }
    if (statusInicio === 'replay') {
      const httpAnterior = Number(inicioData.http_status);
      const statusReplay = Number.isInteger(httpAnterior) && httpAnterior >= 200 && httpAnterior <= 599 ? httpAnterior : 200;
      const resumoAnterior = ehObjetoPlano(inicioData.resposta_resumo) ? inicioData.resposta_resumo : {};
      return res.status(statusReplay).json({
        ...resumoAnterior,
        idempotente: true,
        request_id: requestId,
      });
    }
    if (statusInicio !== 'iniciado') {
      return res.status(503).json({
        erro: 'Resposta inesperada do controle de idempotência. Nenhuma notificação foi enviada.',
        code: 'AUDIT_REQUIRED',
      });
    }

    const subsRes = filtroUserId
      ? await db.from('push_subscriptions').select('id, user_id, endpoint, p256dh, auth').eq('user_id', filtroUserId)
      : await db.from('push_subscriptions').select('id, user_id, endpoint, p256dh, auth');

    if (subsRes?.error) {
      const resumoErro = {
        ok: false,
        parcial: false,
        aparelhos: 0,
        enviados: 0,
        falhas: 0,
        aviso_salvo: false,
        code: 'SUBSCRIPTIONS_UNAVAILABLE',
        erro: 'Não foi possível consultar os dispositivos de notificação.',
      };
      await db.rpc('admin_notificar_finalizar', {
        p_admin_user_id: user.id,
        p_request_id: requestId,
        p_estado: 'erro',
        p_http_status: 503,
        p_resposta_resumo: resumoErro,
        p_alvo_id: alvoAudit,
        p_resultado_audit: 'erro',
        p_detalhes_codigo: 'SUBSCRIPTIONS_UNAVAILABLE',
      }).catch(() => undefined);
      return res.status(503).json({ ...resumoErro, request_id: requestId });
    }

    const subsBrutas = Array.isArray(subsRes?.data) ? subsRes.data : [];

    // A4: Deduplicação de inscrições por (user_id, endpoint) para evitar disparos repetidos.
    const vistos = new Set<string>();
    const subsDedup: Array<{ id?: string; user_id: string; endpoint: string; p256dh?: string; auth?: string }> = [];
    for (const s of subsBrutas) {
      const uid = typeof s?.user_id === 'string' ? s.user_id.trim() : '';
      const ep = String(s?.endpoint || '').trim();
      if (!uid || !ep) continue;
      if (!ehGlobal && (!filtroUserId || uid !== filtroUserId)) continue;
      const chave = `${uid}|${ep}`;
      if (vistos.has(chave)) continue;
      vistos.add(chave);
      subsDedup.push({ id: s.id, user_id: uid, endpoint: ep, p256dh: s.p256dh, auth: s.auth });
    }

    if (process.env.VAPID_PRIVATE_KEY) {
      webpushImpl.setVapidDetails(
        'mailto:oi@dito.app',
        process.env.VAPID_PUBLIC_KEY || process.env.VITE_VAPID_PUBLIC_KEY || '',
        process.env.VAPID_PRIVATE_KEY
      );
    }

    let enviados = 0;
    let falhas = 0;
    const tagAdmin = `admin-${Date.now()}`;
    const sentAt = Date.now();

    const elegibilidadeCache = new Map<string, boolean>();
    const contaPodeReceber = async (uidAlvo: string): Promise<boolean> => {
      if (!uidAlvo) return false;
      if (elegibilidadeCache.has(uidAlvo)) return elegibilidadeCache.get(uidAlvo) === true;
      try {
        const resEleg = await verificarContaElegivelPorUserId(db, uidAlvo);
        elegibilidadeCache.set(uidAlvo, resEleg.ok);
        return resEleg.ok;
      } catch {
        elegibilidadeCache.set(uidAlvo, false);
        return false;
      }
    };

    for (const s of subsDedup) {
      const vEp = validarEndpointPushSeguro(s.endpoint);
      if (!vEp.valido) continue;
      if (!(await contaPodeReceber(s.user_id))) continue;

      if (vEp.tipo === 'ntfy') {
        if (await enviarNtfyGenerico(s.endpoint, fetchImpl)) enviados += 1;
        else falhas += 1;
        continue;
      }
      if (vEp.tipo === 'desktop') {
        const { error: errDesk } = await db.from('desktop_queue').insert({
          user_id: s.user_id,
          endpoint: s.endpoint,
          title: titulo,
          body: mensagem,
        });
        if (errDesk) falhas += 1;
        else enviados += 1;
        continue;
      }
      if (!process.env.VAPID_PRIVATE_KEY) continue;
      const payloadObj = ehGlobal
        ? criarPayloadPushGlobal({ title: titulo, body: mensagem, url: '/', tag: tagAdmin, fixa: true, sentAt })
        : criarPayloadPushIndividual({ uid: s.user_id, title: titulo, body: mensagem, url: '/', tag: tagAdmin, fixa: true, sentAt });
      try {
        await webpushImpl.sendNotification(
          { endpoint: s.endpoint, keys: { p256dh: s.p256dh || '', auth: s.auth || '' } },
          JSON.stringify(payloadObj),
        );
        enviados += 1;
      } catch (e) {
        falhas += 1;
        const code = (e as { statusCode?: number }).statusCode;
        if ((code === 404 || code === 410) && s.id) {
          await db.from('push_subscriptions').delete().eq('id', s.id).eq('user_id', s.user_id);
        }
      }
    }

    // A2: Persistir avisos_globais verificando erro real; fallback legado somente em coluna destino_user_id ausente + modo legado autorizado.
    let erroPersistencia = false;
    const { error: errAviso } = await db.from('avisos_globais').insert({
      titulo,
      mensagem,
      destino: destinoEfetivo,
      destino_user_id: ehGlobal ? null : filtroUserId,
      aparelhos_enviados: enviados,
    });
    if (errAviso) {
      const modoLegadoAutorizado = process.env.DITO_AVISOS_LEGADO_SEM_DESTINO_UID === '1';
      const titularidadeConfirmada = ehGlobal || Boolean(filtroUserId);
      if (modoLegadoAutorizado && titularidadeConfirmada && ehErroColunaDestinoUserIdAusente(errAviso)) {
        const { error: errLegado } = await db.from('avisos_globais').insert({
          titulo,
          mensagem,
          destino: destinoEfetivo,
          aparelhos_enviados: enviados,
        });
        if (errLegado) erroPersistencia = true;
      } else {
        erroPersistencia = true;
      }
    }

    const houveFalha = erroPersistencia || falhas > 0;
    const estadoFinal = !houveFalha ? 'concluido' : enviados > 0 ? 'parcial' : 'erro';
    const httpStatusFinal = houveFalha ? 502 : 200;
    const detalheFinal = erroPersistencia
      ? 'AVISO_PERSISTENCIA_ERRO'
      : falhas > 0
        ? enviados > 0
          ? (ehGlobal ? 'AVISO_GLOBAL_PARCIAL' : 'AVISO_INDIVIDUAL_PARCIAL')
          : (ehGlobal ? 'AVISO_GLOBAL_ERRO' : 'AVISO_INDIVIDUAL_ERRO')
        : (ehGlobal ? 'AVISO_GLOBAL' : 'AVISO_INDIVIDUAL');

    const respostaResumo: Record<string, unknown> = houveFalha
      ? {
          ok: false,
          parcial: enviados > 0,
          aparelhos: subsDedup.length,
          enviados,
          falhas,
          aviso_salvo: !erroPersistencia,
          code: erroPersistencia ? 'AVISO_PERSIST_FAILED' : (enviados > 0 ? 'DISPATCH_PARTIAL' : 'DISPATCH_FAILED'),
          erro: 'Notificação concluída com falha ou entrega parcial. Canais externos já disparados não são revertidos automaticamente.',
        }
      : {
          ok: true,
          aparelhos: subsDedup.length,
          enviados,
          falhas: 0,
        };

    let auditFinalOk = false;
    try {
      const { data: finData, error: finErr } = await db.rpc('admin_notificar_finalizar', {
        p_admin_user_id: user.id,
        p_request_id: requestId,
        p_estado: estadoFinal,
        p_http_status: httpStatusFinal,
        p_resposta_resumo: respostaResumo,
        p_alvo_id: alvoAudit,
        p_resultado_audit: houveFalha ? 'erro' : 'ok',
        p_detalhes_codigo: detalheFinal,
      });
      auditFinalOk = !finErr && Boolean(finData && typeof finData === 'object' && (finData as { ok?: unknown }).ok === true);
    } catch {
      auditFinalOk = false;
    }

    if (!auditFinalOk) {
      return res.status(503).json({
        ok: false,
        parcial: enviados > 0,
        incerto: true,
        aparelhos: subsDedup.length,
        enviados,
        falhas,
        aviso_salvo: !erroPersistencia,
        auditoria_final: false,
        request_id: requestId,
        code: 'AUDIT_FINAL_FAILURE',
        erro: 'Despacho executado, mas falhou ao gravar o resultado final na auditoria. O request_id permanece travado para evitar reenvio duplicado.',
      });
    }

    return res.status(httpStatusFinal).json({
      ...respostaResumo,
      idempotente: false,
      request_id: requestId,
    });
  }

  if (acao === 'salvar_plano') {
    const check = verificarCamposPermitidos(b, [
      'acao',
      'codigo',
      'nome',
      'familia',
      'modalidade_cobranca',
      'duracao_dias',
      'plataformas',
      'preco_centavos',
      'moeda',
      'ativo',
      'ordem',
      'ferramentas',
    ]);
    if (!check.ok) return res.status(400).json({ erro: check.erro, code: check.code });

    const codigo = typeof b.codigo === 'string' ? b.codigo.trim().toLowerCase() : '';
    const nomeRes = validarTexto(b.nome, 1, 80, false);
    const modalidadeRaw = b.modalidade_cobranca === undefined ? 'mensal' : (typeof b.modalidade_cobranca === 'string' ? b.modalidade_cobranca.trim().toLowerCase() : '');

    if (!CODIGO_PLANO_REGEX.test(codigo) || !nomeRes.ok || !MODALIDADES_PLANO.has(modalidadeRaw as ModalidadeCobranca)) {
      return res.status(400).json({ erro: 'Informe código válido (letras minúsculas, números e _), nome e modalidade.', code: 'INVALID_INPUT' });
    }
    const modalidade = modalidadeRaw as ModalidadeCobranca;

    let familia = 'personalizado';
    if (b.familia !== undefined && b.familia !== null && b.familia !== '') {
      if (typeof b.familia !== 'string' || !SLUG_SIMPLES_REGEX.test(b.familia.trim().toLowerCase())) {
        return res.status(400).json({ erro: 'Família do plano inválida.', code: 'INVALID_INPUT' });
      }
      familia = b.familia.trim().toLowerCase();
    }

    let plataformas: PlataformaDito[] = ['web', 'pwa'];
    if (b.plataformas !== undefined) {
      if (!Array.isArray(b.plataformas) || b.plataformas.length === 0) {
        return res.status(400).json({ erro: 'Selecione pelo menos uma plataforma suportada.', code: 'INVALID_INPUT' });
      }
      const unicas = new Set<PlataformaDito>();
      for (const p of b.plataformas) {
        if (typeof p !== 'string' || !PLATAFORMAS_PLANO.has(p.trim().toLowerCase() as PlataformaDito)) {
          return res.status(400).json({ erro: 'Lista de plataformas contém valor inválido.', code: 'INVALID_INPUT' });
        }
        unicas.add(p.trim().toLowerCase() as PlataformaDito);
      }
      plataformas = Array.from(unicas);
    }

    const duracaoRes = validarInteiroFaixa(b.duracao_dias, 1, 3650, true);
    if (!duracaoRes.ok) {
      return res.status(400).json({ erro: 'duracao_dias deve ser inteiro entre 1 e 3650 ou vazio.', code: 'INVALID_INPUT' });
    }

    const precoRes = validarInteiroFaixa(b.preco_centavos, 0, 100000000, true);
    if (!precoRes.ok) {
      return res.status(400).json({ erro: 'preco_centavos deve ser inteiro entre 0 e 100000000 ou vazio.', code: 'INVALID_INPUT' });
    }

    let moeda: string | null = null;
    if (b.moeda !== undefined && b.moeda !== null && b.moeda !== '') {
      if (typeof b.moeda !== 'string' || !MOEDA_REGEX.test(b.moeda.trim().toUpperCase())) {
        return res.status(400).json({ erro: 'Moeda inválida (use código de 3 a 8 letras, ex.: BRL).', code: 'INVALID_INPUT' });
      }
      moeda = b.moeda.trim().toUpperCase();
    }

    let ativo = true;
    if (b.ativo !== undefined) {
      if (typeof b.ativo !== 'boolean') {
        return res.status(400).json({ erro: 'ativo deve ser booleano.', code: 'INVALID_INPUT' });
      }
      ativo = b.ativo;
    }

    let ordem = 100;
    if (b.ordem !== undefined) {
      const ordemRes = validarInteiroFaixa(b.ordem, 1, 999, false);
      if (!ordemRes.ok || ordemRes.valor === null) {
        return res.status(400).json({ erro: 'ordem deve ser inteiro entre 1 e 999.', code: 'INVALID_INPUT' });
      }
      ordem = ordemRes.valor;
    }

    const ferramentasPadraoJson: Record<string, { habilitada: boolean; visivel: boolean }> = {};
    const limitesRows: Array<Record<string, unknown>> = [];

    if (b.ferramentas !== undefined) {
      if (!ehObjetoPlano(b.ferramentas)) {
        return res.status(400).json({ erro: 'ferramentas deve ser um objeto válido.', code: 'INVALID_INPUT' });
      }
      for (const [ferrKey, confRaw] of Object.entries(b.ferramentas)) {
        const ferr = ferrKey.trim().toLowerCase();
        if (!SLUG_SIMPLES_REGEX.test(ferr) || !ehObjetoPlano(confRaw)) {
          return res.status(400).json({ erro: 'Configuração de ferramenta inválida.', code: 'INVALID_INPUT' });
        }
        const checkFerr = verificarCamposPermitidos(confRaw, [
          'habilitada',
          'visivel',
          'quantidade',
          'unidade',
          'periodoRenovacao',
          'periodo_renovacao',
          'ilimitado',
        ]);
        if (!checkFerr.ok) return res.status(400).json({ erro: checkFerr.erro, code: checkFerr.code });

        let habilitada = true;
        if (confRaw.habilitada !== undefined) {
          if (typeof confRaw.habilitada !== 'boolean') {
            return res.status(400).json({ erro: 'habilitada deve ser booleano.', code: 'INVALID_INPUT' });
          }
          habilitada = confRaw.habilitada;
        }

        let visivel = true;
        if (confRaw.visivel !== undefined) {
          if (typeof confRaw.visivel !== 'boolean') {
            return res.status(400).json({ erro: 'visivel deve ser booleano.', code: 'INVALID_INPUT' });
          }
          visivel = confRaw.visivel;
        }

        let ilimitado = false;
        if (confRaw.ilimitado !== undefined) {
          if (typeof confRaw.ilimitado !== 'boolean') {
            return res.status(400).json({ erro: 'ilimitado deve ser booleano.', code: 'INVALID_INPUT' });
          }
          ilimitado = confRaw.ilimitado;
        }

        let quantidade: number | null = null;
        if (!ilimitado) {
          const qtdRes = validarInteiroFaixa(confRaw.quantidade, 0, 100000, true);
          if (!qtdRes.ok) {
            return res.status(400).json({ erro: 'quantidade da ferramenta deve ser inteiro entre 0 e 100000 ou vazio.', code: 'INVALID_INPUT' });
          }
          quantidade = qtdRes.valor;
        }

        let unidade = 'requisicoes';
        if (confRaw.unidade !== undefined && confRaw.unidade !== null && confRaw.unidade !== '') {
          const unRes = validarTexto(confRaw.unidade, 1, 30, false);
          if (!unRes.ok) {
            return res.status(400).json({ erro: 'unidade da ferramenta inválida.', code: 'INVALID_INPUT' });
          }
          unidade = unRes.valor;
        }

        const perCampo = confRaw.periodoRenovacao ?? confRaw.periodo_renovacao;
        let periodo_renovacao: PeriodoRenovacao = 'diario';
        if (perCampo !== undefined && perCampo !== null && perCampo !== '') {
          if (typeof perCampo !== 'string' || !PERIODOS_RENOVACAO.has(perCampo.trim().toLowerCase() as PeriodoRenovacao)) {
            return res.status(400).json({ erro: 'periodo_renovacao inválido.', code: 'INVALID_INPUT' });
          }
          periodo_renovacao = perCampo.trim().toLowerCase() as PeriodoRenovacao;
        }

        ferramentasPadraoJson[ferr] = { habilitada, visivel };
        limitesRows.push({
          plano_codigo: codigo,
          ferramenta: ferr,
          habilitada,
          visivel,
          quantidade,
          unidade,
          periodo_renovacao,
          ilimitado,
        });
      }
    }

    // A1 + A2 + A3: Plano + limites padrão + auditoria em uma única transação atômica.
    const resRpc = await executarMutacaoAuditada(db, user.id, 'salvar_plano', {
      plano: {
        codigo,
        familia,
        nome: nomeRes.valor,
        modalidade_cobranca: modalidade,
        duracao_dias: duracaoRes.valor,
        plataformas,
        ferramentas_padrao: ferramentasPadraoJson,
        preco_centavos: precoRes.valor,
        moeda,
        ativo,
        ordem,
      },
      limites: limitesRows,
    });
    if (!resRpc.ok) return res.status(resRpc.status).json({ erro: resRpc.erro, code: resRpc.code });
    return res.status(200).json({ ok: true, codigo });
  }

  if (acao === 'salvar_assinatura_conta') {
    const check = verificarCamposPermitidos(b, [
      'acao',
      'user_id',
      'plano_codigo',
      'tipo',
      'motivo',
      'vigencia_fim',
      'restricoes_comerciais_ativas',
    ]);
    if (!check.ok) return res.status(400).json({ erro: check.erro, code: check.code });

    const targetUserId = validarUuidEstrito(b.user_id);
    const planoCodigo = typeof b.plano_codigo === 'string' ? b.plano_codigo.trim().toLowerCase() : '';
    const tipo = b.tipo === undefined ? 'plano' : (typeof b.tipo === 'string' ? b.tipo.trim().toLowerCase() : '');

    if (!targetUserId || !CODIGO_PLANO_REGEX.test(planoCodigo)) {
      return res.status(400).json({ erro: 'Selecione uma conta (UUID) e um plano válidos.', code: 'INVALID_INPUT' });
    }
    if (!TIPOS_ASSINATURA.has(tipo)) {
      return res.status(400).json({ erro: 'Tipo de assinatura inválido.', code: 'INVALID_TYPE' });
    }

    let motivo: string | null = null;
    if (b.motivo !== undefined && b.motivo !== null && b.motivo !== '') {
      const vm = validarTexto(b.motivo, 1, 200, false);
      if (!vm.ok) {
        return res.status(400).json({ erro: 'Motivo inválido (máximo 200 caracteres).', code: 'INVALID_INPUT' });
      }
      motivo = vm.valor;
    }

    let restricoesComerciais = false;
    if (b.restricoes_comerciais_ativas !== undefined) {
      if (typeof b.restricoes_comerciais_ativas !== 'boolean') {
        return res.status(400).json({ erro: 'restricoes_comerciais_ativas deve ser booleano.', code: 'INVALID_INPUT' });
      }
      restricoesComerciais = b.restricoes_comerciais_ativas;
    }

    let vigenciaFimValidada: string | null = null;
    if (b.vigencia_fim !== undefined && b.vigencia_fim !== null && b.vigencia_fim !== '') {
      const iso = validarDataIsoReal(b.vigencia_fim);
      if (!iso) {
        return res.status(400).json({ erro: 'vigencia_fim deve ser uma data ISO válida e real.', code: 'INVALID_DATE' });
      }
      vigenciaFimValidada = iso;
    }

    const ehCortesia = tipo === 'cortesia_permanente' || tipo === 'cortesia_temporaria' || tipo === 'proprietario_app';
    const permanente = tipo === 'cortesia_permanente' || tipo === 'proprietario_app';

    if (ehCortesia && !permanente && !vigenciaFimValidada) {
      return res.status(400).json({ erro: 'Informe a data de término para cortesia temporária.', code: 'INVALID_DATE' });
    }
    if (permanente && vigenciaFimValidada) {
      return res.status(400).json({ erro: 'Cortesia permanente ou proprietário não pode ter vigencia_fim.', code: 'INVALID_DATE' });
    }

    const agora = new Date();
    if (vigenciaFimValidada && Date.parse(vigenciaFimValidada) <= agora.getTime()) {
      return res.status(400).json({ erro: 'vigencia_fim deve ser posterior ao início da vigência.', code: 'INVALID_DATE' });
    }

    const catalogo = await listarCatalogoPlanos(db);
    const plano = catalogo[planoCodigo];
    if (!plano || !plano.ativo) {
      return res.status(400).json({
        erro: !plano ? 'Plano não encontrado no catálogo.' : 'Plano inativo no catálogo.',
        code: 'INVALID_PLAN',
      });
    }

    let vigenciaFim: string | null = null;
    if (ehCortesia) {
      vigenciaFim = permanente ? null : vigenciaFimValidada;
    } else {
      vigenciaFim = vigenciaFimValidada;
      if (!vigenciaFim && plano.duracaoDias) {
        vigenciaFim = new Date(agora.getTime() + plano.duracaoDias * 86400000).toISOString();
      }
    }

    const origem = ehCortesia
      ? (tipo === 'proprietario_app'
        ? 'proprietario_app'
        : permanente
          ? 'cortesia_permanente'
          : 'cortesia_temporaria')
      : (plano.modalidadeCobranca === 'trial' ? 'trial' : 'assinatura_futura');

    const modalidadeCobranca = ehCortesia
      ? 'cortesia'
      : (plano.modalidadeCobranca === 'personalizado' ? 'mensal' : plano.modalidadeCobranca);

    const resRpc = await executarMutacaoAuditada(db, user.id, 'salvar_assinatura_conta', {
      user_id: targetUserId,
      plano_codigo: plano.codigo,
      modalidade_cobranca: modalidadeCobranca,
      origem,
      status: 'ativa',
      cortesia: ehCortesia,
      cortesia_permanente: ehCortesia ? permanente : false,
      cortesia_motivo: ehCortesia
        ? (motivo || (tipo === 'proprietario_app' ? 'Acesso completo do proprietário no app (usuário comum)' : null))
        : null,
      vigencia_inicio: agora.toISOString(),
      vigencia_fim: vigenciaFim,
      restricoes_comerciais_ativas: restricoesComerciais,
      concede_admin: false,
      detalhes_codigo: `${tipo.toUpperCase()}_${planoCodigo.toUpperCase()}`,
    });
    if (!resRpc.ok) return res.status(resRpc.status).json({ erro: resRpc.erro, code: resRpc.code });
    return res.status(200).json({ ok: true, assinatura: resRpc.data.assinatura ?? null });
  }

  if (acao === 'salvar_excecao_ferramenta') {
    const check = verificarCamposPermitidos(b, [
      'acao',
      'user_id',
      'ferramenta',
      'habilitada',
      'visivel',
      'quantidade',
      'unidade',
      'periodo_renovacao',
      'ilimitado',
      'motivo',
    ]);
    if (!check.ok) return res.status(400).json({ erro: check.erro, code: check.code });

    const targetUserId = validarUuidEstrito(b.user_id);
    const ferramenta = typeof b.ferramenta === 'string' ? b.ferramenta.trim().toLowerCase() : '';
    if (!targetUserId || !SLUG_SIMPLES_REGEX.test(ferramenta)) {
      return res.status(400).json({ erro: 'Informe conta (UUID) e ferramenta válidas.', code: 'INVALID_INPUT' });
    }

    let habilitada: boolean | null = null;
    if (b.habilitada !== undefined && b.habilitada !== null) {
      if (typeof b.habilitada !== 'boolean') {
        return res.status(400).json({ erro: 'habilitada deve ser booleano ou null.', code: 'INVALID_INPUT' });
      }
      habilitada = b.habilitada;
    }

    let visivel: boolean | null = null;
    if (b.visivel !== undefined && b.visivel !== null) {
      if (typeof b.visivel !== 'boolean') {
        return res.status(400).json({ erro: 'visivel deve ser booleano ou null.', code: 'INVALID_INPUT' });
      }
      visivel = b.visivel;
    }

    let ilimitado: boolean | null = null;
    if (b.ilimitado !== undefined && b.ilimitado !== null) {
      if (typeof b.ilimitado !== 'boolean') {
        return res.status(400).json({ erro: 'ilimitado deve ser booleano ou null.', code: 'INVALID_INPUT' });
      }
      ilimitado = b.ilimitado;
    }

    let quantidade: number | null = null;
    if (ilimitado !== true) {
      const qtdRes = validarInteiroFaixa(b.quantidade, 0, 100000, true);
      if (!qtdRes.ok) {
        return res.status(400).json({ erro: 'quantidade deve ser inteiro entre 0 e 100000 ou vazio.', code: 'INVALID_INPUT' });
      }
      quantidade = qtdRes.valor;
    }

    let periodo_renovacao: PeriodoRenovacao | null = null;
    if (b.periodo_renovacao !== undefined && b.periodo_renovacao !== null && b.periodo_renovacao !== '') {
      if (typeof b.periodo_renovacao !== 'string' || !PERIODOS_RENOVACAO.has(b.periodo_renovacao.trim().toLowerCase() as PeriodoRenovacao)) {
        return res.status(400).json({ erro: 'periodo_renovacao inválido.', code: 'INVALID_INPUT' });
      }
      periodo_renovacao = b.periodo_renovacao.trim().toLowerCase() as PeriodoRenovacao;
    }

    let unidade: string | null = null;
    if (b.unidade !== undefined && b.unidade !== null && b.unidade !== '') {
      const unRes = validarTexto(b.unidade, 1, 30, false);
      if (!unRes.ok) {
        return res.status(400).json({ erro: 'unidade inválida.', code: 'INVALID_INPUT' });
      }
      unidade = unRes.valor;
    }

    let motivo: string | null = null;
    if (b.motivo !== undefined && b.motivo !== null && b.motivo !== '') {
      const motRes = validarTexto(b.motivo, 1, 200, false);
      if (!motRes.ok) {
        return res.status(400).json({ erro: 'motivo inválido (máximo 200 caracteres).', code: 'INVALID_INPUT' });
      }
      motivo = motRes.valor;
    }

    const resRpc = await executarMutacaoAuditada(db, user.id, 'salvar_excecao_ferramenta', {
      user_id: targetUserId,
      ferramenta,
      habilitada,
      visivel,
      quantidade,
      unidade,
      periodo_renovacao,
      ilimitado,
      motivo,
    });
    if (!resRpc.ok) return res.status(resRpc.status).json({ erro: resRpc.erro, code: resRpc.code });
    return res.status(200).json({ ok: true });
  }

  if (acao === 'restaurar_padrao_ferramenta') {
    const check = verificarCamposPermitidos(b, ['acao', 'user_id', 'ferramenta']);
    if (!check.ok) return res.status(400).json({ erro: check.erro, code: check.code });

    const targetUserId = validarUuidEstrito(b.user_id);
    const ferramenta = typeof b.ferramenta === 'string' ? b.ferramenta.trim().toLowerCase() : '';
    if (!targetUserId || !SLUG_SIMPLES_REGEX.test(ferramenta)) {
      return res.status(400).json({ erro: 'Informe conta (UUID) e ferramenta válidas.', code: 'INVALID_INPUT' });
    }
    const resRpc = await executarMutacaoAuditada(db, user.id, 'restaurar_padrao_ferramenta', {
      user_id: targetUserId,
      ferramenta,
    });
    if (!resRpc.ok) return res.status(resRpc.status).json({ erro: resRpc.erro, code: resRpc.code });
    return res.status(200).json({ ok: true });
  }

  if (acao === 'atualizar_solicitacao_privacidade') {
    const check = verificarCamposPermitidos(b, ['acao', 'id', 'status', 'etapas_estado']);
    if (!check.ok) return res.status(400).json({ erro: check.erro, code: check.code });

    const id = validarUuidEstrito(b.id);
    const statusNovo = typeof b.status === 'string' ? b.status.trim().toLowerCase() : '';
    if (!id || !STATUS_PRIVACIDADE_ADMIN.has(statusNovo)) {
      return res.status(400).json({ erro: 'Informe id (UUID) e status válidos.', code: 'INVALID_INPUT' });
    }

    const { data: atual, error: errAtual } = await db
      .from('solicitacoes_privacidade')
      .select('id, user_id, tipo, status, etapas_estado')
      .eq('id', id)
      .maybeSingle();

    if (errAtual) {
      if (ehErroTabelaPrivacidadeAusente(errAtual)) {
        return res.status(503).json({
          erro: 'Migração 029_privacidade_lgpd.sql ainda não aplicada.',
          code: 'PRIVACY_TABLE_UNAVAILABLE',
        });
      }
      return res.status(503).json({ erro: 'Não foi possível consultar a solicitação.', code: 'PRIVACY_LOOKUP_FAILED' });
    }
    if (!atual) {
      return res.status(404).json({ erro: 'Solicitação de privacidade não encontrada.', code: 'NOT_FOUND' });
    }

    const etapasAtual: Record<string, string> = {};
    if (ehObjetoPlano(atual.etapas_estado)) {
      for (const [k, v] of Object.entries(atual.etapas_estado)) {
        if (ETAPAS_PRIVACIDADE_PERMITIDAS.has(k) && typeof v === 'string') {
          etapasAtual[k] = v;
        }
      }
    }

    if (b.etapas_estado !== undefined) {
      if (!ehObjetoPlano(b.etapas_estado)) {
        return res.status(400).json({ erro: 'etapas_estado deve ser um objeto válido.', code: 'INVALID_INPUT' });
      }
      for (const [k, v] of Object.entries(b.etapas_estado)) {
        if (!ETAPAS_PRIVACIDADE_PERMITIDAS.has(k) || typeof v !== 'string' || !VALORES_ETAPA_PRIVACIDADE.has(v)) {
          return res.status(400).json({ erro: `Etapa ou estado inválido: ${k}.`, code: 'INVALID_INPUT' });
        }
        etapasAtual[k] = k === 'google_agenda_externo' ? 'nao_apagado_automaticamente' : v;
      }
    }
    if (atual.tipo === 'exclusao_conta') {
      etapasAtual.google_agenda_externo = 'nao_apagado_automaticamente';
    }

    if (statusNovo === 'concluida' && atual.tipo === 'exclusao_conta') {
      const incompletas = ETAPAS_OBRIGATORIAS_CONCLUSAO.filter((et) => {
        const st = etapasAtual[et];
        return st !== 'concluido' && st !== 'nao_aplicavel';
      });
      if (incompletas.length > 0) {
        return res.status(409).json({
          erro: 'Não é permitido marcar exclusão como concluída enquanto houver etapas pendentes ou em andamento.',
          code: 'STAGES_INCOMPLETE',
          etapas_pendentes: incompletas,
        });
      }
    }

    const agoraIso = new Date().toISOString();
    const patch: Record<string, unknown> = {
      status: statusNovo,
      etapas_estado: etapasAtual,
      atualizado_em: agoraIso,
      concluido_em: statusNovo === 'concluida' ? agoraIso : null,
    };

    const { error: errUpd } = await db
      .from('solicitacoes_privacidade')
      .update(patch)
      .eq('id', id);

    if (errUpd) {
      return res.status(500).json({ erro: 'Não foi possível atualizar a solicitação de privacidade.', code: 'PRIVACY_UPDATE_FAILED' });
    }

    const auditOk = await registrarAuditoriaAdmin(db, {
      admin_user_id: user.id,
      acao: 'atualizar_solicitacao_privacidade',
      resultado: 'ok',
      alvo_id: id,
      detalhes_codigo: `PRIV_${statusNovo.toUpperCase()}`,
    });
    if (!auditOk) {
      await db
        .from('solicitacoes_privacidade')
        .update({ status: atual.status, etapas_estado: atual.etapas_estado, atualizado_em: agoraIso })
        .eq('id', id)
        .catch(() => undefined);
      return res.status(503).json({
        erro: 'Falha ao gravar auditoria obrigatória; atualização revertida.',
        code: 'AUDIT_FAILURE',
      });
    }

    return res.status(200).json({ ok: true, id, status: statusNovo, etapas_estado: etapasAtual });
  }

  return res.status(400).json({ erro: 'Ação inválida.', code: 'INVALID_ACTION' });
}

export default async function handler(req: AdminReq, res: AdminRes) {
  return processarAdmin(req, res);
}
