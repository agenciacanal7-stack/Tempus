// API exclusiva do painel administrativo (/admin) do Micael.
import * as webpush from 'web-push';
import { createClient } from '@supabase/supabase-js';
import { DONO_EMAIL, DONO_ID, chavesGemini, diaHoje } from './_controle.js';

type Req = { method?: string; headers: Record<string, string | undefined>; body?: unknown };
type Res = { status: (n: number) => { json: (b: unknown) => void } };

function lerBody(req: Req): Record<string, unknown> {
  if (!req.body) return {};
  if (typeof req.body === 'string') {
    try { return JSON.parse(req.body); } catch { return {}; }
  }
  return req.body as Record<string, unknown>;
}

async function enviarNtfy(endpoint: string, titulo: string, mensagem: string) {
  const topic = String(endpoint).slice(5);
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(topic)) return false;
  try {
    const r = await fetch('https://ntfy.sh/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        topic,
        title: titulo,
        message: mensagem,
        priority: 4,
        click: 'dito://abrir',
      }),
    });
    return r.ok;
  } catch {
    return false;
  }
}

export default async function handler(req: Req, res: Res) {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '';
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  if (!url || !key) return res.status(500).json({ erro: 'Configuração do servidor incompleta.' });

  const jwt = (req.headers.authorization || '').replace('Bearer ', '');
  if (!jwt) return res.status(401).json({ erro: 'Entre com sua conta Google.' });

  const db = createClient(url, key, { auth: { persistSession: false } });
  const { data: u } = await db.auth.getUser(jwt);
  if (!u.user) return res.status(401).json({ erro: 'Sessão expirada. Entre novamente.' });

  const emailDono = (u.user.email || '').toLowerCase();
  if (u.user.id !== DONO_ID || emailDono !== DONO_EMAIL) {
    return res.status(403).json({ erro: 'Acesso restrito ao dono do Dito.' });
  }

  if (req.method === 'GET') {
    const [convRes, subRes, errRes, aviRes, usersRes, cfgRes, usoRes, tasksRes, fbRes] = await Promise.all([
      db.from('convites').select('*').order('created_at', { ascending: false }),
      db.from('push_subscriptions').select('id, user_id, endpoint, tz, created_at').order('created_at', { ascending: false }),
      db.from('erros_aparelho').select('*').order('created_at', { ascending: false }).limit(50),
      db.from('avisos_globais').select('*').order('created_at', { ascending: false }).limit(30),
      db.auth.admin.listUsers({ perPage: 100 }),
      db.from('admin_config').select('*').eq('id', 1).maybeSingle(),
      db.from('uso_diario').select('user_id, dia, aberturas, minutos_uso, voz_usos, ia_usos, telas').order('dia', { ascending: false }).limit(400),
      db.from('tasks').select('user_id, done_at'),
      db.from('feedbacks').select('*').order('created_at', { ascending: false }).limit(50),
    ]);

    const mapaEmail: Record<string, string> = {};
    const mapaIdPorEmail: Record<string, string> = {};
    const usuarios = (usersRes.data?.users || []).map((x) => {
      const em = (x.email || '').toLowerCase();
      mapaEmail[x.id] = em;
      mapaIdPorEmail[em] = x.id;
      return {
        id: x.id,
        email: em,
        created_at: x.created_at,
        last_sign_in_at: x.last_sign_in_at,
      };
    });

    const aparelhos = (subRes.data || []).map((s) => {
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

    // Contagem agregada de tarefas por usuário (sem nenhum título ou dado privado).
    const tarefasPorEmail: Record<string, { criadas: number; concluidas: number }> = {};
    for (const t of tasksRes.data || []) {
      const em = mapaEmail[t.user_id];
      if (!em) continue;
      if (!tarefasPorEmail[em]) tarefasPorEmail[em] = { criadas: 0, concluidas: 0 };
      tarefasPorEmail[em].criadas += 1;
      if (t.done_at) tarefasPorEmail[em].concluidas += 1;
    }

    // Termômetro de uso por usuário, totais de hoje e ranking de telas.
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

    return res.status(200).json({
      convites: convRes.data || [],
      aparelhos,
      erros: errRes.data || [],
      avisos: aviRes.data || [],
      usuarios,
      config: cfgRes.data || {
        ia_pausada: false,
        limite_vagas: 5,
        limite_voz_dia: 5,
        limite_ia_dia: 40,
        feedback_ativo: true,
        link_convite: 'https://tempus-mu-three.vercel.app',
      },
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

  if (req.method === 'POST') {
    const b = lerBody(req);
    const acao = String(b.acao || '');

    if (acao === 'salvar_config') {
      const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
      if (typeof b.ia_pausada === 'boolean') patch.ia_pausada = b.ia_pausada;
      if (typeof b.feedback_ativo === 'boolean') patch.feedback_ativo = b.feedback_ativo;
      if (b.limite_vagas !== undefined) patch.limite_vagas = Math.max(1, Math.min(500, Number(b.limite_vagas) || 5));
      if (b.limite_voz_dia !== undefined) patch.limite_voz_dia = Math.max(0, Math.min(200, Number(b.limite_voz_dia) ?? 5));
      if (b.limite_ia_dia !== undefined) patch.limite_ia_dia = Math.max(0, Math.min(500, Number(b.limite_ia_dia) ?? 40));
      if (typeof b.link_convite === 'string') patch.link_convite = b.link_convite.trim().slice(0, 300);

      const { error } = await db.from('admin_config').update(patch).eq('id', 1);
      if (error) return res.status(500).json({ erro: 'Não foi possível salvar a configuração.' });
      return res.status(200).json({ ok: true });
    }

    if (acao === 'criar_convite') {
      const nome = String(b.nome || '').trim().slice(0, 120);
      const email = String(b.email || '').trim().toLowerCase().slice(0, 160);
      const plataforma = ['android', 'iphone', 'mac', 'web'].includes(String(b.plataforma))
        ? String(b.plataforma)
        : 'android';
      const status = ['aprovado', 'pendente', 'bloqueado'].includes(String(b.status))
        ? String(b.status)
        : 'aprovado';
      if (!email || !email.includes('@')) return res.status(400).json({ erro: 'Informe um e-mail válido.' });
      const { error } = await db.from('convites').upsert({
        nome: nome || email.split('@')[0],
        email,
        plataforma,
        status,
        updated_at: new Date().toISOString(),
      }, { onConflict: 'email' });
      if (error) return res.status(500).json({ erro: 'Erro ao salvar convite.' });
      return res.status(200).json({ ok: true });
    }

    if (acao === 'status_convite') {
      const id = String(b.id || '');
      const status = String(b.status || '');
      if (!id || !['aprovado', 'pendente', 'bloqueado'].includes(status)) {
        return res.status(400).json({ erro: 'Dados inválidos.' });
      }
      const { data: alvo } = await db.from('convites').select('email').eq('id', id).maybeSingle();
      if (alvo?.email === DONO_EMAIL && status !== 'aprovado') {
        return res.status(400).json({ erro: 'A conta do dono permanece sempre aprovada.' });
      }
      await db.from('convites').update({ status, updated_at: new Date().toISOString() }).eq('id', id);
      return res.status(200).json({ ok: true });
    }

    if (acao === 'salvar_convite') {
      const id = String(b.id || '');
      const observacao = String(b.observacao || '').slice(0, 400);
      const flags = typeof b.flags === 'object' && b.flags !== null ? b.flags : {};
      const plano = ['teste', 'basico', 'completo'].includes(String(b.plano)) ? String(b.plano) : 'teste';
      const limiteVoz = b.limite_voz_dia === '' || b.limite_voz_dia === null || b.limite_voz_dia === undefined
        ? null
        : Math.max(0, Math.min(200, Number(b.limite_voz_dia)));
      const limiteIA = b.limite_ia_dia === '' || b.limite_ia_dia === null || b.limite_ia_dia === undefined
        ? null
        : Math.max(0, Math.min(500, Number(b.limite_ia_dia)));

      if (!id) return res.status(400).json({ erro: 'ID ausente.' });
      await db.from('convites').update({
        observacao,
        flags,
        plano,
        limite_voz_dia: limiteVoz,
        limite_ia_dia: limiteIA,
        updated_at: new Date().toISOString(),
      }).eq('id', id);
      return res.status(200).json({ ok: true });
    }

    if (acao === 'apagar_convite') {
      const id = String(b.id || '');
      const { data: alvo } = await db.from('convites').select('email').eq('id', id).maybeSingle();
      if (alvo?.email === DONO_EMAIL) return res.status(400).json({ erro: 'Não é possível remover o dono.' });
      await db.from('convites').delete().eq('id', id);
      return res.status(200).json({ ok: true });
    }

    if (acao === 'resolver_erro') {
      const id = String(b.id || '');
      const resolvido = Boolean(b.resolvido);
      await db.from('erros_aparelho').update({ resolvido }).eq('id', id);
      return res.status(200).json({ ok: true });
    }

    if (acao === 'ler_feedback') {
      const id = String(b.id || '');
      const lido = Boolean(b.lido);
      await db.from('feedbacks').update({ lido }).eq('id', id);
      return res.status(200).json({ ok: true });
    }

    if (acao === 'notificar') {
      const titulo = String(b.titulo || 'Dito').trim().slice(0, 80) || 'Dito';
      const mensagem = String(b.mensagem || '').trim().slice(0, 400);
      const destino = String(b.destino || 'todos').trim().toLowerCase();
      if (!mensagem) return res.status(400).json({ erro: 'Escreva o texto da notificação.' });

      let filtroUserId: string | null = null;
      if (destino !== 'todos') {
        const usersRes = await db.auth.admin.listUsers({ perPage: 100 });
        const achado = (usersRes.data?.users || []).find((x) => (x.email || '').toLowerCase() === destino);
        if (achado) filtroUserId = achado.id;
      }

      const querySubs = filtroUserId
        ? db.from('push_subscriptions').select('*').eq('user_id', filtroUserId)
        : destino === 'todos'
          ? db.from('push_subscriptions').select('*')
          : null;

      const subs = querySubs ? (await querySubs).data || [] : [];

      if (process.env.VAPID_PRIVATE_KEY) {
        webpush.setVapidDetails(
          'mailto:oi@dito.app',
          process.env.VAPID_PUBLIC_KEY || process.env.VITE_VAPID_PUBLIC_KEY || '',
          process.env.VAPID_PRIVATE_KEY
        );
      }

      let enviados = 0;
      const payload = JSON.stringify({
        title: titulo,
        body: mensagem,
        url: '/',
        tag: `admin-${Date.now()}`,
        fixa: true,
      });

      for (const s of subs) {
        const ep = String(s.endpoint);
        if (ep.startsWith('ntfy:')) {
          if (await enviarNtfy(ep, titulo, mensagem)) enviados += 1;
          continue;
        }
        if (ep.startsWith('desktop:')) {
          await db.from('desktop_queue').insert({
            user_id: s.user_id,
            endpoint: ep,
            title: titulo,
            body: mensagem,
          });
          enviados += 1;
          continue;
        }
        if (!process.env.VAPID_PRIVATE_KEY) continue;
        try {
          await webpush.sendNotification({ endpoint: ep, keys: { p256dh: s.p256dh, auth: s.auth } }, payload);
          enviados += 1;
        } catch (e) {
          const code = (e as { statusCode?: number }).statusCode;
          if (code === 404 || code === 410) {
            await db.from('push_subscriptions').delete().eq('id', s.id);
          }
        }
      }

      await db.from('avisos_globais').insert({
        titulo,
        mensagem,
        destino,
        aparelhos_enviados: enviados,
      });

      return res.status(200).json({ ok: true, aparelhos: subs.length, enviados });
    }

    return res.status(400).json({ erro: 'Ação inválida.' });
  }

  return res.status(405).json({ erro: 'Método não permitido.' });
}
