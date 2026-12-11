// Troca o "refresh token" guardado por um acesso novo ao Google Agenda (vale 1 hora).
import { createClient } from '@supabase/supabase-js';

export default async function handler(req: { headers: Record<string, string | undefined> }, res: { status: (n: number) => { json: (b: unknown) => void } }) {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '';
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  if (!url || !key || !process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET) return res.status(500).json({ erro: 'Faltam variáveis na Vercel (GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, SUPABASE_SERVICE_ROLE_KEY).' });
  const jwt = (req.headers.authorization || '').replace('Bearer ', '');
  const db = createClient(url, key, { auth: { persistSession: false } });
  const { data: u } = await db.auth.getUser(jwt);
  if (!u.user) return res.status(401).json({ erro: 'Entre de novo no Tempus.' });
  const { data: tok } = await db.from('google_tokens').select('refresh_token').eq('user_id', u.user.id).maybeSingle();
  if (!tok?.refresh_token) return res.status(404).json({ erro: 'Google Agenda não conectado.' });
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: process.env.GOOGLE_CLIENT_ID, client_secret: process.env.GOOGLE_CLIENT_SECRET, refresh_token: tok.refresh_token, grant_type: 'refresh_token' }),
  });
  const j = await r.json();
  if (!r.ok) return res.status(400).json({ erro: 'O Google recusou. Conecte o Google Agenda de novo.', detalhe: j.error });
  return res.status(200).json({ access_token: j.access_token, expires_in: j.expires_in });
}
