// Controle de acesso por convite, registro de aparelho e envio de erros de uso.
import { createClient } from '@supabase/supabase-js';

const DONO_EMAIL = 'agenciacanal7@gmail.com';
const DONO_ID = '3bbf9411-45dc-47b2-af2a-185206033a52';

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

    // Pedido de convite público (One Page ou tela de acesso restrito).
    if (acao === 'pedir') {
      const nome = String(b.nome || '').trim().slice(0, 120);
      const email = String(b.email || '').trim().toLowerCase().slice(0, 160);
      const plataforma = ['android', 'iphone', 'mac', 'web'].includes(String(b.plataforma))
        ? String(b.plataforma)
        : 'android';
      if (!nome || !email || !email.includes('@')) {
        return res.status(400).json({ erro: 'Informe seu nome e um e-mail válido.' });
      }
      const { data: atual } = await db.from('convites').select('id, status').eq('email', email).maybeSingle();
      if (atual) {
        if (atual.status === 'aprovado') return res.status(200).json({ ok: true, status: 'aprovado' });
        await db.from('convites').update({
          nome,
          plataforma,
          updated_at: new Date().toISOString(),
        }).eq('id', atual.id);
        return res.status(200).json({ ok: true, status: atual.status });
      }
      const { error } = await db.from('convites').insert({
        nome,
        email,
        plataforma,
        status: 'pendente',
      });
      if (error) return res.status(500).json({ erro: 'Não foi possível registrar seu pedido agora.' });
      return res.status(200).json({ ok: true, status: 'pendente' });
    }

    // Ações autenticadas: ping de aparelho e registro de erro.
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

  // GET: confere se a pessoa logada está aprovada e traz o último aviso global.
  const jwt = (req.headers.authorization || '').replace('Bearer ', '');
  if (!jwt) return res.status(401).json({ erro: 'Não autenticado.' });
  const { data: u } = await db.auth.getUser(jwt);
  if (!u.user) return res.status(401).json({ erro: 'Sessão inválida.' });

  const email = (u.user.email || '').toLowerCase();
  const ehDono = u.user.id === DONO_ID || email === DONO_EMAIL;

  const { data: aviso } = await db
    .from('avisos_globais')
    .select('id, titulo, mensagem, destino, created_at')
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  const avisoParaUsuario = aviso && (aviso.destino === 'todos' || aviso.destino === email) ? aviso : null;

  if (ehDono) {
    return res.status(200).json({
      aprovado: true,
      dono: true,
      status: 'aprovado',
      flags: {},
      aviso: avisoParaUsuario,
    });
  }

  const { data: convite } = await db
    .from('convites')
    .select('id, status, flags, nome')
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
    flags: convite?.flags || {},
    aviso: avisoParaUsuario,
  });
}
