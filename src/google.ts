import { supabase } from './supabase';
import type { Task } from './store';

export type GEvent = { id: string; title: string; date: string; time: string | null; end: string | null; calendar: string };

const SCOPE = 'https://www.googleapis.com/auth/calendar';
const API = 'https://www.googleapis.com/calendar/v3';
let cache: { token: string; until: number } | null = null;

export async function connectGoogle() {
  const opts = { redirectTo: `${window.location.origin}/?google=1`, scopes: SCOPE, queryParams: { access_type: 'offline', prompt: 'consent' } };
  const { data } = await supabase.auth.getUser();
  const linked = data.user?.identities?.some((i) => i.provider === 'google');
  const r = linked ? await supabase.auth.signInWithOAuth({ provider: 'google', options: opts }) : await supabase.auth.linkIdentity({ provider: 'google', options: opts });
  if (r.error) throw r.error;
}

export async function getToken(): Promise<string> {
  if (cache && cache.until > Date.now()) return cache.token;
  const { data } = await supabase.auth.getSession();
  const r = await fetch('/api/google-token', { method: 'POST', headers: { Authorization: `Bearer ${data.session?.access_token}` } });
  const j = await r.json();
  if (!r.ok) throw new Error(j.erro || 'Falha no Google');
  cache = { token: j.access_token, until: Date.now() + (j.expires_in - 120) * 1000 };
  return j.access_token;
}

async function g(path: string, init: RequestInit = {}) {
  const token = await getToken();
  const r = await fetch(`${API}${path}`, { ...init, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...(init.headers || {}) } });
  if (r.status === 204) return null;
  const j = await r.json();
  if (!r.ok) throw new Error(j.error?.message || 'Erro no Google Agenda');
  return j;
}

const tz = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/Sao_Paulo';

function localParts(iso: string) {
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, '0');
  return { date: `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`, time: `${p(d.getHours())}:${p(d.getMinutes())}` };
}

// Eventos de todas as agendas marcadas no Google, menos a do próprio Dito.
export async function listEvents(from: Date, days: number, ditoCalendarId: string | null): Promise<GEvent[]> {
  const start = new Date(from); start.setHours(0, 0, 0, 0);
  const end = new Date(start); end.setDate(end.getDate() + days);
  const cals = await g('/users/me/calendarList?minAccessRole=reader');
  const antiga = (cals.items || []).find((c: { id: string; summary?: string; accessRole?: string }) => c.summary === 'Tempus' && c.accessRole === 'owner');
  if (antiga) g(`/calendars/${encodeURIComponent(antiga.id)}`, { method: 'PATCH', body: JSON.stringify({ summary: 'Dito' }) }).catch(() => {});
  const items = (cals.items || []).filter((c: { selected?: boolean; id: string }) => c.selected && c.id !== ditoCalendarId && (c as { summary?: string }).summary !== 'Tempus' && (c as { summary?: string }).summary !== 'Dito');
  const out: GEvent[] = [];
  await Promise.all(items.map(async (c: { id: string; summary: string }) => {
    const q = new URLSearchParams({ timeMin: start.toISOString(), timeMax: end.toISOString(), singleEvents: 'true', orderBy: 'startTime', maxResults: '250' });
    const ev = await g(`/calendars/${encodeURIComponent(c.id)}/events?${q}`);
    for (const e of ev.items || []) {
      if (e.status === 'cancelled') continue;
      if (e.start?.date) out.push({ id: e.id, title: e.summary || '(sem título)', date: e.start.date, time: null, end: null, calendar: c.summary });
      else if (e.start?.dateTime) {
        const s = localParts(e.start.dateTime); const f = e.end?.dateTime ? localParts(e.end.dateTime) : null;
        out.push({ id: e.id, title: e.summary || '(sem título)', date: s.date, time: s.time, end: f?.time || null, calendar: c.summary });
      }
    }
  }));
  return out.sort((a, b) => (a.date + (a.time || '00:00')).localeCompare(b.date + (b.time || '00:00')));
}

