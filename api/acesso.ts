// Controle de acesso por convite, termômetro de uso (sem conteúdo privado), feedback e erros.
// Menor privilégio: feedbacks, erros sanitizados e leitura de avisos_globais usam cliente JWT (RLS ativo).
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  DONO_EMAIL, criarClienteServico, criarClienteUsuarioJWT, diaHoje, normalizarPlano, sanitizarDiagnosticoErro, sanitizarFeedback, verificarAcessoConta,
} from './_controle.js';
import { resolverPlanoEfetivoConta } from './_planos.js';
import { emitirGrantOfflineAssinado } from './_grant_offline.js';

type Req = {
  method?: string;
  headers: Record<string, string | string[] | undefined>;
  query?: Record<string, string | string[] | undefined>;
  body?: unknown;
};
type Res = { status: (n: number) => { json: (b: unknown) => void } };

const JANELA_OFFLINE_MS = 72 * 60 * 60 * 1000;

export function avisoVisivelParaUsuario(
  aviso: { destino?: string | null; destino_user_id?: string | null } | null | undefined,
  usuario: { id?: string | null; email?: string | null; emailVerificado?: boolean } | null | undefined,
): boolean {
  if (!aviso || !usuario?.id) return false;
  const destino = String(aviso.destino || '').trim().toLowerCase();
  if (destino === 'todos') return true;
  if (aviso.destino_user_id) return aviso.destino_user_id === usuario.id;
  if (!destino) return false;
  const emailUsuario = String(usuario.email || '').trim().toLowerCase();
  return Boolean(usuario.emailVerificado && emailUsuario && destino === emailUsuario);
}

function lerBody(req: Req): Record<string, unknown> {
  if (!req.body) return {};
  if (typeof req.body === 'string') {
    try { return JSON.parse(req.body); } catch { return {}; }
  }
  return req.body as Record<string, unknown>;
}

function lerHeader(req: Req, nome: string): string {
  const alvo = nome.toLowerCase();
  for (const [k, v] of Object.entries(req.headers || {})) {
    if (k.toLowerCase() === alvo) {
      const val = Array.isArray(v) ? v[0] : v;
      return typeof val === 'string' ? val.trim() : '';
    }
  }
  return '';
}

function sanitizarDeviceId(bruto: string): string {
  const limpo = String(bruto || '').trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
  return limpo.length >= 8 ? limpo : '';
}

function decodificarHeaderGeo(bruto: string, max: number): string {
  if (!bruto) return '';
  try {
    return decodeURIComponent(bruto).trim().slice(0, max);
  } catch {
    return bruto.trim().slice(0, max);
  }
}

function lerLocalizacaoVercel(req: Req): { cidade: string; estado: string; pais: string } {
  return {
    cidade: decodificarHeaderGeo(lerHeader(req, 'x-vercel-ip-city'), 120),
    estado: decodificarHeaderGeo(lerHeader(req, 'x-vercel-ip-country-region'), 60),
    pais: decodificarHeaderGeo(lerHeader(req, 'x-vercel-ip-country'), 10).toUpperCase(),
  };
}

function descreverAparelho(ua: string, aparelho: string): string {
  const u = (ua || '').toLowerCase();
  const a = (aparelho || '').toLowerCase();
  if (u.includes('tempusdesktop') || a.includes('mac')) return 'Dito para Mac';
  if (u.includes('tempusios') || a === 'iphone' || a.includes('ios')) return 'Dito para iPhone';
  const nav = u.includes('edg/')
    ? 'Edge'
    : u.includes('chrome/') && !u.includes('edg/')
      ? 'Chrome'
      : u.includes('firefox/')
        ? 'Firefox'
        : u.includes('safari/') && !u.includes('chrome/')
          ? 'Safari'
          : 'Navegador';
  const so = u.includes('iphone')
    ? 'iPhone'
    : u.includes('ipad')
      ? 'iPad'
      : u.includes('android')
        ? 'Android'
        : u.includes('mac os')
          ? 'Mac'
          : u.includes('windows')
            ? 'Windows'
            : u.includes('linux')
              ? 'Linux'
              : 'Web';
  return `${nav} no ${so}`.slice(0, 120);
}

function ehTabelaSessoesAusente(err: unknown): boolean {
  const e = err as { code?: unknown; message?: unknown } | null;
  const txt = `${String(e?.code || '')} ${String(e?.message || '')}`.toLowerCase();
  return txt.includes('42p01') || txt.includes('pgrst205') || txt.includes('sessoes_dispositivos');
}

