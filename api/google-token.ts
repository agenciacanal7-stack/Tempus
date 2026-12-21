// Proxy seguro e fluxo OAuth exclusivo no servidor para integração com Google Agenda.
// Credenciais privadas (refresh_token e access_token) nunca saem do servidor.
import type { SupabaseClient } from '@supabase/supabase-js';
import { criarClienteServico, criarClienteUsuarioJWT, DONO_EMAIL, DONO_ID, verificarAcessoConta } from './_controle.js';
import { somarDiasISO } from './_calendario.js';
import {
  DESCRICAO_AGENDA_DITO,
  ESCOPOS_MINIMOS_GOOGLE_AGENDA,
  OAUTH_STATE_TTL_MS,
  agendaGerenciadaConfirmada,
  chaveCifragemValida,
  cifrarSegredoServidor,
  decifrarSegredoServidor,
  ehCalendarioProibidoEscrita,
  erroGoogleSeguro,
  eventoPertenceAoDito,
  gerarEventIdGoogle,
  gerarPkce,
  gerarStateOAuth,
  hashAniversarioDito,
  hashProprietarioDito,
  hashSha256Hex,
  precisaRecifrarSegredo,
  resolverCallbackUri,
  validarEscoposConcedidos,
  validarOrigemRetorno,
} from './_google_seguro.js';

const GOOGLE_CALENDAR_API = 'https://www.googleapis.com/calendar/v3';
const GOOGLE_TOKEN_API = 'https://oauth2.googleapis.com/token';
const GOOGLE_REVOKE_API = 'https://oauth2.googleapis.com/revoke';
const GOOGLE_OAUTH_AUTH_HOST = 'accounts.google.com';

export type GEventServidor = {
  id: string;
  title: string;
  date: string;
  endDate?: string | null;
  time: string | null;
  end: string | null;
  calendar: string;
};

type Req = {
  method?: string;
  url?: string;
  query?: Record<string, string | string[] | undefined>;
  headers: Record<string, string | string[] | undefined>;
  body?: unknown;
};

type Res = {
  setHeader?: (k: string, v: string) => void;
  status: (n: number) => { json: (b: unknown) => void; end?: (b?: string) => void };
};

export type GoogleTokenDeps = {
  db?: SupabaseClient;
  userDb?: SupabaseClient | null;
  fetchFn?: typeof fetch;
  encryptionKey?: string;
};

function aplicarCabecalhosSeguros(res: Res) {
  if (typeof res.setHeader === 'function') {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('X-Content-Type-Options', 'nosniff');
  }
}

function lerBody(req: Req): Record<string, unknown> {
  if (!req.body) return {};
  if (typeof req.body === 'string') {
    try {
      return JSON.parse(req.body);
    } catch {
      return {};
    }
  }
  return req.body as Record<string, unknown>;
}

function lerQueryParam(req: Req, chave: string): string {
  const direto = req.query?.[chave];
  if (typeof direto === 'string') return direto;
  if (Array.isArray(direto) && direto[0]) return direto[0];
  if (req.url) {
    try {
      const u = new URL(req.url, 'https://tempus-mu-three.vercel.app');
      return u.searchParams.get(chave) || '';
    } catch {
      return '';
    }
  }
  return '';
}

function redirecionar(res: Res, destino: string) {
  if (typeof res.setHeader === 'function') {
    res.setHeader('Location', destino);
  }
  const st = res.status(302);
  if (typeof st.end === 'function') {
    st.end();
  } else {
    st.json({ redirect: destino });
  }
}

function fusoSeguro(raw?: unknown): string {
  const f = String(raw || '').trim();
  if (!f || f.length > 60) return 'America/Sao_Paulo';
  try {
    new Intl.DateTimeFormat('en-CA', { timeZone: f }).format(new Date());
    return f;
  } catch {
    return 'America/Sao_Paulo';
  }
}

function partesLocais(iso: string, timeZone: string): { date: string; time: string } {
  const d = new Date(iso);
  const date = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d);
  let time = new Intl.DateTimeFormat('pt-BR', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(d);
  if (time.startsWith('24:')) time = `00:${time.slice(3)}`;
  return { date, time };
}

type RevokeStatus = 'revogado' | 'ja_revogado' | 'falhou' | 'indisponivel';

async function revogarTokenGoogle(
  fetchFn: typeof fetch,
  token?: string | null
): Promise<{ ok: boolean; status: RevokeStatus }> {
  const limpo = String(token || '').trim();
  if (!limpo) return { ok: false, status: 'indisponivel' };
  try {
    const r = await fetchFn(GOOGLE_REVOKE_API, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ token: limpo }),
      signal: typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(5000) : undefined,
    });
    if (r?.ok) return { ok: true, status: 'revogado' };
    if (r?.status === 400) {
      const body = (await r.json?.().catch(() => ({}))) as { error?: string };
      if (body?.error === 'invalid_token') return { ok: true, status: 'ja_revogado' };
    }
    return { ok: false, status: 'falhou' };
  } catch {
    return { ok: false, status: 'falhou' };
  }
}

type LinkEventoRow = {
  user_id: string;
  kind: 'task' | 'birthday';
  ref_key: string;
  calendar_id: string;
  event_id: string;
  status: 'pending' | 'active';
  updated_at?: string;
};

const RESERVA_PENDENTE_STALE_MS = 2 * 60 * 1000;

async function lerVinculoEvento(
  db: SupabaseClient,
  userId: string,
  kind: 'task' | 'birthday',
  refKey: string
): Promise<{ ok: true; row: LinkEventoRow | null } | { ok: false; erro: string }> {
  try {
    const { data, error } = await db
      .from('google_event_links')
      .select('user_id, kind, ref_key, calendar_id, event_id, status, updated_at')
      .eq('user_id', userId)
      .eq('kind', kind)
      .eq('ref_key', refKey)
      .maybeSingle();
    if (error) return { ok: false, erro: 'Falha ao consultar o vínculo de titularidade da agenda.' };
    return { ok: true, row: (data as LinkEventoRow | null) || null };
  } catch {
    return { ok: false, erro: 'Falha ao consultar o vínculo de titularidade da agenda.' };
  }
}

async function reservarVinculoEvento(
  db: SupabaseClient,
  userId: string,
  kind: 'task' | 'birthday',
  refKey: string,
  calendarId: string
): Promise<
  | { ok: true; eventId: string; calendarId: string; retomada: boolean }
  | { ok: false; status: number; code: string; erro: string }
> {
  const agoraIso = new Date().toISOString();
  const novoEventId = gerarEventIdGoogle();
  try {
    const { error } = await db.from('google_event_links').insert({
      user_id: userId,
      kind,
      ref_key: refKey,
      calendar_id: calendarId,
      event_id: novoEventId,
      status: 'pending',
      created_at: agoraIso,
      updated_at: agoraIso,
    });
    if (!error) {
      return { ok: true, eventId: novoEventId, calendarId, retomada: false };
    }
    const errCode = (error as { code?: string }).code;
    if (errCode !== '23505') {
      return { ok: false, status: 503, code: 'GOOGLE_LINK_STORAGE_ERROR', erro: 'Não foi possível registrar a operação de sincronização.' };
    }
    const existente = await lerVinculoEvento(db, userId, kind, refKey);
    if (!existente.ok || !existente.row) {
      return { ok: false, status: 409, code: 'SYNC_IN_PROGRESS', erro: 'Sincronização já em andamento para esta tarefa.' };
    }
    if (existente.row.status === 'active') {
      return { ok: true, eventId: existente.row.event_id, calendarId: existente.row.calendar_id, retomada: true };
    }
    const atualizadoEm = existente.row.updated_at ? Date.parse(existente.row.updated_at) : 0;
    if (atualizadoEm && Date.now() - atualizadoEm < RESERVA_PENDENTE_STALE_MS) {
      return { ok: false, status: 409, code: 'SYNC_IN_PROGRESS', erro: 'Sincronização já em andamento. Aguarde alguns segundos.' };
    }
    await db
      .from('google_event_links')
      .update({ updated_at: agoraIso })
      .eq('user_id', userId)
      .eq('kind', kind)
      .eq('ref_key', refKey)
      .eq('event_id', existente.row.event_id);
    return { ok: true, eventId: existente.row.event_id, calendarId: existente.row.calendar_id, retomada: true };
  } catch {
    return { ok: false, status: 503, code: 'GOOGLE_LINK_STORAGE_ERROR', erro: 'Não foi possível registrar a operação de sincronização.' };
  }
}

