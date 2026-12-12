// Envia uma notificação de teste para os aparelhos da pessoa logada.
import * as webpush from 'web-push';
import { createClient } from '@supabase/supabase-js';

// iPhone sem conta paga da Apple: os avisos do servidor chegam pelo app grátis ntfy.
// A inscrição fica em push_subscriptions com endpoint "ntfy:<tópico secreto>".
async function enviarNtfy(endpoint: string, m: { title: string; body: string; url?: string }) {
  const topic = String(endpoint).slice(5);
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(topic)) return false;
  try {
    const r = await fetch('https://ntfy.sh/', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ topic, title: m.title, message: m.body, priority: 4, click: `tempus://abrir${m.url && m.url !== '/' ? m.url : ''}` }),
    });
    return r.ok;
  } catch { return false; }
}

export default async function handler(req: { headers: Record<string, string | undefined> }, res: { status: (n: number) => { json: (b: unknown) => void } }) {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '';
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  if (!url || !key || !process.env.VAPID_PRIVATE_KEY) return res.status(500).json({ erro: 'Faltam variáveis na Vercel (SUPABASE_SERVICE_ROLE_KEY, VAPID_PRIVATE_KEY).' });
  const jwt = (req.headers.authorization || '').replace('Bearer ', '');
  const db = createClient(url, key, { auth: { persistSession: false } });
  const { data: u } = await db.auth.getUser(jwt);
  if (!u.user) return res.status(401).json({ erro: 'Entre de novo no Tempus.' });
  webpush.setVapidDetails('mailto:tempus@example.com', process.env.VAPID_PUBLIC_KEY || process.env.VITE_VAPID_PUBLIC_KEY || '', process.env.VAPID_PRIVATE_KEY);
  const { data: subs } = await db.from('push_subscriptions').select('*').eq('user_id', u.user.id);
  let ok = 0;
  for (const s of subs || []) {
    if (String(s.endpoint).startsWith('ntfy:')) { if (await enviarNtfy(s.endpoint, { title: 'Tempus', body: 'Teste: os avisos estão chegando no iPhone!' })) ok += 1; continue; }
    if (String(s.endpoint).startsWith('desktop:')) { await db.from('desktop_queue').insert({ user_id: u.user.id, endpoint: s.endpoint, title: 'Tempus', body: 'Teste: as notificações estão funcionando!' }); ok += 1; continue; }
    try { await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify({ title: 'Tempus', body: 'Teste: as notificações estão funcionando!' })); ok += 1; }
    catch (e) { const c = (e as { statusCode?: number }).statusCode; if (c === 404 || c === 410) await db.from('push_subscriptions').delete().eq('id', s.id); }
  }
  return res.status(200).json({ aparelhos: (subs || []).length, enviados: ok });
}
