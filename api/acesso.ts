// Controle de acesso por convite, termômetro de uso (sem conteúdo privado), feedback e erros.
import { createClient } from '@supabase/supabase-js';
import { DONO_EMAIL, DONO_ID, diaHoje } from './_controle.js';

type Req = {
  method?: string;
  headers: Record<string, string | undefined>;
  query?: Record<string, string | string[] | undefined>;
  body?: unknown;
};
type Res = { status: (n: number) => { json: (b: unknown) => void } };

function lerBody(req: Req): Record<string, unknown> {
  if (!req.body) return {};
  if (typeof req.body === 'string') {
    try { return JSON.parse(req.body); } catch { return {}; }
  }
  return req.body as Record<string, unknown>;
}

export default async function handler(req: Req, res: Res) {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '';
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  if (!url || !key) return res.status(500).json({ erro: 'Configuração do servidor incompleta.' });
  const db = createClient(url, key, { auth: { persistSession: false } });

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
      const [{ data: atual }, { data: cfg }, { count: aprovadosCount }] = await Promise.all([
        db.from('convites').select('id, status').eq('email', email).maybeSingle(),
        db.from('admin_config').select('limite_vagas').eq('id', 1).maybeSingle(),
        db.from('convites').select('id', { count: 'exact', head: true }).eq('status', 'aprovado').neq('email', DONO_EMAIL),
      ]);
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

    const jwt = (req.headers.authorization || '').replace('Bearer ', '');
    if (!jwt) return res.status(401).json({ erro: 'Não autenticado.' });
    const { data: u } = await db.auth.getUser(jwt);
    if (!u.user) return res.status(401).json({ erro: 'Sessão inválida.' });
    const email = (u.user.email || '').toLowerCase();

    if (acao === 'ping') {
      const aparelho = String(b.aparelho || '').trim().slice(0, 120);
      const versao = String(b.versao || '').trim().slice(0, 40);
      await db.from('convites').update({
        ultimo_acesso: new Date().toISOString(),
        ...(aparelho ? { ultimo_aparelho: aparelho } : {}),
        ...(versao ? { versao_app: versao } : {}),
        updated_at: new Date().toISOString(),
      }).eq('email', email);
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
        .eq('user_id', u.user.id)
        .eq('dia', dia)
        .maybeSingle();

      const telas = { ...((atual?.telas as Record<string, number>) || {}) };
      if (tela) telas[tela] = (telas[tela] || 0) + 1;

      await db.from('uso_diario').upsert({
        user_id: u.user.id,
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
      const tipo = ['ideia', 'melhoria', 'falha'].includes(String(b.tipo)) ? String(b.tipo) : 'melhoria';
      const nota = b.nota ? Math.max(1, Math.min(5, Number(b.nota))) : null;
      const mensagem = String(b.mensagem || '').trim().slice(0, 800);
      if (!mensagem) return res.status(400).json({ erro: 'Escreva sua mensagem antes de enviar.' });
      const { error } = await db.from('feedbacks').insert({ user_id: u.user.id, email, tipo, nota, mensagem });
      if (error) {
        const tag = tipo === 'ideia' ? '[Ideia nova] ' : tipo === 'falha' ? '[Falha] ' : '[Melhoria] ';
        await db.from('feedbacks').insert({ user_id: u.user.id, email, nota, mensagem: `${tag}${mensagem}`.slice(0, 800) });
      }
      return res.status(200).json({ ok: true });
    }

    if (acao === 'erro') {
      const aparelho = String(b.aparelho || '').trim().slice(0, 120);
      const tela = String(b.tela || '').trim().slice(0, 80);
      const mensagem = String(b.mensagem || '').trim().slice(0, 600);
      if (!mensagem) return res.status(400).json({ erro: 'Mensagem vazia.' });
      await db.from('erros_aparelho').insert({
        user_id: u.user.id,
        email,
        aparelho,
        tela,
        mensagem,
      });
      return res.status(200).json({ ok: true });
    }

    return res.status(400).json({ erro: 'Ação inválida.' });
  }

  const jwt = (req.headers.authorization || '').replace('Bearer ', '');
  if (!jwt) return res.status(401).json({ erro: 'Não autenticado.' });
  const { data: u } = await db.auth.getUser(jwt);
  if (!u.user) return res.status(401).json({ erro: 'Sessão inválida.' });

  const email = (u.user.email || '').toLowerCase();
  const ehDono = u.user.id === DONO_ID || email === DONO_EMAIL;
  const dia = diaHoje();

  const [{ data: aviso }, { data: cfg }, { data: usoHoje }] = await Promise.all([
    db.from('avisos_globais').select('id, titulo, mensagem, destino, created_at').order('created_at', { ascending: false }).limit(1).maybeSingle(),
    db.from('admin_config').select('*').eq('id', 1).maybeSingle(),
    db.from('uso_diario').select('voz_usos, ia_usos').eq('user_id', u.user.id).eq('dia', dia).maybeSingle(),
  ]);

  const avisoParaUsuario = aviso && (aviso.destino === 'todos' || aviso.destino === email) ? aviso : null;

  if (ehDono) {
    return res.status(200).json({
      aprovado: true,
      dono: true,
      status: 'aprovado',
      plano: 'completo',
      flags: {},
      feedback_ativo: Boolean(cfg?.feedback_ativo ?? true),
      aviso: avisoParaUsuario,
      limites: {
        ia_pausada: false,
        voz_usos: usoHoje?.voz_usos || 0,
        limite_voz_dia: 999,
        ia_usos: usoHoje?.ia_usos || 0,
        limite_ia_dia: 999,
      },
    });
  }

  const { data: convite } = await db
    .from('convites')
    .select('id, status, flags, nome, plano, limite_voz_dia, limite_ia_dia')
    .eq('email', email)
    .maybeSingle();

  if (convite?.status === 'aprovado') {
    const aparelho = typeof req.query?.aparelho === 'string' ? req.query.aparelho.slice(0, 120) : '';
    const versao = typeof req.query?.versao === 'string' ? req.query.versao.slice(0, 40) : '';
    await db.from('convites').update({
      ultimo_acesso: new Date().toISOString(),
      ...(aparelho ? { ultimo_aparelho: aparelho } : {}),
      ...(versao ? { versao_app: versao } : {}),
    }).eq('id', convite.id);
  }

  return res.status(200).json({
    aprovado: convite?.status === 'aprovado',
    dono: false,
    status: convite?.status || 'sem_convite',
    plano: convite?.plano || 'teste',
    flags: convite?.flags || {},
    feedback_ativo: Boolean(cfg?.feedback_ativo ?? true),
    aviso: avisoParaUsuario,
    limites: {
      ia_pausada: Boolean(cfg?.ia_pausada),
      voz_usos: usoHoje?.voz_usos || 0,
      limite_voz_dia: typeof convite?.limite_voz_dia === 'number' ? convite.limite_voz_dia : (cfg?.limite_voz_dia ?? 5),
      ia_usos: usoHoje?.ia_usos || 0,
      limite_ia_dia: typeof convite?.limite_ia_dia === 'number' ? convite.limite_ia_dia : (cfg?.limite_ia_dia ?? 40),
    },
  });
}
