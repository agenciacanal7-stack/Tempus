// API de Controles de Privacidade e Dados do Usuário (Etapa 1.8 — LGPD).
// - Exportação autenticada exclusivamente dos dados da própria conta (zero tokens, senhas, chaves, terceiros ou logs admin).
// - Sem links públicos e sem envio de dados à IA.
// - Solicitação de exclusão com confirmação explícita, reautenticação recente, anti-duplicação e estado real (sem exclusão destrutiva em contas reais).
// - Revogação de integrações autorizadas sem apagar compromissos externos do Google Agenda.
import { type SupabaseClient } from '@supabase/supabase-js';
import { criarClienteServico, extrairBearerJwt, verificarAcessoConta } from './_controle.js';

export const config = { maxDuration: 30 };

export type PrivacidadeReq = {
  method?: string;
  headers: Record<string, string | string[] | undefined>;
  body?: unknown;
  query?: Record<string, string | string[] | undefined>;
};

export type PrivacidadeRes = {
  setHeader?: (name: string, value: string) => void;
  status: (n: number) => { json: (b: unknown) => void };
};

export type PrivacidadeDeps = {
  db?: SupabaseClient;
  agoraMs?: number;
};

export const FRASE_CONFIRMACAO_EXCLUSAO = 'EXCLUIR MINHA CONTA';
export const JANELA_REAUTENTICACAO_MS = 15 * 60 * 1000; // 15 minutos
const REQUEST_ID_RE = /^[A-Za-z0-9_-]{8,128}$/;
const MOTIVOS_PERMITIDOS = new Set([
  'nao_uso_mais',
  'privacidade',
  'troca_ferramenta',
  'outro',
]);

const CHAVES_SENSIVEIS_RE =
  /(?:^|_)(?:token|access_token|refresh_token|id_token|password|passwd|senha|secret|private_key|chave_privada|p256dh|auth|service_role|grant_offline|admin_audit_log|api_key|apikey)(?:$|_)/i;

function aplicarCabecalhosSeguros(res: PrivacidadeRes) {
  if (typeof res.setHeader === 'function') {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Vary', 'Authorization');
  }
}

function erroTabelaInexistente(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { code?: unknown; message?: unknown };
  const code = String(e.code || '');
  const msg = String(e.message || '').toLowerCase();
  return code === '42P01' || code === 'PGRST205' || msg.includes('does not exist') || msg.includes('could not find the table');
}