async function ativarVinculoEvento(
  db: SupabaseClient,
  userId: string,
  kind: 'task' | 'birthday',
  refKey: string,
  calendarId: string,
  eventId: string
): Promise<void> {
  await db
    .from('google_event_links')
    .update({ status: 'active', calendar_id: calendarId, event_id: eventId, updated_at: new Date().toISOString() })
    .eq('user_id', userId)
    .eq('kind', kind)
    .eq('ref_key', refKey);
}

async function removerVinculoEvento(
  db: SupabaseClient,
  userId: string,
  kind: 'task' | 'birthday',
  refKey: string
): Promise<void> {
  try {
    await db
      .from('google_event_links')
      .delete()
      .eq('user_id', userId)
      .eq('kind', kind)
      .eq('ref_key', refKey);
  } catch {
    // falha não impede limpeza local
  }
}

async function verificarContaAtivaParaCallback(
  db: SupabaseClient,
  userId: string
): Promise<{ ok: true; email: string } | { ok: false; erro: string }> {
  try {
    const { data: uRes, error: uErr } = await db.auth.admin.getUserById(userId);
    if (uErr || !uRes?.user) return { ok: false, erro: 'Conta não encontrada.' };
    const u = uRes.user as unknown as {
      id: string;
      email?: string | null;
      deleted_at?: string | null;
      banned_until?: string | null;
      email_confirmed_at?: string | null;
      confirmed_at?: string | null;
    };
    if (u.deleted_at) return { ok: false, erro: 'Conta encerrada ou indisponível.' };
    if (u.banned_until !== undefined && u.banned_until !== null && String(u.banned_until).trim() !== '') {
      const ate = Date.parse(String(u.banned_until));
      if (Number.isNaN(ate) || ate > Date.now()) {
        return { ok: false, erro: 'Conta temporariamente suspensa.' };
      }
    }
    if (('email_confirmed_at' in u || 'confirmed_at' in u) && !u.email_confirmed_at && !u.confirmed_at) {
      return { ok: false, erro: 'Confirme o e-mail da sua conta antes de conectar o Google Agenda.' };
    }

    const email = (u.email || '').trim().toLowerCase();
    if (!email) return { ok: false, erro: 'Conta sem e-mail verificado.' };

    const { data: conv, error: convErr } = await db
      .from('convites')
      .select('status, flags')
      .eq('email', email)
      .maybeSingle();
    if (convErr) return { ok: false, erro: 'Falha ao verificar permissões da conta.' };

    const ehDono = u.id === DONO_ID && email === DONO_EMAIL;
    const status = conv?.status || (ehDono ? 'aprovado' : 'pendente');
    if (status !== 'aprovado') return { ok: false, erro: 'Conta sem permissão ativa.' };
    const flags = (conv?.flags as Record<string, boolean>) || {};
    if (flags.integracoes === false) return { ok: false, erro: 'Integração com Google Agenda desativada para esta conta.' };
    return { ok: true, email };
  } catch {
    return { ok: false, erro: 'Falha ao validar a conta.' };
  }
}

async function atualizarMetadadosConexao(
  db: SupabaseClient,
  userId: string,
  dados: { email?: string | null; calendar_id?: string | null; connected?: boolean; needs_reconnect?: boolean }
) {
  try {
    await db.from('google_calendar_connections').upsert({
      user_id: userId,
      ...dados,
      updated_at: new Date().toISOString(),
    });
  } catch {
    // Compatibilidade caso a migração 019 ainda não tenha sido aplicada no banco.
  }
}

async function obterAccessTokenServidor(
  db: SupabaseClient,
  userId: string,
  fetchFn: typeof fetch,
  encryptionKey?: string
): Promise<
  | { ok: true; accessToken: string; email: string | null; calendarId: string | null }
  | { ok: false; status: number; erro: string; needsReconnect: boolean; code: string }
> {
  if (!chaveCifragemValida(encryptionKey)) {
    return {
      ok: false,
      status: 503,
      erro: 'Criptografia do Google Agenda não configurada no servidor. A integração está bloqueada por segurança.',
      needsReconnect: false,
      code: 'GOOGLE_ENCRYPTION_KEY_MISSING',
    };
  }

  const { data: tok, error: tokErr } = await db
    .from('google_tokens')
    .select('refresh_token, email, calendar_id')
    .eq('user_id', userId)
    .maybeSingle();

  if (tokErr) {
    return {
      ok: false,
      status: 503,
      erro: 'Falha ao consultar conexão com o Google Agenda.',
      needsReconnect: false,
      code: 'GOOGLE_STORAGE_ERROR',
    };
  }
  if (!tok?.refresh_token) {
    return {
      ok: false,
      status: 404,
      erro: 'Google Agenda não conectado.',
      needsReconnect: false,
      code: 'GOOGLE_NOT_CONNECTED',
    };
  }

  const storedToken = String(tok.refresh_token);
  const refreshToken = decifrarSegredoServidor(storedToken, encryptionKey);
  if (!refreshToken) {
    await atualizarMetadadosConexao(db, userId, { needs_reconnect: true });
    return {
      ok: false,
      status: 401,
      erro: 'Não foi possível validar sua credencial salva. Conecte o Google Agenda novamente.',
      needsReconnect: true,
      code: 'GOOGLE_REAUTH_REQUIRED',
    };
  }

  // Migração transparente: recifra tokens legados (texto simples ou enc:v1:) para enc:v2:.
  if (precisaRecifrarSegredo(storedToken)) {
    const recifrado = cifrarSegredoServidor(refreshToken, encryptionKey);
    await db
      .from('google_tokens')
      .update({
        refresh_token: recifrado.valor,
        token_encrypted: true,
        token_key_version: recifrado.versaoChave,
        updated_at: new Date().toISOString(),
      })
      .eq('user_id', userId);
  }

  const clientId = process.env.GOOGLE_CLIENT_ID || (fetchFn !== fetch ? 'mock-client-id' : '');
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET || (fetchFn !== fetch ? 'mock-client-secret' : '');
  if (!clientId || !clientSecret) {
    return {
      ok: false,
      status: 500,
      erro: 'Credenciais OAuth do servidor não configuradas.',
      needsReconnect: false,
      code: 'SERVER_CONFIG_ERROR',
    };
  }

  let r: Response;
  try {
    r = await fetchFn(GOOGLE_TOKEN_API, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        refresh_token: refreshToken,
        grant_type: 'refresh_token',
      }),
    });
  } catch {
    return { ok: false, status: 503, ...erroGoogleSeguro('network') };
  }

  const j = (await r.json().catch(() => ({}))) as { access_token?: string; error?: string; refresh_token?: string };
  if (!r.ok || !j.access_token) {
    const seg = erroGoogleSeguro(j.error || String(r.status));
    if (seg.needsReconnect) {
      await atualizarMetadadosConexao(db, userId, { needs_reconnect: true });
    }
    return { ok: false, status: seg.needsReconnect ? 401 : 502, ...seg };
  }

  // Se o Google rotacionou o refresh_token, salva já cifrado sem interromper o usuário.
  if (j.refresh_token) {
    const cifrado = cifrarSegredoServidor(j.refresh_token, encryptionKey);
    await db
      .from('google_tokens')
      .update({
        refresh_token: cifrado.valor,
        token_encrypted: true,
        token_key_version: cifrado.versaoChave,
        updated_at: new Date().toISOString(),
      })
      .eq('user_id', userId);
  }

  return {
    ok: true,
    accessToken: j.access_token,
    email: tok.email || null,
    calendarId: tok.calendar_id || null,
  };
}

