// Envia uma notificação de teste para os aparelhos da pessoa logada.
// Menor privilégio: push_subscriptions usa cliente JWT do usuário (RLS ativo);
// service_role fica restrito a verificarAcessoConta e enfileiramento em desktop_queue.
import * as webpush from 'web-push';
import type { SupabaseClient } from '@supabase/supabase-js';
import { criarClienteServico, criarClienteUsuarioJWT, verificarAcessoConta } from './_controle.js';
import { criarPayloadPushIndividual, validarEndpointPushSeguro } from './_push_seguro.js';

// iPhone sem conta paga da Apple: os avisos do servidor chegam pelo app grátis ntfy.
// A inscrição fica em push_subscriptions com endpoint "ntfy:<tópico secreto>".
async function enviarNtfy(endpoint: string) {
  const topic = String(endpoint).slice(5);
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(topic)) return false;
  try {
    const r = await fetch('https://ntfy.sh/', {
      method: 'POST',
      redirect: 'error',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ topic, title: 'Dito', message: 'Teste: os avisos estão chegando no Dito!', priority: 4, click: 'dito://abrir' }),
    });
    return r.ok;
  } catch { return false; }
}

type Req = { headers: Record<string, string | string[] | undefined> };
type Res = { status: (n: number) => { json: (b: unknown) => void } };

export async function processarPushTest(
  req: Req,
  res: Res,
  deps: { db?: SupabaseClient; serviceDb?: SupabaseClient | null; userDb?: SupabaseClient | null } = {}
) {
  const serviceDb = deps.serviceDb !== undefined ? deps.serviceDb : (deps.db ?? criarClienteServico());
  const userDb = deps.userDb !== undefined ? deps.userDb : (deps.db ?? criarClienteUsuarioJWT(req.headers.authorization));

  if (!req.headers.authorization) {
    return res.status(401).json({ erro: 'Entre de novo no Dito.' });
  }
  if (!serviceDb || !userDb) {
    return res.status(500).json({ erro: 'Configuração de segurança do servidor incompleta.' });
  }
  if (!deps.db && !deps.serviceDb && !process.env.VAPID_PRIVATE_KEY) {
    return res.status(500).json({ erro: 'Faltam variáveis na Vercel (VAPID_PRIVATE_KEY).' });
  }

  const acesso = await verificarAcessoConta(serviceDb, req.headers.authorization);
  if (!acesso.ok) return res.status(acesso.httpStatus).json({ erro: acesso.erro });

  if (process.env.VAPID_PRIVATE_KEY) {
    webpush.setVapidDetails('mailto:oi@dito.app', process.env.VAPID_PUBLIC_KEY || process.env.VITE_VAPID_PUBLIC_KEY || '', process.env.VAPID_PRIVATE_KEY);
  }

  // Menor privilégio: leitura de push_subscriptions via cliente JWT (RLS ativo).
  const { data: subs, error: subErr } = await userDb.from('push_subscriptions').select('*').eq('user_id', acesso.user.id);
  if (subErr) return res.status(503).json({ erro: 'Falha ao consultar aparelhos.' });
  let ok = 0;
  for (const s of subs || []) {
    const vEp = validarEndpointPushSeguro(s.endpoint);
    if (!vEp.valido) continue;
    if (vEp.tipo === 'ntfy') {
      if (await enviarNtfy(s.endpoint)) ok += 1;
      continue;
    }
    if (vEp.tipo === 'desktop') {
      await serviceDb.from('desktop_queue').insert({
        user_id: acesso.user.id,
        endpoint: s.endpoint,
        title: 'Dito',
        body: 'Teste: as notificações estão funcionando!',
      });
      ok += 1;
      continue;
    }
    try {
      await webpush.sendNotification(
        { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
        JSON.stringify(
          criarPayloadPushIndividual({
            uid: acesso.user.id,
            title: 'Dito',
            body: 'Teste: as notificações estão funcionando!',
          }),
        ),
      );
      ok += 1;
    } catch (e) {
      const c = (e as { statusCode?: number }).statusCode;
      if (c === 404 || c === 410) {
        await userDb.from('push_subscriptions').delete().eq('id', s.id).eq('user_id', acesso.user.id);
      }
    }
  }
  return res.status(200).json({ aparelhos: (subs || []).length, enviados: ok });
}

export default async function handler(req: Req, res: Res) {
  return processarPushTest(req, res);
}