async function registrarSessaoDispositivo(
  db: SupabaseClient,
  req: Req,
  userId: string,
  aparelho: string,
  versao: string,
): Promise<{ revogado: boolean }> {
  const deviceId = sanitizarDeviceId(lerHeader(req, 'x-dito-device-id'));
  if (!deviceId) return { revogado: false };
  try {
    const { data: existente, error: selErr } = await db
      .from('sessoes_dispositivos')
      .select('id, revogado_em, cidade, estado, pais')
      .eq('user_id', userId)
      .eq('device_id', deviceId)
      .maybeSingle();
    if (selErr) {
      if (ehTabelaSessoesAusente(selErr)) return { revogado: false };
      return { revogado: false };
    }
    if (existente?.revogado_em) return { revogado: true };

    const geo = lerLocalizacaoVercel(req);
    const ua = lerHeader(req, 'user-agent');
    const descricao = descreverAparelho(ua, aparelho);
    const payload = {
      user_id: userId,
      device_id: deviceId,
      aparelho: (aparelho || 'web').slice(0, 40),
      descricao,
      versao_app: (versao || '').slice(0, 40),
      cidade: geo.cidade || (typeof existente?.cidade === 'string' ? existente.cidade : ''),
      estado: geo.estado || (typeof existente?.estado === 'string' ? existente.estado : ''),
      pais: geo.pais || (typeof existente?.pais === 'string' ? existente.pais : ''),
      ultimo_acesso: new Date().toISOString(),
    };
    await db.from('sessoes_dispositivos').upsert(payload, { onConflict: 'user_id,device_id' });
    return { revogado: false };
  } catch {
    return { revogado: false };
  }
}

