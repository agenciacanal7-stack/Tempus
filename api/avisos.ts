// O app de Mac busca aqui os avisos que o servidor preparou para ele.
import { createClient } from '@supabase/supabase-js';

type Req = { url?: string };
type Res = { status: (n: number) => { json: (b: unknown) => void } };

export default async function handler(req: Req, res: Res) {
  const d = new URL(req.url || '/', 'https://x').searchParams.get('d') || '';
  if (!/^[a-f0-9-]{30,}$/.test(d)) return res.status(400).json({ erro: 'aparelho inválido' });
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '';
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  const db = createClient(url, key, { auth: { persistSession: false } });
  const endpoint = `desktop:${d}`;
  const { data: sub } = await db.from('push_subscriptions').select('id').eq('endpoint', endpoint).maybeSingle();
  if (!sub) return res.status(404).json({ erro: 'aparelho não registrado', avisos: [] });
  const { data } = await db.from('desktop_queue').select('id,title,body,created_at').eq('endpoint', endpoint).order('id').limit(20);
  const rows = data || [];
  if (rows.length) await db.from('desktop_queue').delete().in('id', rows.map((r) => r.id));
  // Avisos com mais de 15 min de atraso (Mac dormindo) não fazem mais sentido.
  const fresh = rows.filter((r) => Date.now() - new Date(r.created_at).getTime() < 15 * 60000);
  return res.status(200).json({ avisos: fresh.map((r) => ({ title: r.title, body: r.body })) });
}