// Cria (uma vez) a agenda "Dito" no Google, onde ficam as tarefas com horário.
export async function ensureCalendar(): Promise<string> {
  const { data } = await supabase.from('google_tokens').select('calendar_id').maybeSingle();
  if (data?.calendar_id) return data.calendar_id;
  // Se a agenda "Dito" já existe no Google, reaproveita em vez de criar outra.
  const lista = await g('/users/me/calendarList?minAccessRole=owner');
  const existente = (lista.items || []).find((c: { id: string; summary?: string }) => (c.summary === 'Dito' || c.summary === 'Tempus'));
  if (existente) {
    if (existente.summary === 'Tempus') {
      try { await g(`/calendars/${encodeURIComponent(existente.id)}`, { method: 'PATCH', body: JSON.stringify({ summary: 'Dito' }) }); } catch { /* segue com o mesmo id */ }
    }
    await supabase.from('google_tokens').update({ calendar_id: existente.id }).not('user_id', 'is', null);
    return existente.id;
  }
  const cal = await g('/calendars', { method: 'POST', body: JSON.stringify({ summary: 'Dito', timeZone: tz() }) });
  await supabase.from('google_tokens').update({ calendar_id: cal.id }).not('user_id', 'is', null);
  return cal.id;
}

// Leva a tarefa com horário para o Google Agenda (cria, atualiza ou apaga o evento).
export async function syncTask(task: Task, deleted = false): Promise<string | null> {
  const cal = await ensureCalendar();
  const id = task.gcal_event_id;
  if (deleted || !task.due_date || !task.due_time) {
    if (id) { try { await g(`/calendars/${encodeURIComponent(cal)}/events/${id}`, { method: 'DELETE' }); } catch { /* já apagado */ } }
    return null;
  }
  const [h, m] = task.due_time.slice(0, 5).split(':').map(Number);
  const endMin = h * 60 + m + (task.minutes || 30);
  const p = (n: number) => String(n).padStart(2, '0');
  const endTime = endMin >= 24 * 60 ? '23:59' : `${p(Math.floor(endMin / 60))}:${p(endMin % 60)}`;
  const body = {
    summary: `${task.done_at ? '✓ ' : ''}${task.title}`,
    description: task.first_step ? `Primeiro passo: ${task.first_step}` : 'Criado pelo Dito',
    start: { dateTime: `${task.due_date}T${task.due_time.slice(0, 5)}:00`, timeZone: tz() },
    end: { dateTime: `${task.due_date}T${endTime}:00`, timeZone: tz() },
  };
  if (id) {
    try { await g(`/calendars/${encodeURIComponent(cal)}/events/${id}`, { method: 'PATCH', body: JSON.stringify(body) }); return id; }
    catch { /* recria abaixo */ }
  }
  const ev = await g(`/calendars/${encodeURIComponent(cal)}/events`, { method: 'POST', body: JSON.stringify(body) });
  return ev.id;
}

// Aniversário: evento de dia inteiro que se repete todo ano, no calendário do Dito.
export async function criarAniversarioGoogle(nome: string, data: string): Promise<string | null> {
  const cal = await ensureCalendar();
  const fim = new Date(data + 'T12:00'); fim.setDate(fim.getDate() + 1);
  const p = (n: number) => String(n).padStart(2, '0');
  const ev = await g(`/calendars/${encodeURIComponent(cal)}/events`, { method: 'POST', body: JSON.stringify({
    summary: `🎂 Aniversário de ${nome}`, description: 'Criado pelo Dito',
    start: { date: data }, end: { date: `${fim.getFullYear()}-${p(fim.getMonth() + 1)}-${p(fim.getDate())}` },
    recurrence: ['RRULE:FREQ=YEARLY'], transparency: 'transparent',
    reminders: { useDefault: false, overrides: [{ method: 'popup', minutes: 9 * 60 }] },
  }) });
  return ev?.id || null;
}