export async function processarAcesso(
  req: Req,
  res: Res,
  deps: { db?: SupabaseClient; userDb?: SupabaseClient | null } = {}
) {
  const db = deps.db ?? criarClienteServico();
  if (!db) return res.status(500).json({ erro: 'Configuração do servidor incompleta.' });
  const obterUserDb = () => (deps.userDb !== undefined ? deps.userDb : (deps.db ?? criarClienteUsuarioJWT(req.headers.authorization)));

  if (req.method === 'POST') {
    const b = lerBody(req);
    const acao = String(b.acao || '');

    if (acao === 'pedir') {
      const nome = String(b.nome || '').trim().slice(0, 120);
      const email = String(b.email || '').trim().toLowerCase().slice(0, 160);
      const plataforma = ['android', 'iphone', 'mac', 'web'].includes(String(b.plataforma))
        ? String(b.plataforma)
        : 'android';
      if (!nome || !email || !email.includes('@')) {
        return res.status(400).json({ erro: 'Informe seu nome e um e-mail válido.' });
      }
      const [{ data: atual, error: atualErr }, { data: cfg }, { count: aprovadosCount }] = await Promise.all([
        db.from('convites').select('id, status').eq('email', email).maybeSingle(),
        db.from('admin_config').select('limite_vagas').eq('id', 1).maybeSingle(),
        db.from('convites').select('id', { count: 'exact', head: true }).eq('status', 'aprovado').neq('email', DONO_EMAIL),
      ]);
      if (atualErr) return res.status(503).json({ erro: 'Não foi possível verificar seu convite agora.' });
      const lotado = typeof cfg?.limite_vagas === 'number' && (aprovadosCount || 0) >= cfg.limite_vagas;
      if (atual) {
        if (atual.status === 'aprovado') return res.status(200).json({ ok: true, status: 'aprovado', lotado: false });
        await db.from('convites').update({
          nome,
          plataforma,
          updated_at: new Date().toISOString(),
        }).eq('id', atual.id);
        return res.status(200).json({ ok: true, status: atual.status, lotado });
      }
      const { error } = await db.from('convites').insert({
        nome,
        email,
        plataforma,
        status: 'pendente',
      });
      if (error) return res.status(500).json({ erro: 'Não foi possível registrar seu pedido agora.' });
      return res.status(200).json({ ok: true, status: 'pendente', lotado });
    }

    // Qualquer outra ação POST exige conta autenticada e aprovada (fail-closed).
    const acesso = await verificarAcessoConta(db, req.headers.authorization);
    if (!acesso.ok) return res.status(acesso.httpStatus).json({ erro: acesso.erro });

    if (acao === 'ping') {
      const aparelho = String(b.aparelho || '').trim().slice(0, 120);
      const versao = String(b.versao || '').trim().slice(0, 40);
      await db.from('convites').update({
        ultimo_acesso: new Date().toISOString(),
        ...(aparelho ? { ultimo_aparelho: aparelho } : {}),
        ...(versao ? { versao_app: versao } : {}),
        updated_at: new Date().toISOString(),
      }).eq('email', acesso.email);
      return res.status(200).json({ ok: true });
    }

    if (acao === 'uso') {
      const dia = diaHoje();
      const abertura = b.abertura ? 1 : 0;
      const minutos = Math.max(0, Math.min(5, Number(b.minutos) || 0));
      const tela = String(b.tela || '').replace(/[^a-z0-9_-]/gi, '').slice(0, 30);

      const { data: atual } = await db
        .from('uso_diario')
        .select('aberturas, minutos_uso, voz_usos, ia_usos, telas')
        .eq('user_id', acesso.user.id)
        .eq('dia', dia)
        .maybeSingle();

      const telas = { ...((atual?.telas as Record<string, number>) || {}) };
      if (tela) telas[tela] = (telas[tela] || 0) + 1;

      await db.from('uso_diario').upsert({
        user_id: acesso.user.id,
        dia,
        aberturas: (atual?.aberturas || 0) + abertura,
        minutos_uso: (atual?.minutos_uso || 0) + minutos,
        voz_usos: atual?.voz_usos || 0,
        ia_usos: atual?.ia_usos || 0,
        telas,
        updated_at: new Date().toISOString(),
      }, { onConflict: 'user_id,dia' });

      return res.status(200).json({ ok: true });
    }

    if (acao === 'feedback') {
      // M2: gravação de feedback sanitizado ocorre somente no servidor (service_role) após
      // autenticação/autorização da conta; autor é sempre derivado da sessão verificada.
      if ('user_id' in b || 'email' in b || 'lido' in b) {
        return res.status(400).json({ erro: 'Campos de autoria ou moderação não são permitidos.' });
      }
      const fb = sanitizarFeedback({ tipo: b.tipo, nota: b.nota, mensagem: b.mensagem });
      if (!fb.ok) return res.status(400).json({ erro: fb.erro });
      const { error } = await db.from('feedbacks').insert({
        user_id: acesso.user.id,
        email: acesso.email,
        tipo: fb.tipo,
        nota: fb.nota,
        mensagem: fb.mensagem,
      });
      if (error) {
        const msgErr = `${String((error as { code?: unknown }).code || '')} ${String((error as { message?: unknown }).message || '')}`.toLowerCase();
        if (msgErr.includes('tipo') && (msgErr.includes('42703') || msgErr.includes('pgrst204') || msgErr.includes('does not exist'))) {
          const tag = fb.tipo === 'ideia' ? '[Ideia nova] ' : fb.tipo === 'falha' ? '[Falha] ' : '[Melhoria] ';
          const { error: errLeg } = await db.from('feedbacks').insert({
            user_id: acesso.user.id,
            email: acesso.email,
            nota: fb.nota,
            mensagem: `${tag}${fb.mensagem}`.slice(0, 800),
          });
          if (errLeg) return res.status(503).json({ erro: 'Não foi possível registrar seu feedback agora.' });
        } else {
          return res.status(503).json({ erro: 'Não foi possível registrar seu feedback agora.' });
        }
      }
      return res.status(200).json({ ok: true });
    }

    if (acao === 'erro') {
      // M1: gravação de diagnóstico sanitizado ocorre somente no servidor (service_role)
      // após verificação da conta e sanitização de PII/tokens; cliente não tem INSERT direto.
      const diag = sanitizarDiagnosticoErro({
        codigo: b.codigo,
        plataforma: b.plataforma || b.aparelho,
        versao: b.versao,
        tela: b.tela,
        mensagem: b.mensagem,
      });
      const { error } = await db.from('erros_aparelho').insert({
        user_id: null,
        email: '',
        aparelho: diag.plataforma,
        tela: diag.tela,
        mensagem: diag.resumo,
      });
      if (error) return res.status(503).json({ erro: 'Não foi possível registrar o diagnóstico agora.' });
      return res.status(200).json({ ok: true });
    }

    if (acao === 'listar_dispositivos') {
      const deviceAtual = sanitizarDeviceId(lerHeader(req, 'x-dito-device-id'));
      const { data, error } = await db
        .from('sessoes_dispositivos')
        .select('id, device_id, aparelho, descricao, versao_app, cidade, estado, pais, ultimo_acesso, created_at')
        .eq('user_id', acesso.user.id)
        .is('revogado_em', null)
        .order('ultimo_acesso', { ascending: false })
        .limit(30);
      if (error) {
        if (ehTabelaSessoesAusente(error)) {
          return res.status(200).json({ ok: true, dispositivos: [], migracaoPendente: true });
        }
        return res.status(503).json({ erro: 'Não foi possível carregar os dispositivos conectados.' });
      }
      const dispositivos = (data || []).map((d: Record<string, unknown>) => ({
        id: String(d.id || ''),
        device_id: String(d.device_id || ''),
        aparelho: String(d.aparelho || 'web'),
        descricao: String(d.descricao || 'Dispositivo'),
        versao_app: String(d.versao_app || ''),
        cidade: String(d.cidade || ''),
        estado: String(d.estado || ''),
        pais: String(d.pais || ''),
        ultimo_acesso: typeof d.ultimo_acesso === 'string' ? d.ultimo_acesso : null,
        atual: Boolean(deviceAtual && d.device_id === deviceAtual),
      }));
      return res.status(200).json({ ok: true, dispositivos, migracaoPendente: false });
    }

    if (acao === 'desconectar_dispositivo') {
      const alvoId = String(b.id || '').trim();
      const alvoDeviceId = sanitizarDeviceId(String(b.device_id || ''));
      if (!alvoId && !alvoDeviceId) {
        return res.status(400).json({ erro: 'Informe qual dispositivo deseja desconectar.' });
      }
      let query = db
        .from('sessoes_dispositivos')
        .update({ revogado_em: new Date().toISOString() })
        .eq('user_id', acesso.user.id)
        .is('revogado_em', null);
      query = alvoId ? query.eq('id', alvoId) : query.eq('device_id', alvoDeviceId);
      const { error } = await query;
      if (error) {
        if (ehTabelaSessoesAusente(error)) return res.status(200).json({ ok: true });
        return res.status(503).json({ erro: 'Não foi possível desconectar este dispositivo.' });
      }
      return res.status(200).json({ ok: true });
    }

    return res.status(400).json({ erro: 'Ação inválida.' });
  }

  // GET: valida identidade, status e permissões centralizadamente (fail-closed).
  const acesso = await verificarAcessoConta(db, req.headers.authorization);
  if (!acesso.ok) {
    if (acesso.httpStatus === 401 || acesso.httpStatus === 503) {
      return res.status(acesso.httpStatus).json({ aprovado: false, status: acesso.status, erro: acesso.erro });
    }
    return res.status(200).json({
      aprovado: false,
      dono: false,
      status: acesso.status,
      plano: 'teste',
      plano_estrutura: normalizarPlano('teste'),
      flags: {},
      feedback_ativo: false,
      aviso: null,
    });
  }

  const userDb = obterUserDb();
  if (!userDb) return res.status(500).json({ erro: 'Configuração de segurança do servidor incompleta.' });

  // A abertura só precisa de identidade aprovada, flags, grant e aviso. A rota completa
  // continua disponível em Ajustes, incluindo catálogo, limites e consumo.
  const abertura = req.query?.modo === 'abertura';
  const dia = diaHoje();
  const aparelho = typeof req.query?.aparelho === 'string' ? req.query.aparelho.slice(0, 120) : '';
  const versao = typeof req.query?.versao === 'string' ? req.query.versao.slice(0, 40) : '';
  const [avisosRes, { data: cfg }, { data: usoHoje }, sessaoDisp] = await Promise.all([
    userDb.from('avisos_globais').select('id, titulo, mensagem, destino, destino_user_id, created_at').order('created_at', { ascending: false }).limit(20),
    db.from('admin_config').select(abertura ? 'feedback_ativo' : '*').eq('id', 1).maybeSingle(),
    abertura ? Promise.resolve({ data: null }) : db.from('uso_diario').select('voz_usos, ia_usos').eq('user_id', acesso.user.id).eq('dia', dia).maybeSingle(),
    registrarSessaoDispositivo(db, req, acesso.user.id, aparelho, versao),
    acesso.conviteId ? db.from('convites').update({
      ultimo_acesso: new Date().toISOString(),
      ...(aparelho ? { ultimo_aparelho: aparelho } : {}),
      ...(versao ? { versao_app: versao } : {}),
    }).eq('id', acesso.conviteId) : Promise.resolve(),
  ]);
  if (sessaoDisp.revogado) {
    return res.status(200).json({
      aprovado: false,
      dono: false,
      status: 'dispositivo_desconectado',
      plano: 'teste',
      plano_estrutura: normalizarPlano('teste'),
      flags: {},
      feedback_ativo: false,
      aviso: null,
    });
  }

  let listaAvisos = (avisosRes.data || []) as Array<{ id: string; titulo: string; mensagem: string; destino: string; destino_user_id?: string | null; created_at: string }>;
  if (avisosRes.error) {
    const fallback = await userDb.from('avisos_globais').select('id, titulo, mensagem, destino, created_at').order('created_at', { ascending: false }).limit(20);
    listaAvisos = (fallback.data || []) as typeof listaAvisos;
  }

  const emailVerificado = Boolean(acesso.user.email_confirmed_at);
  const avisoEncontrado = listaAvisos.find((a) => avisoVisivelParaUsuario(a, { id: acesso.user.id, email: acesso.email, emailVerificado })) || null;
  const avisoParaUsuario = avisoEncontrado
    ? { id: avisoEncontrado.id, titulo: avisoEncontrado.titulo, mensagem: avisoEncontrado.mensagem, destino: avisoEncontrado.destino, created_at: avisoEncontrado.created_at }
    : null;

  const agora = Date.now();
  const feedbackAtivo = Boolean(cfg?.feedback_ativo ?? true);
  const grantAssinado = emitirGrantOfflineAssinado({
    uid: acesso.user.id,
    email: acesso.email,
    plano: acesso.planoRaw,
    feedbackAtivo,
    flags: acesso.flags,
    agoraMs: agora,
  });
  const respostaBase = {
    aprovado: true,
    uid: acesso.user.id,
    email: acesso.email,
    dono: acesso.dono,
    status: 'aprovado',
    plano: acesso.planoRaw,
    plano_estrutura: acesso.plano,
    flags: acesso.flags,
    verificado_em: agora,
    valido_ate: agora + JANELA_OFFLINE_MS,
    offline_grant_token: grantAssinado?.token ?? null,
    feedback_ativo: feedbackAtivo,
    aviso: avisoParaUsuario,
  };
  if (abertura) return res.status(200).json(respostaBase);

  const iaPausada = typeof cfg?.ia_pausada === 'boolean' ? cfg.ia_pausada : true;
  const planoEfetivo = await resolverPlanoEfetivoConta(db, {
    userId: acesso.user.id,
    planoLegado: acesso.planoRaw,
    flagsLegado: acesso.flags,
    limiteIaLegado: acesso.limiteIaDia,
    limiteVozLegado: acesso.limiteVozDia,
    limiteIaGlobal: typeof cfg?.limite_ia_dia === 'number' ? cfg.limite_ia_dia : 40,
    limiteVozGlobal: typeof cfg?.limite_voz_dia === 'number' ? cfg.limite_voz_dia : 5,
    ehProprietarioApp: acesso.dono,
  });

  return res.status(200).json({
    ...respostaBase,
    plano_efetivo: planoEfetivo,
    limites: {
      ia_pausada: iaPausada,
      voz_usos: planoEfetivo.ferramentas.voz?.consumo ?? (usoHoje?.voz_usos || 0),
      limite_voz_dia: planoEfetivo.ferramentas.voz?.ilimitado ? 999 : (planoEfetivo.ferramentas.voz?.quantidade ?? acesso.limiteVozDia ?? cfg?.limite_voz_dia ?? 5),
      ia_usos: planoEfetivo.ferramentas.ia?.consumo ?? (usoHoje?.ia_usos || 0),
      limite_ia_dia: planoEfetivo.ferramentas.ia?.ilimitado ? 999 : (planoEfetivo.ferramentas.ia?.quantidade ?? acesso.limiteIaDia ?? cfg?.limite_ia_dia ?? 40),
    },
  });
}

export default async function handler(req: Req, res: Res) {
  return processarAcesso(req, res);
}