function extrairIatJwtVerificado(jwt: string): number | null {
  try {
    const partes = jwt.split('.');
    if (partes.length !== 3) return null;
    const b64 = partes[1].replace(/-/g, '+').replace(/_/g, '/');
    const pad = b64.length % 4 === 0 ? '' : '='.repeat(4 - (b64.length % 4));
    const parsed = JSON.parse(Buffer.from(b64 + pad, 'base64').toString('utf8')) as { iat?: unknown };
    if (typeof parsed.iat === 'number' && Number.isFinite(parsed.iat) && parsed.iat > 1577836800) {
      return Math.floor(parsed.iat * 1000);
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Avalia se a conta possui autenticação recente (reautenticação <= 15 min).
 * Usa last_sign_in_at do servidor Auth ou iat do JWT verificado — nunca relógio confiável do cliente.
 */
export function verificarReautenticacaoRecente(
  user: { last_sign_in_at?: string | null },
  jwtVerificado: string,
  agoraMs: number,
  reautenticadoEmOverrideMs?: number | null
): { ok: true; reautenticadoEmIso: string } | { ok: false; erro: string } {
  const candidatos: number[] = [];
  if (user.last_sign_in_at) {
    const ms = Date.parse(user.last_sign_in_at);
    if (Number.isFinite(ms)) candidatos.push(ms);
  }
  const iatMs = extrairIatJwtVerificado(jwtVerificado);
  if (iatMs !== null) candidatos.push(iatMs);
  if (typeof reautenticadoEmOverrideMs === 'number' && Number.isFinite(reautenticadoEmOverrideMs)) {
    // Aceita timestamp explícito apenas se não exceder o relógio do servidor
    if (reautenticadoEmOverrideMs <= agoraMs + 60_000) candidatos.push(reautenticadoEmOverrideMs);
  }

  const maisRecente = candidatos.length ? Math.max(...candidatos) : null;
  if (maisRecente === null || maisRecente > agoraMs + 60_000) {
    return {
      ok: false,
      erro: 'Reautenticação necessária para continuar. Entre novamente na sua conta e tente outra vez.',
    };
  }
  if (agoraMs - maisRecente > JANELA_REAUTENTICACAO_MS) {
    return {
      ok: false,
      erro: 'Sua confirmação de identidade expirou (limite de 15 minutos). Reautentique-se para solicitar a exclusão.',
    };
  }
  return { ok: true, reautenticadoEmIso: new Date(maisRecente).toISOString() };
}

/**
 * Remove recursivamente quaisquer campos sensíveis (tokens, senhas, chaves privadas, segredos push)
 * antes de retornar o pacote de exportação ao titular.
 */
export function sanitizarPacoteExportacao<T>(valor: T): T {
  if (Array.isArray(valor)) {
    return valor.map((item) => sanitizarPacoteExportacao(item)) as unknown as T;
  }
  if (valor && typeof valor === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(valor as Record<string, unknown>)) {
      if (CHAVES_SENSIVEIS_RE.test(k)) continue;
      out[k] = sanitizarPacoteExportacao(v);
    }
    return out as T;
  }
  return valor;
}

function lerBodyJson(req: PrivacidadeReq): { ok: true; body: Record<string, unknown> } | { ok: false; erro: string } {
  if (req.body === undefined || req.body === null) return { ok: true, body: {} };
  let parsed: unknown = req.body;
  if (typeof req.body === 'string') {
    if (!req.body.trim()) return { ok: true, body: {} };
    try {
      parsed = JSON.parse(req.body);
    } catch {
      return { ok: false, erro: 'JSON inválido na requisição.' };
    }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, erro: 'O corpo da requisição deve ser um objeto JSON.' };
  }
  return { ok: true, body: parsed as Record<string, unknown> };
}

function classificarTipoDispositivo(endpoint: string): string {
  const ep = String(endpoint || '');
  if (ep.startsWith('ntfy:')) return 'iPhone (ntfy)';
  if (ep.startsWith('desktop:')) return 'Mac (app)';
  return 'Navegador / Android (Web Push)';
}

export async function processarPrivacidade(req: PrivacidadeReq, res: PrivacidadeRes, deps?: PrivacidadeDeps) {
  aplicarCabecalhosSeguros(res);

  const metodo = String(req.method || '').toUpperCase();
  if (metodo !== 'GET' && metodo !== 'POST') {
    return res.status(405).json({ erro: 'Método não permitido.', code: 'METHOD_NOT_ALLOWED' });
  }

  const db = deps?.db ?? criarClienteServico();
  if (!db) {
    return res.status(503).json({ erro: 'Serviço indisponível no momento.', code: 'SERVICE_UNAVAILABLE' });
  }

  const agoraMs = typeof deps?.agoraMs === 'number' ? deps.agoraMs : Date.now();
  const acesso = await verificarAcessoConta(db, req.headers.authorization, { agoraMs });
  if (!acesso.ok) {
    return res.status(acesso.httpStatus).json({ erro: acesso.erro, code: acesso.status.toUpperCase() });
  }

  const user = acesso.user;
  const jwt = extrairBearerJwt(req.headers.authorization);

  // Bloqueio estrito entre contas: qualquer tentativa de apontar outro user_id em query ou body é negada.
  const queryUidRaw = Array.isArray(req.query?.user_id) ? req.query?.user_id[0] : req.query?.user_id;
  if (queryUidRaw && String(queryUidRaw).trim() !== user.id) {
    return res.status(403).json({
      erro: 'Acesso negado: você só pode consultar ou gerenciar dados da própria conta.',
      code: 'FORBIDDEN_CROSS_ACCOUNT',
    });
  }

  if (metodo === 'GET') {
    const [googleRes, subsRes, solRes] = await Promise.all([
      db.from('google_tokens').select('user_id, updated_at').eq('user_id', user.id).maybeSingle(),
      db.from('push_subscriptions').select('id, endpoint, tz, created_at').eq('user_id', user.id),
      db.from('solicitacoes_privacidade')
        .select('id, tipo, status, confirmacao_explicita, reautenticado_em, motivo_categoria, escopo, etapas_estado, criado_em, atualizado_em, concluido_em')
        .eq('user_id', user.id)
        .order('criado_em', { ascending: false })
        .limit(20),
    ]);

    const tabelaAusente = Boolean(solRes.error && erroTabelaInexistente(solRes.error));
    if (solRes.error && !tabelaAusente) {
      return res.status(503).json({ erro: 'Não foi possível carregar suas solicitações de privacidade.', code: 'PRIVACY_READ_ERROR' });
    }

    const dispositivos = Array.isArray(subsRes.data)
      ? subsRes.data.map((s: { id: string; endpoint: string; tz?: string; created_at?: string }) => ({
          id: s.id,
          tipo: classificarTipoDispositivo(s.endpoint),
          tz: s.tz || 'America/Sao_Paulo',
          criado_em: s.created_at || null,
        }))
      : [];

    const solicitacoes = !tabelaAusente && Array.isArray(solRes.data) ? solRes.data : [];
    const exclusaoAtiva = solicitacoes.find(
      (s: { tipo?: string; status?: string }) =>
        s.tipo === 'exclusao_conta' && (s.status === 'pendente' || s.status === 'em_analise' || s.status === 'em_execucao')
    ) || null;

    return res.status(200).json({
      conta: {
        email: acesso.email,
        plano: acesso.plano.nome,
      },
      integracoes: {
        google_agenda: {
          conectado: Boolean(googleRes.data && !googleRes.error),
          atualizado_em: (googleRes.data as { updated_at?: string } | null)?.updated_at || null,
          observacao_exclusao: 'Desconectar ou excluir a conta no Dito não apaga compromissos externos já salvos no seu Google Agenda.',
        },
        dispositivos_notificacao: dispositivos,
      },
      exclusao_ativa: exclusaoAtiva,
      solicitacoes,
      migration_pendente: tabelaAusente,
    });
  }

  // POST
  const parsed = lerBodyJson(req);
  if (!parsed.ok) {
    return res.status(400).json({ erro: parsed.erro, code: 'INVALID_JSON' });
  }
  const b = parsed.body;

  if (b.user_id !== undefined && String(b.user_id).trim() !== user.id) {
    return res.status(403).json({
      erro: 'Acesso negado: operações de privacidade só podem ser executadas para a própria conta.',
      code: 'FORBIDDEN_CROSS_ACCOUNT',
    });
  }

  const acao = typeof b.acao === 'string' ? b.acao.trim() : '';

  if (acao === 'exportar_dados') {
    // Exportação autenticada exclusivamente da própria conta, sem links públicos e sem envio à IA.
    const [tasksRes, settingsRes, itensRes, usoRes, subsRes, googleRes] = await Promise.all([
      db.from('tasks').select('id, title, done_at, due_date, due_time, priority, notes, tags, created_at, updated_at').eq('user_id', user.id),
      db.from('settings').select('theme, mode, auto_mode, daily_limit, hyperfocus_min, meal_times, sounds, agua_meta_ml, remedios, prefs, updated_at').eq('user_id', user.id).maybeSingle(),
      db.from('itens').select('id, tipo, dados, created_at, updated_at').eq('user_id', user.id),
      db.from('uso_diario').select('dia, aberturas, minutos_uso, voz_usos, ia_usos, telas').eq('user_id', user.id).order('dia', { ascending: false }).limit(365),
      db.from('push_subscriptions').select('id, endpoint, tz, created_at').eq('user_id', user.id),
      db.from('google_tokens').select('updated_at').eq('user_id', user.id).maybeSingle(),
    ]);

    if (tasksRes.error || settingsRes.error) {
      return res.status(503).json({
        erro: 'Não foi possível reunir todos os dados da sua conta agora. Tente novamente em instantes.',
        code: 'EXPORT_INCOMPLETE',
      });
    }

    const tarefas = Array.isArray(tasksRes.data) ? tasksRes.data : [];
    const itens = Array.isArray(itensRes.data) ? itensRes.data : [];
    const usoDiario = Array.isArray(usoRes.data) ? usoRes.data : [];
    const dispositivos = Array.isArray(subsRes.data)
      ? subsRes.data.map((s: { id: string; endpoint: string; tz?: string; created_at?: string }) => ({
          id: s.id,
          tipo: classificarTipoDispositivo(s.endpoint),
          tz: s.tz || 'America/Sao_Paulo',
          criado_em: s.created_at || null,
        }))
      : [];

    const pacoteBruto = {
      formato: 'dito-exportacao-titular-v1',
      gerado_em: new Date(agoraMs).toISOString(),
      aviso_seguranca:
        'Este arquivo contém apenas os dados pessoais da sua própria conta no Dito. Tokens, senhas, chaves privadas, dados de terceiros e registros administrativos foram excluídos.',
      titular: {
        email: acesso.email,
        plano: acesso.plano.nome,
      },
      preferencias_e_configuracoes: settingsRes.data || null,
      tarefas,
      itens,
      uso_diario: usoDiario,
      integracoes_metadados: {
        google_agenda_conectado: Boolean(googleRes.data && !googleRes.error),
        google_agenda_atualizado_em: (googleRes.data as { updated_at?: string } | null)?.updated_at || null,
        dispositivos_notificacao: dispositivos,
      },
    };

    const exportacao = sanitizarPacoteExportacao(pacoteBruto);

    // Registra somente metadados de rastreabilidade (nunca salva o conteúdo exportado).
    const requestId = typeof b.request_id === 'string' && REQUEST_ID_RE.test(b.request_id.trim()) ? b.request_id.trim() : null;
    await db
      .from('solicitacoes_privacidade')
      .insert({
        user_id: user.id,
        tipo: 'exportacao',
        status: 'concluida',
        confirmacao_explicita: true,
        request_id: requestId,
        escopo: {
          tarefas: tarefas.length,
          itens: itens.length,
          uso_diario: usoDiario.length,
          dispositivos: dispositivos.length,
          enviado_para_ia: false,
          link_publico: false,
        },
        etapas_estado: { entrega_direta_autenticada: 'concluida' },
        concluido_em: new Date(agoraMs).toISOString(),
      })
      .then(() => undefined, () => undefined);

    return res.status(200).json({
      ok: true,
      nome_arquivo: `dito-meus-dados-${new Date(agoraMs).toISOString().slice(0, 10)}.json`,
      exportacao,
    });
  }

  if (acao === 'solicitar_exclusao') {
    const confirmacaoExplicita = b.confirmacao_explicita === true;
    const frase = typeof b.frase_confirmacao === 'string' ? b.frase_confirmacao.trim().toUpperCase() : '';
    if (!confirmacaoExplicita || frase !== FRASE_CONFIRMACAO_EXCLUSAO) {
      return res.status(400).json({
        erro: `Confirmação explícita obrigatória: marque a caixa de ciência e digite "${FRASE_CONFIRMACAO_EXCLUSAO}".`,
        code: 'CONFIRMATION_REQUIRED',
      });
    }

    const reauth = verificarReautenticacaoRecente(user, jwt, agoraMs);
    if (!reauth.ok) {
      return res.status(403).json({
        erro: reauth.erro,
        code: 'REAUTH_REQUIRED',
      });
    }

    const requestIdRaw = typeof b.request_id === 'string' ? b.request_id.trim() : '';
    if (b.request_id !== undefined && !REQUEST_ID_RE.test(requestIdRaw)) {
      return res.status(400).json({ erro: 'request_id inválido.', code: 'INVALID_REQUEST_ID' });
    }
    const requestId = requestIdRaw || null;

    const motivoRaw = typeof b.motivo_categoria === 'string' ? b.motivo_categoria.trim().toLowerCase() : '';
    const motivoCategoria = MOTIVOS_PERMITIDOS.has(motivoRaw) ? motivoRaw : null;

    // Verifica duplicação aberta antes de inserir (fail-closed em erro de banco).
    const { data: existentes, error: existErr } = await db
      .from('solicitacoes_privacidade')
      .select('id, status, criado_em, request_id')
      .eq('user_id', user.id)
      .eq('tipo', 'exclusao_conta')
      .in('status', ['pendente', 'em_analise', 'em_execucao'])
      .limit(1);

    if (existErr) {
      const code = erroTabelaInexistente(existErr) ? 'MIGRATION_029_REQUIRED' : 'PRIVACY_DB_ERROR';
      return res.status(503).json({
        erro:
          code === 'MIGRATION_029_REQUIRED'
            ? 'O registro de solicitações de exclusão requer a aplicação da migration 029 no banco. Seus dados não foram alterados.'
            : 'Não foi possível registrar a solicitação agora. Nenhum dado foi excluído.',
        code,
      });
    }

    if (Array.isArray(existentes) && existentes.length > 0) {
      return res.status(409).json({
        erro: 'Já existe uma solicitação de exclusão em andamento para esta conta.',
        code: 'DUPLICATE_REQUEST',
        solicitacao_existente: existentes[0],
      });
    }

    if (requestId) {
      const { data: dupReq } = await db
        .from('solicitacoes_privacidade')
        .select('id, status')
        .eq('request_id', requestId)
        .maybeSingle();
      if (dupReq) {
        return res.status(409).json({
          erro: 'Solicitação duplicada detectada pelo identificador de requisição.',
          code: 'DUPLICATE_REQUEST',
          solicitacao_existente: dupReq,
        });
      }
    }

    const escopo = {
      banco: true,
      arquivos: true,
      sessoes: true,
      integracoes: true,
      backups: 'expiracao_automatica_janela_retencao',
      dispositivos: true,
      pendencias_offline: true,
      google_agenda_externo_preservado: true,
    };

    const etapasEstado = {
      banco: 'pendente',
      arquivos: 'pendente',
      sessoes: 'pendente',
      integracoes: 'pendente',
      backups: 'retencao_temporaria_ate_expiracao',
      dispositivos: 'pendente',
      pendencias_offline: 'requer_acao_no_dispositivo',
      google_agenda_externo: 'nao_apagado_automaticamente',
    };

    const { data: criada, error: insErr } = await db
      .from('solicitacoes_privacidade')
      .insert({
        user_id: user.id,
        tipo: 'exclusao_conta',
        status: 'pendente',
        confirmacao_explicita: true,
        reautenticado_em: reauth.reautenticadoEmIso,
        motivo_categoria: motivoCategoria,
        request_id: requestId,
        escopo,
        etapas_estado: etapasEstado,
      })
      .select('id, tipo, status, confirmacao_explicita, reautenticado_em, escopo, etapas_estado, criado_em, atualizado_em')
      .single();

    if (insErr || !criada) {
      const dupCode = String((insErr as { code?: unknown } | null)?.code || '') === '23505';
      return res.status(dupCode ? 409 : 503).json({
        erro: dupCode
          ? 'Já existe uma solicitação de exclusão aberta para esta conta.'
          : 'Não foi possível registrar a solicitação de exclusão. Seus dados permanecem preservados.',
        code: dupCode ? 'DUPLICATE_REQUEST' : 'PRIVACY_DB_ERROR',
      });
    }

    return res.status(201).json({
      ok: true,
      mensagem:
        'Solicitação registrada com status PENDENTE. Seus dados ainda NÃO foram excluídos; você pode acompanhar o andamento ou cancelar enquanto ela estiver pendente. Compromissos externos do Google Agenda não serão apagados automaticamente.',
      solicitacao: criada,
    });
  }

  if (acao === 'cancelar_exclusao') {
    const solicitacaoId = typeof b.solicitacao_id === 'string' ? b.solicitacao_id.trim() : '';
    if (!solicitacaoId) {
      return res.status(400).json({ erro: 'Informe o identificador da solicitação.', code: 'INVALID_INPUT' });
    }

    const { data: alvo, error: getErr } = await db
      .from('solicitacoes_privacidade')
      .select('id, user_id, tipo, status')
      .eq('id', solicitacaoId)
      .maybeSingle();

    if (getErr) {
      return res.status(503).json({ erro: 'Não foi possível consultar a solicitação.', code: 'PRIVACY_DB_ERROR' });
    }
    if (!alvo) {
      return res.status(404).json({ erro: 'Solicitação não encontrada.', code: 'NOT_FOUND' });
    }
    if (alvo.user_id !== user.id) {
      return res.status(403).json({ erro: 'Você não pode alterar solicitações de outra conta.', code: 'FORBIDDEN_CROSS_ACCOUNT' });
    }
    if (alvo.tipo !== 'exclusao_conta' || (alvo.status !== 'pendente' && alvo.status !== 'em_analise')) {
      return res.status(409).json({
        erro: 'Somente solicitações pendentes ou em análise podem ser canceladas.',
        code: 'INVALID_STATE',
      });
    }

    const { data: atualizada, error: updErr } = await db
      .from('solicitacoes_privacidade')
      .update({
        status: 'cancelada',
        atualizado_em: new Date(agoraMs).toISOString(),
      })
      .eq('id', solicitacaoId)
      .eq('user_id', user.id)
      .select('id, tipo, status, atualizado_em')
      .single();

    if (updErr || !atualizada) {
      return res.status(503).json({ erro: 'Não foi possível cancelar a solicitação agora.', code: 'PRIVACY_DB_ERROR' });
    }

    return res.status(200).json({
      ok: true,
      mensagem: 'Solicitação de exclusão cancelada. Sua conta e seus dados continuam preservados.',
      solicitacao: atualizada,
    });
  }

  if (acao === 'revogar_integracao') {
    const integracao = typeof b.integracao === 'string' ? b.integracao.trim().toLowerCase() : '';
    if (integracao !== 'google_agenda' && integracao !== 'notificacoes_push') {
      return res.status(400).json({ erro: 'Integração inválida para revogação.', code: 'INVALID_INPUT' });
    }

    if (integracao === 'google_agenda') {
      const { error } = await db.from('google_tokens').delete().eq('user_id', user.id);
      if (error) {
        return res.status(503).json({ erro: 'Não foi possível revogar a integração com o Google Agenda.', code: 'REVOKE_FAILED' });
      }
      await db
        .from('solicitacoes_privacidade')
        .insert({
          user_id: user.id,
          tipo: 'revogacao_integracao',
          status: 'concluida',
          confirmacao_explicita: true,
          escopo: { integracao: 'google_agenda', google_agenda_externo_preservado: true },
          etapas_estado: { token_dito_removido: 'concluida', google_agenda_externo: 'nao_apagado_automaticamente' },
          concluido_em: new Date(agoraMs).toISOString(),
        })
        .then(() => undefined, () => undefined);

      return res.status(200).json({
        ok: true,
        integracao: 'google_agenda',
        mensagem:
          'Autorização do Google Agenda revogada no Dito. Compromissos já criados no seu Google Agenda externo não foram apagados.',
      });
    }

    const { error } = await db.from('push_subscriptions').delete().eq('user_id', user.id);
    if (error) {
      return res.status(503).json({ erro: 'Não foi possível remover as autorizações de notificação.', code: 'REVOKE_FAILED' });
    }
    await db
      .from('solicitacoes_privacidade')
      .insert({
        user_id: user.id,
        tipo: 'revogacao_integracao',
        status: 'concluida',
        confirmacao_explicita: true,
        escopo: { integracao: 'notificacoes_push' },
        etapas_estado: { dispositivos_notificacao: 'concluida' },
        concluido_em: new Date(agoraMs).toISOString(),
      })
      .then(() => undefined, () => undefined);

    return res.status(200).json({
      ok: true,
      integracao: 'notificacoes_push',
      mensagem: 'Notificações push revogadas para todos os aparelhos desta conta.',
    });
  }

  return res.status(400).json({ erro: 'Ação de privacidade inválida.', code: 'INVALID_ACTION' });
}

export default async function handler(req: PrivacidadeReq, res: PrivacidadeRes) {
  return processarPrivacidade(req, res);
}