type RespostaGoogleApi =
  | { ok: true; data: unknown }
  | { ok: false; status: number; httpStatus?: number; erro: string; needsReconnect: boolean; needsCalendarConfirm?: boolean; code: string };

function erroConfirmacaoNovaAgenda(motivo?: string): {
  ok: false;
  status: number;
  erro: string;
  needsReconnect: false;
  needsCalendarConfirm: true;
  code: string;
} {
  return {
    ok: false,
    status: 409,
    erro:
      motivo
      || 'Encontramos uma agenda antiga que não pode ser editada por esta conexão. Confirme em Ajustes se deseja criar uma nova agenda dedicada "Dito" (seus registros antigos serão preservados).',
    needsReconnect: false,
    needsCalendarConfirm: true,
    code: 'GOOGLE_LEGACY_CALENDAR_CONFIRM',
  };
}

async function chamarGoogleApi(
  fetchFn: typeof fetch,
  accessToken: string,
  caminho: string,
  init: RequestInit = {}
): Promise<RespostaGoogleApi> {
  try {
    const r = await fetchFn(`${GOOGLE_CALENDAR_API}${caminho}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
        ...(init.headers || {}),
      },
    });
    if (r.status === 204) return { ok: true, data: null };
    const j = (await r.json().catch(() => ({}))) as { error?: { message?: string } };
    if (!r.ok) {
      const seg = erroGoogleSeguro(j?.error?.message || String(r.status));
      return { ok: false, status: seg.needsReconnect ? 401 : 502, httpStatus: r.status, ...seg };
    }
    return { ok: true, data: j };
  } catch {
    return { ok: false, status: 503, ...erroGoogleSeguro('network') };
  }
}

async function criarAgendaDedicadaDito(
  db: SupabaseClient,
  fetchFn: typeof fetch,
  userId: string,
  accessToken: string,
  timeZone: string
): Promise<{ ok: true; calendarId: string } | { ok: false; status: number; erro: string; needsReconnect: boolean; needsCalendarConfirm?: boolean; code: string }> {
  const criado = await chamarGoogleApi(fetchFn, accessToken, '/calendars', {
    method: 'POST',
    body: JSON.stringify({ summary: 'Dito', description: DESCRICAO_AGENDA_DITO, timeZone }),
  });
  if (!criado.ok) return criado;
  const novoId = String((criado.data as { id?: string })?.id || '');
  if (!novoId || ehCalendarioProibidoEscrita(novoId)) {
    return { ok: false, status: 502, ...erroGoogleSeguro('calendar_create_failed') };
  }
  await db.from('google_tokens').update({ calendar_id: novoId, updated_at: new Date().toISOString() }).eq('user_id', userId);
  await atualizarMetadadosConexao(db, userId, { calendar_id: novoId, connected: true, needs_reconnect: false });
  return { ok: true, calendarId: novoId };
}

async function garantirCalendarioDito(
  db: SupabaseClient,
  fetchFn: typeof fetch,
  userId: string,
  accessToken: string,
  calendarIdAtual: string | null,
  timeZone: string,
  emailUsuario: string | null = null
): Promise<{ ok: true; calendarId: string } | { ok: false; status: number; erro: string; needsReconnect: boolean; needsCalendarConfirm?: boolean; code: string }> {
  if (calendarIdAtual) {
    if (ehCalendarioProibidoEscrita(calendarIdAtual, emailUsuario)) {
      return erroConfirmacaoNovaAgenda(
        'A agenda vinculada não é uma agenda secundária exclusiva do Dito. Confirme em Ajustes para criar uma nova agenda dedicada "Dito" sem alterar sua agenda pessoal.'
      );
    }
    return { ok: true, calendarId: calendarIdAtual };
  }

  // Em falhas temporárias ou de permissão na listagem, nunca cria agendas duplicadas automaticamente.
  const lista = await chamarGoogleApi(fetchFn, accessToken, '/users/me/calendarList?minAccessRole=owner');
  if (!lista.ok) return lista;

  const items = ((lista.data as { items?: Array<{ id: string; summary?: string; primary?: boolean; accessRole?: string; description?: string | null }> })?.items || []);

  // 1. Reutiliza somente agenda secundária comprovadamente gerenciada pelo Dito (marcador explícito).
  const confirmada = items.find((c) => agendaGerenciadaConfirmada(c, emailUsuario));
  if (confirmada) {
    await db.from('google_tokens').update({ calendar_id: confirmada.id, updated_at: new Date().toISOString() }).eq('user_id', userId);
    await atualizarMetadadosConexao(db, userId, { calendar_id: confirmada.id, connected: true, needs_reconnect: false });
    return { ok: true, calendarId: confirmada.id };
  }

  // 2. Se existe agenda legada/manual chamada "Dito" ou "Tempus" sem marcador confirmado,
  // NÃO grava nela pelo nome e NÃO cria agenda duplicada automaticamente — solicita confirmação do usuário.
  const legadaMesmoNome = items.find(
    (c) => !c.primary && !ehCalendarioProibidoEscrita(c.id, emailUsuario) && (c.summary === 'Dito' || c.summary === 'Tempus')
  );
  if (legadaMesmoNome) {
    return erroConfirmacaoNovaAgenda(
      `Encontramos uma agenda existente ("${legadaMesmoNome.summary}") sem vínculo confirmado com esta conexão. Para preservar seus registros antigos sem duplicar agendas, confirme em Ajustes para criar uma nova agenda dedicada "Dito".`
    );
  }

  // 3. Nenhuma agenda anterior encontrada: cria agenda secundária dedicada do Dito.
  return criarAgendaDedicadaDito(db, fetchFn, userId, accessToken, timeZone);
}

async function verificarTitularidadeEventoDito(
  fetchFn: typeof fetch,
  accessToken: string,
  calendarId: string,
  eventId: string,
  taskIdEsperado: string,
  userIdEsperado?: string | null
): Promise<
  | { status: 'valido' }
  | { status: 'ausente' }
  | { status: 'nao_pertence' }
  | { status: 'sem_permissao_agenda' }
  | { status: 'erro'; erro: string; httpStatus: number; needsReconnect: boolean; code: string }
> {
  const res = await chamarGoogleApi(
    fetchFn,
    accessToken,
    `/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}`
  );
  if (!res.ok) {
    if (res.httpStatus === 404 || res.httpStatus === 410) return { status: 'ausente' };
    if (res.httpStatus === 403) return { status: 'sem_permissao_agenda' };
    return { status: 'erro', erro: res.erro, httpStatus: res.status, needsReconnect: res.needsReconnect, code: res.code };
  }
  const ev = res.data as { status?: string; description?: string | null; extendedProperties?: { private?: Record<string, string | undefined> } };
  if (ev?.status === 'cancelled') return { status: 'ausente' };
  if (!eventoPertenceAoDito(ev, taskIdEsperado, userIdEsperado)) return { status: 'nao_pertence' };
  return { status: 'valido' };
}

async function processarCallbackOAuth(
  req: Req,
  res: Res,
  db: SupabaseClient,
  fetchFn: typeof fetch,
  encryptionKey?: string
) {
  const code = lerQueryParam(req, 'code').trim();
  const state = lerQueryParam(req, 'state').trim();
  const erroOAuth = lerQueryParam(req, 'error').trim();

  if (!state) {
    return res.status(400).json({ erro: 'Callback OAuth inválido (state ausente).', code: 'OAUTH_STATE_INVALID' });
  }

  const stateHash = hashSha256Hex(state);
  const { data: stRow, error: stErr } = await db
    .from('google_oauth_states')
    .select('state_hash, user_id, code_verifier, origin_retorno, redirect_uri, expires_at, used_at')
    .eq('state_hash', stateHash)
    .maybeSingle();

  if (stErr || !stRow) {
    return res.status(400).json({ erro: 'Sessão de conexão inválida ou expirada.', code: 'OAUTH_STATE_INVALID' });
  }
  if (stRow.used_at) {
    return res.status(400).json({ erro: 'Este link de autorização já foi utilizado.', code: 'OAUTH_STATE_REUSED' });
  }
  if (Date.parse(String(stRow.expires_at)) <= Date.now()) {
    return res.status(400).json({ erro: 'A autorização expirou. Tente conectar novamente.', code: 'OAUTH_STATE_EXPIRED' });
  }

  const originSegura = validarOrigemRetorno(String(stRow.origin_retorno));
  if (!originSegura) {
    return res.status(400).json({ erro: 'Origem de retorno não autorizada.', code: 'OAUTH_ORIGIN_FORBIDDEN' });
  }
  if (!chaveCifragemValida(encryptionKey)) {
    return redirecionar(res, `${originSegura}/?google=config_erro#ajustes`);
  }

  // Uso único atômico: marca state como consumido antes da troca de código e verifica que 1 linha foi reservada.
  const updState = db
    .from('google_oauth_states')
    .update({ used_at: new Date().toISOString() })
    .eq('state_hash', stateHash)
    .is('used_at', null);
  const updRes = (typeof (updState as unknown as { select?: (cols: string) => Promise<{ data?: unknown; error?: unknown }> }).select === 'function'
    ? await (updState as unknown as { select: (cols: string) => Promise<{ data?: unknown; error?: unknown }> }).select('state_hash')
    : await updState) as { data?: unknown; error?: unknown };

  if (updRes.error || (Array.isArray(updRes.data) && updRes.data.length === 0)) {
    return res.status(400).json({ erro: 'Não foi possível validar o uso único da autorização.', code: 'OAUTH_STATE_REUSED' });
  }

  if (erroOAuth || !code) {
    return redirecionar(res, `${originSegura}/?google=cancelado#ajustes`);
  }

  const contaOk = await verificarContaAtivaParaCallback(db, String(stRow.user_id));
  if (!contaOk.ok) {
    return redirecionar(res, `${originSegura}/?google=bloqueado#ajustes`);
  }

  const codeVerifier = decifrarSegredoServidor(String(stRow.code_verifier), encryptionKey);
  if (!codeVerifier) {
    return redirecionar(res, `${originSegura}/?google=erro#ajustes`);
  }

  const clientId = process.env.GOOGLE_CLIENT_ID || (fetchFn !== fetch ? 'mock-client-id' : '');
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET || (fetchFn !== fetch ? 'mock-client-secret' : '');
  if (!clientId || !clientSecret) {
    return res.status(500).json({ erro: 'Credenciais OAuth do servidor não configuradas.' });
  }

  let r: Response;
  try {
    r = await fetchFn(GOOGLE_TOKEN_API, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: String(stRow.redirect_uri),
        grant_type: 'authorization_code',
        code_verifier: codeVerifier,
      }),
    });
  } catch {
    return redirecionar(res, `${originSegura}/?google=erro#ajustes`);
  }

  const j = (await r.json().catch(() => ({}))) as { refresh_token?: string; access_token?: string; scope?: string };
  if (!r.ok || !j.access_token) {
    return redirecionar(res, `${originSegura}/?google=erro#ajustes`);
  }

  // Valida permissões parcialmente concedidas: exige exatamente os 3 escopos mínimos e revoga concessões incompletas.
  const escopos = validarEscoposConcedidos(j.scope);
  if (escopos.verificado && !escopos.completo) {
    await revogarTokenGoogle(fetchFn, j.refresh_token || j.access_token);
    await atualizarMetadadosConexao(db, String(stRow.user_id), { needs_reconnect: true });
    return redirecionar(res, `${originSegura}/?google=escopo_parcial#ajustes`);
  }

  // Valida que o novo access_token realmente consegue consultar o Google Agenda antes de confirmar.
  const validacaoCal = await chamarGoogleApi(fetchFn, j.access_token, '/users/me/calendarList?maxResults=1');
  if (!validacaoCal.ok) {
    return redirecionar(res, `${originSegura}/?google=erro#ajustes`);
  }

  let emailGoogle = contaOk.email;
  const calItemsVal = (validacaoCal.data as { items?: Array<{ id?: string; primary?: boolean }> })?.items || [];
  const primaria = calItemsVal.find((c) => c.primary && c.id && c.id.includes('@'));
  if (primaria?.id) emailGoogle = primaria.id;

  if (j.refresh_token) {
    const cifrado = cifrarSegredoServidor(j.refresh_token, encryptionKey);
    const baseRow: Record<string, unknown> = {
      user_id: stRow.user_id,
      refresh_token: cifrado.valor,
      email: emailGoogle,
      updated_at: new Date().toISOString(),
    };
    const { error: upErr } = await db.from('google_tokens').upsert({
      ...baseRow,
      token_encrypted: cifrado.cifrado,
      token_key_version: cifrado.versaoChave,
      status: 'ativo',
    });
    if (upErr) {
      // Compatibilidade caso a migração 019 ainda não tenha adicionado as colunas extras.
      await db.from('google_tokens').upsert(baseRow);
    }
  } else {
    // Se o Google não devolveu novo refresh_token, valida se o salvo ainda renova; caso contrário, não confirma conexão.
    const testeExistente = await obterAccessTokenServidor(db, String(stRow.user_id), fetchFn, encryptionKey);
    if (!testeExistente.ok) {
      await atualizarMetadadosConexao(db, String(stRow.user_id), { needs_reconnect: true });
      return redirecionar(res, `${originSegura}/?google=sem_refresh#ajustes`);
    }
  }

  await atualizarMetadadosConexao(db, String(stRow.user_id), {
    email: emailGoogle,
    connected: true,
    needs_reconnect: false,
  });

  return redirecionar(res, `${originSegura}/?google=ok#ajustes`);
}

export async function processarGoogleToken(
  req: Req,
  res: Res,
  deps: GoogleTokenDeps = {}
) {
  aplicarCabecalhosSeguros(res);

  const db = deps.db || criarClienteServico();
  const fetchFn = deps.fetchFn || fetch;
  if (!db) {
    return res.status(500).json({ erro: 'Configuração do servidor incompleta.' });
  }

  // Callback OAuth (GET /api/google-token?code=...&state=...)
  if (req.method === 'GET') {
    return processarCallbackOAuth(req, res, db, fetchFn, deps.encryptionKey);
  }

  if (req.method && req.method !== 'POST') {
    return res.status(405).json({ erro: 'Método não permitido.' });
  }

  // Todas as operações POST exigem identidade autenticada, conta aprovada e recurso integracoes ativo.
  // user_id é SEMPRE derivado do token verificado — nunca aceito do corpo da requisição.
  const acesso = await verificarAcessoConta(db, req.headers.authorization, { recurso: 'integracoes' });
  if (!acesso.ok) {
    return res.status(acesso.httpStatus).json({ erro: acesso.erro });
  }

  const userId = acesso.user.id;
  const body = lerBody(req);
  const acao = String(body.acao || '').trim();

  // Nunca retorna access_token ou refresh_token ao frontend (mesmo em chamadas legadas sem acao).
  if (!acao) {
    return res.status(400).json({
      erro: 'Operação inválida. Credenciais do Google Agenda são gerenciadas exclusivamente pelo servidor.',
      code: 'DIRECT_TOKEN_DISABLED',
    });
  }

  if (acao === 'status') {
    const { data: tok, error: tokErr } = await db
      .from('google_tokens')
      .select('email, calendar_id, refresh_token')
      .eq('user_id', userId)
      .maybeSingle();
    if (tokErr) {
      return res.status(503).json({ erro: 'Não foi possível verificar sua conexão com o Google Agenda.' });
    }
    const connected = Boolean(tok?.refresh_token);
    let needsReconnect = false;
    if (connected) {
      try {
        const { data: meta } = await db
          .from('google_calendar_connections')
          .select('needs_reconnect')
          .eq('user_id', userId)
          .maybeSingle();
        needsReconnect = Boolean(meta?.needs_reconnect);
      } catch {
        // Compatibilidade se tabela 019 ainda não existir.
      }
    }
    return res.status(200).json({
      connected,
      email: connected ? tok?.email || acesso.email : null,
      calendarId: connected ? tok?.calendar_id || null : null,
      needsReconnect,
    });
  }

  if (acao === 'renovar_ou_verificar') {
    const tok = await obterAccessTokenServidor(db, userId, fetchFn, deps.encryptionKey);
    if (!tok.ok) {
      return res.status(200).json({
        ok: false,
        connected: tok.code !== 'GOOGLE_NOT_CONNECTED',
        needsReconnect: tok.needsReconnect || tok.code === 'GOOGLE_NOT_CONNECTED',
        code: tok.code,
        erro: tok.erro,
      });
    }
    const check = await chamarGoogleApi(fetchFn, tok.accessToken, '/users/me/calendarList?maxResults=1');
    if (!check.ok) {
      if (check.needsReconnect) await atualizarMetadadosConexao(db, userId, { needs_reconnect: true });
      return res.status(200).json({
        ok: false,
        connected: true,
        needsReconnect: check.needsReconnect,
        code: check.code,
        erro: check.erro,
      });
    }
    await atualizarMetadadosConexao(db, userId, { email: tok.email, calendar_id: tok.calendarId, connected: true, needs_reconnect: false });
    return res.status(200).json({
      ok: true,
      connected: true,
      needsReconnect: false,
      email: tok.email,
      calendarId: tok.calendarId,
    });
  }

  if (acao === 'iniciar_oauth') {
    if (!chaveCifragemValida(deps.encryptionKey)) {
      return res.status(503).json({
        erro: 'Criptografia do Google Agenda não configurada no servidor. A conexão está bloqueada por segurança.',
        code: 'GOOGLE_ENCRYPTION_KEY_MISSING',
      });
    }
    const originInformada = typeof body.origin === 'string' ? body.origin : String(req.headers.origin || '');
    const originSegura = validarOrigemRetorno(originInformada);
    if (!originSegura) {
      return res.status(400).json({ erro: 'Origem de redirecionamento não autorizada.', code: 'OAUTH_ORIGIN_FORBIDDEN' });
    }
    const clientId = process.env.GOOGLE_CLIENT_ID || (deps.fetchFn ? 'mock-client-id' : '');
    if (!clientId) {
      return res.status(500).json({ erro: 'Integração Google Agenda não configurada no servidor.' });
    }

    const redirectUri = resolverCallbackUri(originSegura);
    const { state, stateHash } = gerarStateOAuth();
    const { codeVerifier, codeChallenge } = gerarPkce();
    const verifierProtegido = cifrarSegredoServidor(codeVerifier, deps.encryptionKey);
    const expiresAt = new Date(Date.now() + OAUTH_STATE_TTL_MS).toISOString();

    const { error: insErr } = await db.from('google_oauth_states').insert({
      state_hash: stateHash,
      user_id: userId,
      code_verifier: verifierProtegido.valor,
      origin_retorno: originSegura,
      redirect_uri: redirectUri,
      expires_at: expiresAt,
    });
    if (insErr) {
      return res.status(503).json({ erro: 'Não foi possível iniciar a conexão segura com o Google Agenda.' });
    }

    const reconectar = Boolean(body.reconectar);
    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: ESCOPOS_MINIMOS_GOOGLE_AGENDA,
      access_type: 'offline',
      prompt: reconectar ? 'select_account consent' : 'consent',
      include_granted_scopes: 'false',
      state,
      code_challenge: codeChallenge,
      code_challenge_method: 'S256',
    });

    const authUrl = `https://${GOOGLE_OAUTH_AUTH_HOST}/o/oauth2/v2/auth?${params.toString()}`;
    return res.status(200).json({ authUrl });
  }

  if (acao === 'desconectar') {
    let revokedAtGoogle = false;
    let revokeStatus: RevokeStatus = 'indisponivel';
    try {
      const { data: tokAtual } = await db
        .from('google_tokens')
        .select('refresh_token')
        .eq('user_id', userId)
        .maybeSingle();
      if (tokAtual?.refresh_token) {
        const stored = String(tokAtual.refresh_token);
        const ehCifrado = stored.startsWith('enc:');
        if (!ehCifrado || chaveCifragemValida(deps.encryptionKey)) {
          const refreshPlain = decifrarSegredoServidor(stored, deps.encryptionKey);
          if (refreshPlain) {
            const rev = await revogarTokenGoogle(fetchFn, refreshPlain);
            revokedAtGoogle = rev.ok;
            revokeStatus = rev.status;
          }
        }
      }
    } catch {
      revokeStatus = 'falhou';
    }
    await db.from('google_tokens').delete().eq('user_id', userId);
    try {
      await db.from('google_oauth_states').delete().eq('user_id', userId);
    } catch {
      // Compatibilidade se tabela/permissão auxiliar estiver indisponível em mocks.
    }
    await atualizarMetadadosConexao(db, userId, { connected: false, needs_reconnect: false, calendar_id: null });
    return res.status(200).json({
      ok: true,
      connected: false,
      revokedAtGoogle,
      revokeStatus,
      ...(revokeStatus === 'falhou'
        ? { aviso: 'A conexão foi removida do Dito, mas não foi possível revogar no Google agora. Se desejar, revogue em myaccount.google.com/permissions.' }
        : {}),
    });
  }

  if (acao === 'vincular_nova_agenda_dito') {
    if (body.confirmar !== true) {
      return res.status(400).json({
        erro: 'Confirmação explícita obrigatória para criar uma nova agenda dedicada "Dito".',
        code: 'CONFIRMATION_REQUIRED',
      });
    }
    const timeZone = fusoSeguro(body.timeZone);
    const tok = await obterAccessTokenServidor(db, userId, fetchFn, deps.encryptionKey);
    if (!tok.ok) return res.status(tok.status).json({ erro: tok.erro, needsReconnect: tok.needsReconnect, code: tok.code });

    const criada = await criarAgendaDedicadaDito(db, fetchFn, userId, tok.accessToken, timeZone);
    if (!criada.ok) {
      return res.status(criada.status).json({
        erro: criada.erro,
        needsReconnect: criada.needsReconnect,
        needsCalendarConfirm: Boolean(criada.needsCalendarConfirm),
        code: criada.code,
      });
    }
    return res.status(200).json({ ok: true, calendarId: criada.calendarId });
  }

  if (acao === 'listar_eventos') {
    const days = Math.max(1, Math.min(31, Number(body.days) || 8));
    const timeZone = fusoSeguro(body.timeZone);
    const fromDate = typeof body.from === 'string' && !Number.isNaN(Date.parse(body.from)) ? new Date(body.from) : new Date();
    const start = new Date(fromDate);
    start.setHours(0, 0, 0, 0);
    const end = new Date(start);
    end.setDate(end.getDate() + days);

    const tok = await obterAccessTokenServidor(db, userId, fetchFn, deps.encryptionKey);
    if (!tok.ok) return res.status(tok.status).json({ erro: tok.erro, needsReconnect: tok.needsReconnect, code: tok.code });

    const calsRes = await chamarGoogleApi(fetchFn, tok.accessToken, '/users/me/calendarList?minAccessRole=reader');
    if (!calsRes.ok) {
      if (calsRes.needsReconnect) await atualizarMetadadosConexao(db, userId, { needs_reconnect: true });
      return res.status(calsRes.status).json({ erro: calsRes.erro, needsReconnect: calsRes.needsReconnect, code: calsRes.code });
    }

    const calItems = ((calsRes.data as { items?: Array<{ id: string; summary?: string; selected?: boolean; accessRole?: string }> })?.items || []);
    const selecionados = calItems.filter(
      (c) => c.selected && c.id !== tok.calendarId && c.summary !== 'Tempus' && c.summary !== 'Dito'
    );

    const out: GEventServidor[] = [];
    await Promise.all(
      selecionados.map(async (c) => {
        const q = new URLSearchParams({
          timeMin: start.toISOString(),
          timeMax: end.toISOString(),
          singleEvents: 'true',
          orderBy: 'startTime',
          maxResults: '250',
        });
        const evRes = await chamarGoogleApi(fetchFn, tok.accessToken, `/calendars/${encodeURIComponent(c.id)}/events?${q}`);
        if (!evRes.ok) return;
        const evItems = ((evRes.data as { items?: Array<{ id: string; status?: string; summary?: string; start?: { date?: string; dateTime?: string }; end?: { date?: string; dateTime?: string } }> })?.items || []);
        for (const e of evItems) {
          if (e.status === 'cancelled') continue;
          if (e.start?.date) {
            // Na API Google, end.date de evento dia inteiro é EXCLUSIVO; converte para data final inclusiva.
            const fimIncl = e.end?.date ? somarDiasISO(e.end.date, -1) : e.start.date;
            out.push({
              id: e.id,
              title: e.summary || '(sem título)',
              date: e.start.date,
              endDate: fimIncl > e.start.date ? fimIncl : null,
              time: null,
              end: null,
              calendar: c.summary || 'Google',
            });
          } else if (e.start?.dateTime) {
            const s = partesLocais(e.start.dateTime, timeZone);
            const f = e.end?.dateTime ? partesLocais(e.end.dateTime, timeZone) : null;
            out.push({ id: e.id, title: e.summary || '(sem título)', date: s.date, time: s.time, end: f?.time || null, calendar: c.summary || 'Google' });
          }
        }
      })
    );

    out.sort((a, b) => (a.date + (a.time || '00:00')).localeCompare(b.date + (b.time || '00:00')));
    await atualizarMetadadosConexao(db, userId, { email: tok.email, calendar_id: tok.calendarId, connected: true, needs_reconnect: false });
    return res.status(200).json({ events: out, email: tok.email, calendarId: tok.calendarId });
  }

  if (acao === 'sincronizar_tarefa') {
    const taskId = String(body.taskId || '').trim();
    const deleted = Boolean(body.deleted);
    const timeZone = fusoSeguro(body.timeZone);
    if (!taskId) return res.status(400).json({ erro: 'Identificador da tarefa ausente.' });

    // Menor privilégio: leitura e atualização de tasks usam estritamente o cliente JWT do usuário (com RLS).
    // Nunca faz fallback para service_role.
    const userDb = 'userDb' in deps ? deps.userDb : criarClienteUsuarioJWT(req.headers.authorization);
    if (!userDb) {
      return res.status(500).json({ erro: 'Configuração de segurança do servidor incompleta.' });
    }

    // Titularidade estrita: consulta a tarefa vinculada ao userId autenticado sob RLS.
    // Compatível tanto antes quanto depois da migração 022 (end_date, all_day).
    let { data: task, error: taskErr } = await userDb
      .from('tasks')
      .select('id, user_id, title, first_step, due_date, end_date, all_day, due_time, minutes, done_at, gcal_event_id')
      .eq('id', taskId)
      .eq('user_id', userId)
      .maybeSingle();
    if (taskErr) {
      const fb = await userDb
        .from('tasks')
        .select('id, user_id, title, first_step, due_date, due_time, minutes, done_at, gcal_event_id')
        .eq('id', taskId)
        .eq('user_id', userId)
        .maybeSingle();
      task = fb.data as typeof task;
      taskErr = fb.error;
    }

    if (taskErr) return res.status(503).json({ erro: 'Falha ao consultar a tarefa.' });
    if (!task && !deleted) {
      return res.status(404).json({ erro: 'Tarefa não encontrada para esta conta.', code: 'TASK_NOT_FOUND' });
    }

    const tok = await obterAccessTokenServidor(db, userId, fetchFn, deps.encryptionKey);
    if (!tok.ok) return res.status(tok.status).json({ erro: tok.erro, needsReconnect: tok.needsReconnect, code: tok.code });

    const calRes = await garantirCalendarioDito(db, fetchFn, userId, tok.accessToken, tok.calendarId, timeZone, tok.email);
    if (!calRes.ok) {
      return res.status(calRes.status).json({
        erro: calRes.erro,
        needsReconnect: calRes.needsReconnect,
        needsCalendarConfirm: Boolean(calRes.needsCalendarConfirm),
        code: calRes.code,
      });
    }

    const gcalIdAtual = (task?.gcal_event_id as string | null) || (deleted && typeof body.gcalEventId === 'string' ? body.gcalEventId : null);
    const ehDiaInteiro = Boolean((task as { all_day?: boolean } | null)?.all_day) || (Boolean((task as { end_date?: string | null } | null)?.end_date) && !task?.due_time);
    const dataFimInclusiva = ((task as { end_date?: string | null } | null)?.end_date || task?.due_date || null) as string | null;

    const ownerHash = hashProprietarioDito(userId);
    const linkConsulta = await lerVinculoEvento(db, userId, 'task', taskId);
    if (!linkConsulta.ok) {
      return res.status(503).json({ erro: linkConsulta.erro, code: 'GOOGLE_LINK_STORAGE_ERROR' });
    }
    const vinculo = linkConsulta.row;

    if (deleted || !task?.due_date || (!task?.due_time && !ehDiaInteiro)) {
      if (gcalIdAtual || vinculo?.event_id) {
        if (!vinculo || (gcalIdAtual && vinculo.event_id !== gcalIdAtual)) {
          return res.status(403).json({
            erro: 'Este evento não possui vínculo comprovado no servidor com esta tarefa e foi preservado na sua agenda.',
            code: 'GOOGLE_EVENT_OWNERSHIP_UNPROVEN',
          });
        }
        const eventIdRemover = vinculo.event_id;
        const calendarIdRemover = vinculo.calendar_id;
        const tit = await verificarTitularidadeEventoDito(fetchFn, tok.accessToken, calendarIdRemover, eventIdRemover, taskId, userId);
        if (tit.status === 'nao_pertence') {
          return res.status(403).json({
            erro: 'Este evento não pertence a esta tarefa do Dito e foi preservado na sua agenda.',
            code: 'GOOGLE_EVENT_NOT_OWNED',
          });
        }
        if (tit.status === 'sem_permissao_agenda') {
          const conf = erroConfirmacaoNovaAgenda();
          return res.status(conf.status).json({ erro: conf.erro, needsReconnect: false, needsCalendarConfirm: true, code: conf.code });
        }
        if (tit.status === 'erro') {
          return res.status(tit.httpStatus).json({ erro: tit.erro, needsReconnect: tit.needsReconnect, code: tit.code });
        }
        if (tit.status === 'valido') {
          const delRes = await chamarGoogleApi(
            fetchFn,
            tok.accessToken,
            `/calendars/${encodeURIComponent(calendarIdRemover)}/events/${encodeURIComponent(eventIdRemover)}`,
            { method: 'DELETE' }
          );
          if (!delRes.ok && delRes.httpStatus === 403) {
            const conf = erroConfirmacaoNovaAgenda();
            return res.status(conf.status).json({ erro: conf.erro, needsReconnect: false, needsCalendarConfirm: true, code: conf.code });
          }
          if (!delRes.ok && delRes.httpStatus !== 404 && delRes.httpStatus !== 410) {
            return res.status(delRes.status).json({ erro: delRes.erro, needsReconnect: delRes.needsReconnect, code: delRes.code });
          }
        }
        await removerVinculoEvento(db, userId, 'task', taskId);
      }
      if (task) {
        await userDb.from('tasks').update({ gcal_event_id: null }).eq('id', task.id).eq('user_id', userId);
      }
      return res.status(200).json({ ok: true, gcal_event_id: null });
    }

    const privateMetaTarefa = {
      ditoApp: 'dito',
      ditoManaged: 'true',
      ditoTaskId: String(task.id),
      ditoOwnerHash: ownerHash,
    };

    let eventPayload: Record<string, unknown>;
    if (ehDiaInteiro) {
      const fimIncl = dataFimInclusiva && dataFimInclusiva >= task.due_date ? dataFimInclusiva : task.due_date;
      // API Google exige end.date EXCLUSIVA para eventos de dia inteiro (+1 dia sobre a data final inclusiva).
      const endDateExclusiva = somarDiasISO(fimIncl, 1);
      eventPayload = {
        summary: `${task.done_at ? '✓ ' : ''}${task.title}`,
        description: task.first_step ? `Primeiro passo: ${task.first_step}` : 'Criado pelo Dito',
        start: { date: task.due_date },
        end: { date: endDateExclusiva },
        extendedProperties: { private: privateMetaTarefa },
      };
    } else {
      const [h, m] = String(task.due_time).slice(0, 5).split(':').map(Number);
      const endMin = h * 60 + m + (Number(task.minutes) || 30);
      const pad = (n: number) => String(n).padStart(2, '0');
      const endTime = endMin >= 24 * 60 ? '23:59' : `${pad(Math.floor(endMin / 60))}:${pad(endMin % 60)}`;
      eventPayload = {
        summary: `${task.done_at ? '✓ ' : ''}${task.title}`,
        description: task.first_step ? `Primeiro passo: ${task.first_step}` : 'Criado pelo Dito',
        start: { dateTime: `${task.due_date}T${String(task.due_time).slice(0, 5)}:00`, timeZone },
        end: { dateTime: `${task.due_date}T${endTime}:00`, timeZone },
        extendedProperties: { private: privateMetaTarefa },
      };
    }

    // Tarefa já possui gcal_event_id salvo, mas sem vínculo confiável no servidor: preserva sem editar/duplicar.
    if (gcalIdAtual && (!vinculo || vinculo.event_id !== gcalIdAtual)) {
      return res.status(403).json({
        erro: 'Este evento não possui vínculo comprovado no servidor com esta tarefa e foi preservado sem alterações.',
        code: 'GOOGLE_EVENT_OWNERSHIP_UNPROVEN',
      });
    }

    let vinculoAtivo = vinculo;

    // Se o vínculo existente aponta para outra agenda, remove o antigo (com titularidade validada) e recria na agenda atual.
    if (vinculoAtivo && vinculoAtivo.calendar_id !== calRes.calendarId) {
      const titAnt = await verificarTitularidadeEventoDito(fetchFn, tok.accessToken, vinculoAtivo.calendar_id, vinculoAtivo.event_id, String(task.id), userId);
      if (titAnt.status === 'nao_pertence') {
        return res.status(403).json({
          erro: 'O evento na agenda anterior não pertence a esta tarefa e foi preservado sem alterações.',
          code: 'GOOGLE_EVENT_NOT_OWNED',
        });
      }
      if (titAnt.status === 'valido') {
        const delAnt = await chamarGoogleApi(
          fetchFn,
          tok.accessToken,
          `/calendars/${encodeURIComponent(vinculoAtivo.calendar_id)}/events/${encodeURIComponent(vinculoAtivo.event_id)}`,
          { method: 'DELETE' }
        );
        if (!delAnt.ok && delAnt.httpStatus !== 404 && delAnt.httpStatus !== 410) {
          return res.status(delAnt.status).json({ erro: delAnt.erro, needsReconnect: delAnt.needsReconnect, code: delAnt.code });
        }
      }
      await removerVinculoEvento(db, userId, 'task', String(task.id));
      vinculoAtivo = null;
    }

    if (vinculoAtivo && vinculoAtivo.status === 'active') {
      const tit = await verificarTitularidadeEventoDito(fetchFn, tok.accessToken, vinculoAtivo.calendar_id, vinculoAtivo.event_id, String(task.id), userId);
      if (tit.status === 'nao_pertence') {
        return res.status(403).json({
          erro: 'O evento associado não pertence a esta tarefa do Dito e foi preservado sem alterações.',
          code: 'GOOGLE_EVENT_NOT_OWNED',
        });
      }
      if (tit.status === 'sem_permissao_agenda') {
        const conf = erroConfirmacaoNovaAgenda();
        return res.status(conf.status).json({ erro: conf.erro, needsReconnect: false, needsCalendarConfirm: true, code: conf.code });
      }
      if (tit.status === 'erro') {
        return res.status(tit.httpStatus).json({ erro: tit.erro, needsReconnect: tit.needsReconnect, code: tit.code });
      }
      if (tit.status === 'valido') {
        const upd = await chamarGoogleApi(
          fetchFn,
          tok.accessToken,
          `/calendars/${encodeURIComponent(vinculoAtivo.calendar_id)}/events/${encodeURIComponent(vinculoAtivo.event_id)}`,
          { method: 'PATCH', body: JSON.stringify(eventPayload) }
        );
        if (upd.ok) {
          if (vinculoAtivo.event_id !== gcalIdAtual) {
            await userDb.from('tasks').update({ gcal_event_id: vinculoAtivo.event_id }).eq('id', task.id).eq('user_id', userId);
          }
          return res.status(200).json({ ok: true, gcal_event_id: vinculoAtivo.event_id });
        }
        if (upd.httpStatus === 403) {
          const conf = erroConfirmacaoNovaAgenda();
          return res.status(conf.status).json({ erro: conf.erro, needsReconnect: false, needsCalendarConfirm: true, code: conf.code });
        }
        if (upd.httpStatus !== 404 && upd.httpStatus !== 410) {
          return res.status(upd.status).json({ erro: upd.erro, needsReconnect: upd.needsReconnect, code: upd.code });
        }
      }
      // Evento ausente no Google: libera vínculo para recriar com segurança abaixo.
      await removerVinculoEvento(db, userId, 'task', String(task.id));
    }

    // Criação com reserva atômica em google_event_links (proteção contra requisições simultâneas).
    const reserva = await reservarVinculoEvento(db, userId, 'task', String(task.id), calRes.calendarId);
    if (!reserva.ok) {
      return res.status(reserva.status).json({ erro: reserva.erro, code: reserva.code });
    }
    const eventIdReservado = reserva.eventId;

    const criado = await chamarGoogleApi(
      fetchFn,
      tok.accessToken,
      `/calendars/${encodeURIComponent(calRes.calendarId)}/events`,
      { method: 'POST', body: JSON.stringify({ ...eventPayload, id: eventIdReservado }) }
    );
    if (!criado.ok) {
      // Se o Google retornou 409 (evento com mesmo ID já existe), adota apenas se metadados privados conferirem.
      if (criado.httpStatus === 409) {
        const titDup = await verificarTitularidadeEventoDito(fetchFn, tok.accessToken, calRes.calendarId, eventIdReservado, String(task.id), userId);
        if (titDup.status === 'valido') {
          await ativarVinculoEvento(db, userId, 'task', String(task.id), calRes.calendarId, eventIdReservado);
          await userDb.from('tasks').update({ gcal_event_id: eventIdReservado }).eq('id', task.id).eq('user_id', userId);
          return res.status(200).json({ ok: true, gcal_event_id: eventIdReservado, adopted: true });
        }
        return res.status(403).json({
          erro: 'Já existe um evento com este identificador que não pôde ser confirmado como desta tarefa.',
          code: 'GOOGLE_EVENT_OWNERSHIP_UNPROVEN',
        });
      }
      await removerVinculoEvento(db, userId, 'task', String(task.id));
      if (criado.httpStatus === 403 || criado.httpStatus === 404) {
        const conf = erroConfirmacaoNovaAgenda();
        return res.status(conf.status).json({ erro: conf.erro, needsReconnect: false, needsCalendarConfirm: true, code: conf.code });
      }
      return res.status(criado.status).json({ erro: criado.erro, needsReconnect: criado.needsReconnect, code: criado.code });
    }

    const novoEventId = String((criado.data as { id?: string })?.id || eventIdReservado);
    await ativarVinculoEvento(db, userId, 'task', String(task.id), calRes.calendarId, novoEventId);
    await userDb.from('tasks').update({ gcal_event_id: novoEventId }).eq('id', task.id).eq('user_id', userId);
    return res.status(200).json({ ok: true, gcal_event_id: novoEventId });
  }

  if (acao === 'criar_aniversario') {
    const nome = String(body.nome || '').trim().slice(0, 120);
    const data = String(body.data || '').trim();
    const timeZone = fusoSeguro(body.timeZone);
    if (!nome || !/^\d{4}-\d{2}-\d{2}$/.test(data)) {
      return res.status(400).json({ erro: 'Informe nome e data válidos.' });
    }

    const tok = await obterAccessTokenServidor(db, userId, fetchFn, deps.encryptionKey);
    if (!tok.ok) return res.status(tok.status).json({ erro: tok.erro, needsReconnect: tok.needsReconnect, code: tok.code });

    const calRes = await garantirCalendarioDito(db, fetchFn, userId, tok.accessToken, tok.calendarId, timeZone, tok.email);
    if (!calRes.ok) {
      return res.status(calRes.status).json({
        erro: calRes.erro,
        needsReconnect: calRes.needsReconnect,
        needsCalendarConfirm: Boolean(calRes.needsCalendarConfirm),
        code: calRes.code,
      });
    }

    const ownerHash = hashProprietarioDito(userId);
    const ditoBirthdayKey = hashAniversarioDito(userId, nome, data);

    // Prevenção de duplicidade de aniversários via propriedade privada determinística.
    const qAniv = new URLSearchParams({ privateExtendedProperty: `ditoBirthdayKey=${ditoBirthdayKey}`, maxResults: '3' });
    const buscaAniv = await chamarGoogleApi(
      fetchFn,
      tok.accessToken,
      `/calendars/${encodeURIComponent(calRes.calendarId)}/events?${qAniv.toString()}`
    );
    if (!buscaAniv.ok) {
      if (buscaAniv.httpStatus === 403 || buscaAniv.httpStatus === 404) {
        const conf = erroConfirmacaoNovaAgenda();
        return res.status(conf.status).json({ erro: conf.erro, needsReconnect: false, needsCalendarConfirm: true, code: conf.code });
      }
      return res.status(buscaAniv.status).json({ erro: buscaAniv.erro, needsReconnect: buscaAniv.needsReconnect, code: buscaAniv.code });
    }
    const anivExistentes = (buscaAniv.data as { items?: Array<{ id?: string; status?: string; extendedProperties?: { private?: Record<string, string | undefined> } }> })?.items || [];
    const anivAtivo = anivExistentes.find((ev) => ev.id && ev.status !== 'cancelled' && eventoPertenceAoDito(ev, null, userId));
    if (anivAtivo?.id) {
      return res.status(200).json({ ok: true, gcal_event_id: anivAtivo.id, duplicatePrevented: true });
    }

    const fim = new Date(`${data}T12:00:00Z`);
    fim.setUTCDate(fim.getUTCDate() + 1);
    const pad = (n: number) => String(n).padStart(2, '0');
    const fimStr = `${fim.getUTCFullYear()}-${pad(fim.getUTCMonth() + 1)}-${pad(fim.getUTCDate())}`;

    const criado = await chamarGoogleApi(
      fetchFn,
      tok.accessToken,
      `/calendars/${encodeURIComponent(calRes.calendarId)}/events`,
      {
        method: 'POST',
        body: JSON.stringify({
          summary: `Aniversário de ${nome}`,
          description: 'Criado pelo Dito',
          start: { date: data },
          end: { date: fimStr },
          recurrence: ['RRULE:FREQ=YEARLY'],
          transparency: 'transparent',
          reminders: { useDefault: false, overrides: [{ method: 'popup', minutes: 9 * 60 }] },
          extendedProperties: {
            private: {
              ditoApp: 'dito',
              ditoManaged: 'true',
              ditoOrigem: 'aniversario',
              ditoOwnerHash: ownerHash,
              ditoBirthdayKey,
            },
          },
        }),
      }
    );
    if (!criado.ok) {
      if (criado.httpStatus === 403 || criado.httpStatus === 404) {
        const conf = erroConfirmacaoNovaAgenda();
        return res.status(conf.status).json({ erro: conf.erro, needsReconnect: false, needsCalendarConfirm: true, code: conf.code });
      }
      return res.status(criado.status).json({ erro: criado.erro, needsReconnect: criado.needsReconnect, code: criado.code });
    }
    return res.status(200).json({ ok: true, gcal_event_id: String((criado.data as { id?: string })?.id || '') || null });
  }

  return res.status(400).json({ erro: 'Ação inválida.' });
}

export default async function handler(req: Req, res: Res) {
  return processarGoogleToken(req, res);
}
