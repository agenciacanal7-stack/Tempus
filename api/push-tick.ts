// Roda a cada minuto (chamado pelo relógio do Supabase) e envia as notificações.
// Isolamento estrito (C1 + A3 + SEG-13): toda consulta privilegiada restringe user_id explicitamente,
// nunca confia em IDs vindos de dados do usuário sem validar titularidade e valida conta ativa/aprovada/vigente
// (e-mail confirmado, não deletada, não banida, sem bypass para o dono) antes de carregar conteúdo ou despachar notificações.
import * as crypto from 'node:crypto';
import * as webpush from 'web-push';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { verificarContaElegivelPorUserId } from './_controle.js';
import { criarPayloadPushIndividual, validarEndpointPushSeguro } from './_push_seguro.js';

const SUPABASE_URL = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '';
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const CONCORRENCIA_CONTAS = 10;
const ORCAMENTO_EXECUCAO_MS = 50_000;
const TIMEOUT_ENVIO_MS = 8_000;
const TAMANHO_PAGINA_SUBS = 500;
const CUIDADOS_KEY_RE = /^(remedio-|remedio2-|comida-|agua-)/;

export type PushSubRow = {
  id: string;
  user_id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  tz?: string | null;
};

export type PushTickReq = { method?: string; headers: Record<string, string | undefined> };
export type PushTickRes = { status: (n: number) => { json: (b: unknown) => void } };
export type PushTickDeps = {
  db?: SupabaseClient;
  webpushImpl?: Pick<typeof webpush, 'setVapidDetails' | 'sendNotification'>;
  fetchImpl?: typeof fetch;
  cronSecret?: string;
  agoraMs?: () => number;
  concorrencia?: number;
  orcamentoMs?: number;
  timeoutEnvioMs?: number;
  tamanhoPaginaSubs?: number;
};

function compararSegredoSeguro(recebido: string, esperado: string): boolean {
  if (!recebido || !esperado) return false;
  const a = Buffer.from(recebido, 'utf8');
  const b = Buffer.from(esperado, 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function ehConflitoDuplicidade(err: unknown): boolean {
  const e = err as { code?: string; message?: string } | null | undefined;
  return e?.code === '23505' || /duplicate key/i.test(String(e?.message || ''));
}

function comTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('timeout')), ms);
    p.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e) => {
        clearTimeout(t);
        reject(e);
      },
    );
  });
}

// Combina a verificação centralizada de _controle.ts (convites por user_id/email, assinatura/vigência e flags)
// com as travas fail-closed adicionais do SEG-13 (deleted_at, email_confirmed_at válido e banned_until corrompido)
// em uma única chamada a db.auth.admin.getUserById.
async function verificarContaElegivelPushTick(
  db: SupabaseClient,
  userId: string,
  agoraMs: number,
) {
  let authUserSeguro = false;
  const wrappedAdmin = {
    getUserById: async (uid: string) => {
      const res = await db.auth.admin.getUserById(uid);
      const u = res?.data?.user as
        | { id?: string; email_confirmed_at?: string | null; banned_until?: string | null; deleted_at?: string | null }
        | undefined;
      if (!res?.error && u && u.id === uid && !u.deleted_at) {
        const emailOk =
          typeof u.email_confirmed_at === 'string' && Number.isFinite(Date.parse(u.email_confirmed_at));
        let banOk = true;
        if (u.banned_until != null && String(u.banned_until).trim() !== '') {
          const banMs = Date.parse(String(u.banned_until));
          if (!Number.isFinite(banMs) || banMs > agoraMs) banOk = false;
        }
        if (emailOk && banOk) authUserSeguro = true;
      }
      return res;
    },
  };
  const wrappedAuth = new Proxy(db.auth, {
    get(target, prop) {
      if (prop === 'admin') return wrappedAdmin;
      const val = Reflect.get(target, prop, target);
      return typeof val === 'function' ? val.bind(target) : val;
    },
  });
  const wrappedDb = new Proxy(db, {
    get(target, prop) {
      if (prop === 'auth') return wrappedAuth;
      const val = Reflect.get(target, prop, target);
      return typeof val === 'function' ? val.bind(target) : val;
    },
  }) as SupabaseClient;

  const res = await verificarContaElegivelPorUserId(wrappedDb, userId, { agoraMs });
  if (!res.ok || !authUserSeguro) return { ok: false as const, permitirCuidados: false };
  return res;
}

function local(tz: string, offsetMin = 0, agoraMs = Date.now()) {
  const d = new Date(agoraMs + offsetMin * 60000);
  let fmt: Intl.DateTimeFormat;
  try {
    fmt = new Intl.DateTimeFormat('en-CA', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    });
  } catch {
    fmt = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Sao_Paulo',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    });
  }
  const p = Object.fromEntries(fmt.formatToParts(d).map((x) => [x.type, x.value]));
  return {
    date: `${p.year}-${p.month}-${p.day}`,
    hm: `${p.hour}:${p.minute}`,
    min: Number(p.hour) * 60 + Number(p.minute),
  };
}
const toMin = (hm: string) => {
  const [h, m] = hm.split(':').map(Number);
  return h * 60 + m;
};
const fmtL = (ml: number) => `${(ml / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 2 })} L`;
const NOTIF_PADRAO = {
  tarefa_antes: true,
  antecedencia: 10,
  tarefa_agora: true,
  remedio: true,
  remedio_lembrete: true,
  remedio_intervalo: 5,
  comida: true,
  agua: true,
  bom_dia: false,
  bom_dia_hora: '08:00',
  fim_do_dia: false,
  fim_do_dia_hora: '21:00',
  prazo_amanha: false,
  semana: false,
  silencio: false,
  silencio_de: '22:00',
  silencio_ate: '08:00',
  ansiedade: true,
  coach: true,
  som: 'dito-01',
  fixa: true,
  pular: true,
};
const list = (s: string | null) =>
  (s || '')
    .split(',')
    .map((x) => x.trim())
    .filter((x) => /^\d{1,2}:\d{2}$/.test(x));

export const config = { maxDuration: 60 };

// iPhone sem conta paga da Apple: envia apenas um aviso genérico sem expor o conteúdo pessoal a intermediário público.
// O texto original dos compromissos permanece preservado no Web Push (VAPID), Desktop e notificações locais do iPhone.
async function enviarNtfy(
  endpoint: string,
  fetchImpl: typeof fetch = fetch,
  timeoutMs = TIMEOUT_ENVIO_MS,
): Promise<'ok' | 'timeout' | 'erro'> {
  const topic = String(endpoint).slice(5);
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(topic)) return 'erro';
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await fetchImpl('https://ntfy.sh/', {
      method: 'POST',
      redirect: 'error',
      signal: ctl.signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        topic,
        title: 'Dito',
        message: 'Você tem um lembrete no Dito. Abra o app para ver.',
        priority: 4,
        click: 'dito://abrir',
      }),
    });
    return r.ok ? 'ok' : 'erro';
  } catch (e) {
    return (e as { name?: string })?.name === 'AbortError' ? 'timeout' : 'erro';
  } finally {
    clearTimeout(t);
  }
}

// Privacidade 1.1.4 (SEG-13): bloqueia envio de conteúdo privado para IA externa pelo cron e usa sempre fallback local seguro.
async function fraseCoach(_contexto: string, reserva: string): Promise<string> {
  return reserva;
}

export async function processarPushTick(req: PushTickReq, res: PushTickRes, deps: PushTickDeps = {}) {
  if (req.method && req.method !== 'POST' && req.method !== 'GET') {
    return res.status(405).json({ erro: 'método não permitido' });
  }
  const secret = deps.cronSecret !== undefined ? deps.cronSecret : (process.env.CRON_SECRET || '');
  if (!secret || !compararSegredoSeguro(String(req.headers.authorization || ''), `Bearer ${secret}`)) {
    return res.status(401).json({ erro: 'sem permissão' });
  }

  let dbInit = deps.db;
  if (!dbInit) {
    if (!SUPABASE_URL || !SERVICE_KEY || !process.env.VAPID_PRIVATE_KEY) {
      return res.status(500).json({ erro: 'faltam variáveis' });
    }
    dbInit = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });
  }
  const db: SupabaseClient = dbInit;

  const wp = deps.webpushImpl || webpush;
  const fetchImpl = deps.fetchImpl || fetch;
  const agoraMsFn = deps.agoraMs || (() => Date.now());
  const concorrencia = Math.max(1, Math.min(20, deps.concorrencia ?? CONCORRENCIA_CONTAS));
  const orcamentoMs = deps.orcamentoMs ?? ORCAMENTO_EXECUCAO_MS;
  const timeoutEnvioMs = deps.timeoutEnvioMs ?? TIMEOUT_ENVIO_MS;
  const tamanhoPagina = Math.max(1, Math.min(1000, deps.tamanhoPaginaSubs ?? TAMANHO_PAGINA_SUBS));
  const inicioExecucao = Date.now();
  const semOrcamento = () => Date.now() - inicioExecucao >= orcamentoMs;

  if (!deps.webpushImpl && process.env.VAPID_PRIVATE_KEY) {
    wp.setVapidDetails(
      'mailto:oi@dito.app',
      process.env.VAPID_PUBLIC_KEY || process.env.VITE_VAPID_PUBLIC_KEY || '',
      process.env.VAPID_PRIVATE_KEY,
    );
  }

  let sent = 0;
  let duplicados = 0;
  let falhasEnvio = 0;
  let timeouts = 0;
  let errosLog = 0;
  let truncados = 0;

  // Pagina inscrições de forma determinística para evitar truncamento silencioso no limite padrão de 1000 linhas do PostgREST.
  const byUser = new Map<string, PushSubRow[]>();
  for (let offset = 0; ; offset += tamanhoPagina) {
    if (semOrcamento()) {
      truncados += 1;
      break;
    }
    const { data: pagina, error: subsErr } = await db
      .from('push_subscriptions')
      .select('id, user_id, endpoint, p256dh, auth, tz')
      .order('id', { ascending: true })
      .range(offset, offset + tamanhoPagina - 1);
    if (subsErr) {
      return res.status(503).json({ erro: 'Falha ao consultar dispositivos autorizados.' });
    }
    const rows = (pagina || []) as PushSubRow[];
    for (const s of rows) {
      if (!s?.id || !s?.user_id || !s?.endpoint) continue;
      byUser.set(s.user_id, [...(byUser.get(s.user_id) || []), s]);
    }
    if (rows.length < tamanhoPagina) break;
  }

  async function processarUsuario(userId: string, us: PushSubRow[]) {
    if (semOrcamento()) {
      truncados += 1;
      return;
    }
    const agoraInicio = agoraMsFn();

    // Gate 1 (A3 + SEG-13): valida conta aprovada, ativa, dentro da vigência, e-mail confirmado, não deletada e não banida antes de ler qualquer dado.
    const elegivel = await verificarContaElegivelPushTick(db, userId, agoraInicio);
    if (!elegivel.ok) return;

    const tz = us[0]?.tz || 'America/Sao_Paulo';
    const now = local(tz, 0, agoraInicio);
    const msgs: { key: string; title: string; body: string; url?: string }[] = [];

    const { data: st, error: stErr } = await db
      .from('settings')
      .select('*')
      .eq('user_id', userId)
      .maybeSingle();
    if (stErr) return;
    if (st && st.user_id && st.user_id !== userId) return;

    const s = st || {
      meds_times: '',
      meal_times: '12:30, 19:30',
      water_every_min: 105,
      remedios: [],
      agua_meta_ml: 2000,
      agua_copo_ml: 250,
      prefs: {},
    };
    const n = {
      ...NOTIF_PADRAO,
      ...((s.prefs as { notif?: Record<string, unknown> } | null)?.notif || {}),
    } as typeof NOTIF_PADRAO;
    const ant = Number(n.antecedencia) || 10;

    // Gate C1: avisos escolhidos por tarefa (itens tipo 'alerta') restringem tasks ao user_id legítimo no banco e em memória.
    // Referências órfãs ou apontando para tarefas de outra conta são silenciosamente ignoradas sem expor conteúdo.
    const { data: alertas, error: alertasErr } = await db
      .from('itens')
      .select('user_id,dados')
      .eq('user_id', userId)
      .eq('tipo', 'alerta');
    if (alertasErr) return;

    const alertasProprios = (alertas || []).filter((a) => !a.user_id || a.user_id === userId);
    const comProprios = new Set<string>();
    const ids = Array.from(
      new Set(
        alertasProprios
          .map((a) => String((a.dados as { task_id?: string })?.task_id || '').trim())
          .filter((id) => id.length > 0 && id.length <= 80),
      ),
    );

    if (ids.length) {
      const { data: alvo, error: alvoErr } = await db
        .from('tasks')
        .select('id,user_id,title,due_date,due_time')
        .eq('user_id', userId)
        .in('id', ids)
        .is('done_at', null)
        .is('status', null)
        .not('due_date', 'is', null);
      if (alvoErr) return;

      const alvoSeguro = (alvo || []).filter((x) => x.user_id === userId);
      const [ny, nm, nd] = now.date.split('-').map(Number);
      const hoje = Date.UTC(ny, nm - 1, nd);

      for (const a of alertasProprios) {
        const d = a.dados as { task_id?: string; antes?: number[]; contagem?: number | null };
        const t = alvoSeguro.find((x) => x.id === d?.task_id);
        if (!t) continue;
        const [y, mo, dd] = String(t.due_date).split('-').map(Number);
        const hora = (t.due_time || '09:00').slice(0, 5);
        const falta = Math.round((Date.UTC(y, mo - 1, dd) - hoje) / 60000) + toMin(hora) - now.min;
        const antes = (Array.isArray(d.antes) ? d.antes : []).map(Number).filter((m) => m > 0);
        if (antes.length) comProprios.add(t.id);
        for (const m of antes) {
          if (falta <= m && falta >= m - 2) {
            const nome = m === 10080 ? '1 semana' : m === 1440 ? '1 dia' : m >= 60 && m % 60 === 0 ? `${m / 60} h` : `${m} min`;
            const quando = m >= 10080 ? 'daqui a 1 semana' : m >= 1440 ? 'amanhã' : 'hoje';
            msgs.push({
              key: `lemb-${t.id}-${m}`,
              title: `🔔 Falta${/^1 /.test(nome) ? '' : 'm'} ${nome}`,
              body: `${t.title}, ${quando}${t.due_time ? ` às ${hora}` : ''}.`,
            });
          }
        }
        const c = Number(d.contagem) || 0;
        if (c > 0 && falta <= c && falta >= c - 2) {
          const cd = Math.floor(c / 1440);
          const ch = Math.floor((c % 1440) / 60);
          const cm = c % 60;
          const nome = [cd ? `${cd} dia${cd > 1 ? 's' : ''}` : '', ch ? `${ch} h` : '', cm ? `${cm} min` : ''].filter(Boolean).join(' e ');
          msgs.push({
            key: `cont-${t.id}`,
            title: '⏱️ Contagem começou',
            body: `Faltam ${nome} para ${t.title}. O tempo está correndo no Dito.`,
          });
        }
      }
    }

    const { data: tasksRaw, error: tasksErr } = await db
      .from('tasks')
      .select('id,user_id,title,due_time')
      .eq('user_id', userId)
      .eq('due_date', now.date)
      .is('done_at', null)
      .is('status', null)
      .not('due_time', 'is', null);
    if (tasksErr) return;

    const tasks = (tasksRaw || []).filter((t) => !t.user_id || t.user_id === userId);
    for (const t of tasks) {
      const diff = toMin(t.due_time.slice(0, 5)) - now.min;
      if (n.tarefa_antes && !comProprios.has(t.id) && diff <= ant && diff >= ant - 2) {
        msgs.push({
          key: `antes-${t.id}`,
          title: `⏳ Começa em ${ant} min`,
          body: `${t.title}. Dá tempo de beber água e encerrar o que está fazendo.`,
        });
      }
      if (n.tarefa_agora && diff <= 0 && diff >= -1) {
        msgs.push({
          key: `agora-${t.id}`,
          title: '▶️ Começa agora',
          body: `${t.title}. Um passo pequeno já vale.`,
        });
      }
    }

    if (elegivel.permitirCuidados) {
      const { data: logsRaw, error: logsErr } = await db
        .from('cuidados_log')
        .select('user_id,tipo,ref,ml')
        .eq('user_id', userId)
        .eq('dia', now.date);
      if (logsErr) return;

      const logs = (logsRaw || []).filter((l) => !l.user_id || l.user_id === userId);
      const tomados = new Set(logs.filter((l) => l.tipo === 'remedio').map((l) => l.ref));
      const remedios = (Array.isArray(s.remedios) ? s.remedios : []) as { nome: string; dose?: string; horarios: string[]; dias?: number[] }[];
      const diaSemana = new Date(`${now.date}T12:00:00Z`).getUTCDay();
      const intervalo = Math.max(5, Number(n.remedio_intervalo) || 5);
      for (const r of remedios) {
        if (!r.nome || (Array.isArray(r.dias) && r.dias.length && !r.dias.includes(diaSemana))) continue;
        for (const h of r.horarios || []) {
          const key = `${r.nome}@${h}`;
          const d = now.min - toMin(h);
          if (!n.remedio || d < 0 || tomados.has(key)) continue;
          const nome = `${r.nome}${r.dose ? ` (${r.dose})` : ''}`;
          if (d <= 2) {
            msgs.push({ key: `remedio-${key}`, title: '💊 Hora do remédio', body: `${nome}. Toque em Tomei no Dito.`, url: '/#cuidados' });
          } else if (n.remedio_lembrete && d >= intervalo) {
            const k = Math.floor(d / intervalo);
            const atraso = d >= 60 ? `${Math.floor(d / 60)} h${d % 60 ? ` ${d % 60} min` : ''}` : `${d} min`;
            msgs.push({
              key: `remedio2-${key}-${k}`,
              title: '💊 Ainda falta marcar o remédio',
              body: `${nome}, das ${h} (${atraso}). Já tomou? Toque em Tomei no Dito e eu paro de avisar.`,
              url: '/#cuidados',
            });
          }
        }
      }
      if (n.comida) {
        for (const t of list(s.meal_times)) {
          const d = now.min - toMin(t);
          if (d >= 0 && d <= 2) msgs.push({ key: `comida-${t}`, title: '🍽️ Cuidado', body: 'Hora de comer alguma coisa.' });
        }
      }
      const meta = Number(s.agua_meta_ml) || 0;
      const bebido = logs.filter((l) => l.tipo === 'agua').reduce((a, l) => a + (Number(l.ml) || 0), 0);
      const w = Number(s.water_every_min) || 0;
      if (n.agua && meta > 0 && bebido < meta && w > 0 && now.min >= 8 * 60 && now.min <= 22 * 60) {
        const slot = Math.floor((now.min - 8 * 60) / w);
        const falta = meta - bebido;
        const esperado = Math.round(meta * Math.min(1, (now.min - 8 * 60) / (14 * 60)));
        const copo = Number(s.agua_copo_ml) || 250;
        const dica =
          bebido + 50 < esperado
            ? `Você está ${fmtL(esperado - bebido)} atrás do ritmo: ${copo >= 500 ? 'meia garrafa' : 'um copo'} agora ajuda.`
            : 'Você está no ritmo. Só um gole para manter.';
        if (slot > 0 && (now.min - 8 * 60) % w <= 2) {
          msgs.push({ key: `agua-${slot}`, title: '💧 Hora da água', body: `${dica} Faltam ${fmtL(falta)} para a meta.` });
        }
      }
    }

    // Resumos opcionais
    const naHora = (h: string) => {
      const d = now.min - toMin(h);
      return d >= 0 && d <= 2;
    };
    if (n.bom_dia && naHora(n.bom_dia_hora)) {
      const { data: hojeRaw, error: hojeErr } = await db
        .from('tasks')
        .select('user_id,title,priority')
        .eq('user_id', userId)
        .eq('due_date', now.date)
        .is('done_at', null)
        .is('status', null);
      if (!hojeErr) {
        const hoje = (hojeRaw || []).filter((t) => !t.user_id || t.user_id === userId);
        const q = hoje.length;
        const primeira = hoje.find((t) => t.priority === 'essencial') || hoje[0];
        msgs.push({
          key: 'bom-dia',
          title: '☀️ Bom dia',
          body: q ? `${q === 1 ? 'Uma tarefa' : `${q} tarefas`} para hoje. Comece por: ${primeira?.title}.` : 'Nada marcado para hoje. Dia livre!',
        });
      }
    }
    if (n.fim_do_dia && naHora(n.fim_do_dia_hora)) {
      msgs.push({ key: 'fim-dia', title: '🌙 Fechar o dia', body: '2 minutos para ver o que deu certo hoje. Sem cobrança.' });
    }
    if (n.prazo_amanha && naHora('18:00')) {
      const amanha = local(tz, 24 * 60, agoraInicio).date;
      const { data: amRaw, error: amErr } = await db
        .from('tasks')
        .select('user_id,title')
        .eq('user_id', userId)
        .eq('due_date', amanha)
        .is('done_at', null)
        .is('status', null)
        .limit(3);
      if (!amErr) {
        const am = (amRaw || []).filter((t) => !t.user_id || t.user_id === userId);
        if (am.length) msgs.push({ key: 'prazo-amanha', title: '📌 Amanhã tem', body: am.map((t) => t.title).join(' · ') });
      }
    }
    if (n.semana && new Date(`${now.date}T12:00:00Z`).getUTCDay() === 0 && naHora('18:00')) {
      msgs.push({ key: 'semana', title: '🗒️ Revisão da semana', body: '5 perguntas rápidas no Assistente para fechar a semana.' });
    }

    // Check-in de ansiedade: 3 vezes ao dia
    if (n.ansiedade) {
      const sem = [...now.date].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 9973, 7);
      const slots = [10 * 60, 14 * 60 + 30, 18 * 60 + 30].map((b, i) => b + ((sem * (i + 3)) % 75));
      const FRASES = [
        'Está sentindo ansiedade agora? Toque para responder. Um minuto só.',
        'Pausa rápida: como está o seu coração agora?',
        'Respira. Como você está neste momento?',
      ];
      slots.forEach((m, i) => {
        const d = now.min - m;
        if (d >= 0 && d <= 2) msgs.push({ key: `ansiedade-${i}`, title: '🫶 Como você está?', body: FRASES[(sem + i) % FRASES.length], url: '/#agora/ansiedade' });
      });
    }

    // Coach puxando conversa: respeita elegibilidade de IA (flags + pausa global + privacidade).
    if (n.coach && now.min >= 8 * 60 && now.min <= 21 * 60 + 30) {
      for (const t of tasks) {
        const atraso = now.min - toMin(t.due_time.slice(0, 5));
        if (atraso >= 40 && atraso <= 42) {
          msgs.push({
            key: `travou-${t.id}`,
            title: 'Travou em algo?',
            body: `${t.title} ficou para trás, e tudo bem. Quer que eu quebre em um passo de 2 minutos?`,
            url: '/#agora',
          });
        }
      }
      const sem = [...now.date].reduce((a, c) => (a * 17 + c.charCodeAt(0)) % 7919, 11);
      const slots = [11 * 60 + 10, 16 * 60 + 10, 20 * 60 + 15].map((b, i) => b + ((sem * (i + 2)) % 50));
      const parado = 15 * 60 + 30;
      const alvoIdx = slots.findIndex((m) => now.min - m >= 0 && now.min - m <= 2);
      const ehParado = now.min - parado >= 0 && now.min - parado <= 2;
      if (alvoIdx >= 0 || ehParado) {
        const key = alvoIdx >= 0 ? `coach-${alvoIdx}` : 'coach-parado';
        const { data: ja } = await db
          .from('push_log')
          .select('key')
          .eq('user_id', userId)
          .eq('day', now.date)
          .eq('key', key)
          .maybeSingle();
        if (!ja) {
          const inicioDia = new Date(agoraInicio - now.min * 60000).toISOString();
          const [{ data: pendRaw, error: pendErr }, { count: feitas, error: feitasErr }] = await Promise.all([
            db.from('tasks').select('user_id,title,due_time').eq('user_id', userId).eq('due_date', now.date).is('done_at', null).is('status', null).limit(8),
            db.from('tasks').select('id', { count: 'exact', head: true }).eq('user_id', userId).gte('done_at', inicioDia),
          ]);
          if (!pendErr && !feitasErr) {
            const pend = (pendRaw || []).filter((x) => !x.user_id || x.user_id === userId);
            const qp = pend.length;
            const qf = feitas || 0;
            if (ehParado ? qf === 0 && qp > 0 : true) {
              const reserva = ehParado
                ? 'O dia está pesado? Eu escolho a menor tarefa e a gente começa junto, só 2 minutos.'
                : qf
                  ? `Você já fez ${qf} coisa(s) hoje. Como você está? Precisa de ajuda com algo?`
                  : 'Como você está agora? Se travou em algo, toque aqui que eu te ajudo a dar o primeiro passo.';
              msgs.push({ key, title: 'Seu coach', body: await fraseCoach('', reserva), url: '/#agora' });
            }
          }
        }
      }
    }

    // Horário de silêncio: só remédio passa.
    if (n.silencio) {
      const de = toMin(n.silencio_de);
      const ate = toMin(n.silencio_ate);
      const dentro = de <= ate ? now.min >= de && now.min < ate : now.min >= de || now.min < ate;
      if (dentro) {
        for (let i = msgs.length - 1; i >= 0; i--) {
          if (!msgs[i].key.startsWith('remedio')) msgs.splice(i, 1);
        }
      }
    }

    if (!msgs.length) return;
    if (semOrcamento()) {
      truncados += 1;
      return;
    }

    // Gate 2 (revalidação antes do despacho): garante que a conta continua elegível, revalida permitirCuidados
    // e confirma titularidade atual dos dispositivos antes de reservar push_log ou enviar.
    const recheckConta = await verificarContaElegivelPushTick(db!, userId, agoraMsFn());
    if (!recheckConta.ok) return;
    const msgsAutorizadas = recheckConta.permitirCuidados
      ? msgs
      : msgs.filter((m) => !CUIDADOS_KEY_RE.test(m.key));
    if (!msgsAutorizadas.length) return;

    const subIds = us.map((s) => s.id);
    const { data: subsAtuais, error: subRecheckErr } = await db!
      .from('push_subscriptions')
      .select('id, user_id, endpoint, p256dh, auth, tz')
      .eq('user_id', userId)
      .in('id', subIds);
    if (subRecheckErr) return;

    const subsAutorizadas = ((subsAtuais || []) as PushSubRow[]).filter(
      (s) => s.user_id === userId && Boolean(s.endpoint),
    );
    if (!subsAutorizadas.length) return;

    for (const m of msgsAutorizadas) {
      if (semOrcamento()) {
        truncados += 1;
        break;
      }
      const { error } = await db!.from('push_log').insert({ user_id: userId, key: m.key, day: now.date });
      if (error) {
        if (ehConflitoDuplicidade(error)) duplicados += 1;
        else errosLog += 1;
        continue; // deduplicação atômica (23505) ou falha real de reserva (não despacha)
      }
      for (const sub of subsAutorizadas) {
        if (semOrcamento()) {
          truncados += 1;
          break;
        }
        if (sub.user_id !== userId) continue;
        const vEp = validarEndpointPushSeguro(sub.endpoint);
        if (!vEp.valido) continue;
        if (vEp.tipo === 'ntfy') {
          // O app de iPhone já agenda sozinho tarefas, remédio na hora e comida: não repetir.
          if (/^(antes-|agora-|remedio-|comida-|lemb-|cont-)/.test(m.key)) continue;
          const rNtfy = await enviarNtfy(sub.endpoint, fetchImpl, timeoutEnvioMs);
          if (rNtfy === 'ok') sent += 1;
          else {
            falhasEnvio += 1;
            if (rNtfy === 'timeout') timeouts += 1;
          }
          continue;
        }
        if (vEp.tipo === 'desktop') {
          const { error: dqErr } = await db!.from('desktop_queue').insert({ user_id: userId, endpoint: sub.endpoint, title: m.title, body: m.body });
          if (!dqErr) sent += 1;
          else falhasEnvio += 1;
          continue;
        }
        try {
          await comTimeout(
            wp.sendNotification(
              { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
              JSON.stringify(
                criarPayloadPushIndividual({
                  uid: userId,
                  title: m.title,
                  body: m.body,
                  tag: m.key,
                  url: m.url || '/',
                  fixa: n.fixa !== false,
                  som: n.som !== 'nenhum',
                  sentAt: agoraMsFn(),
                }),
              ),
              { timeout: timeoutEnvioMs },
            ),
            timeoutEnvioMs,
          );
          sent += 1;
        } catch (e) {
          const errObj = e as { statusCode?: number; message?: string; name?: string };
          if (errObj.statusCode === 404 || errObj.statusCode === 410) {
            await db!.from('push_subscriptions').delete().eq('id', sub.id).eq('user_id', userId);
          } else {
            falhasEnvio += 1;
            if (errObj.message === 'timeout' || errObj.name === 'AbortError') timeouts += 1;
          }
        }
      }
    }
  }

  const entradas = Array.from(byUser.entries());
  let cursor = 0;
  await Promise.all(
    Array.from({ length: Math.min(concorrencia, entradas.length) }, async () => {
      while (cursor < entradas.length) {
        const idx = cursor++;
        const [uid, listSubs] = entradas[idx];
        try {
          await processarUsuario(uid, listSubs);
        } catch {
          falhasEnvio += 1;
        }
      }
    }),
  );

  // Limpeza preventiva e não bloqueante apenas de registros vencidos (FIX-02).
  // Margem de 1h em desktop_queue (além dos 15 min do /api/avisos) para evitar corrida de relógio.
  if (!semOrcamento() && db) {
    try {
      const agoraMs = agoraMsFn();
      const agoraIso = new Date(agoraMs).toISOString();
      const limiteFilaIso = new Date(agoraMs - 60 * 60 * 1000).toISOString();
      const delFila = db.from('desktop_queue').delete() as { lt?: (col: string, val: string) => PromiseLike<unknown> };
      if (typeof delFila?.lt === 'function') await delFila.lt('created_at', limiteFilaIso);
      const delOauth = db.from('google_oauth_states').delete() as { lt?: (col: string, val: string) => PromiseLike<unknown> };
      if (typeof delOauth?.lt === 'function') await delOauth.lt('expires_at', agoraIso);
    } catch {
      // Falha na poda não deve afetar o envio de notificações.
    }
  }

  const parcial = errosLog > 0 || falhasEnvio > 0 || timeouts > 0 || truncados > 0;
  return res.status(parcial ? 207 : 200).json({
    ok: !parcial,
    parcial,
    enviados: sent,
    duplicados,
    falhas_envio: falhasEnvio,
    timeouts,
    erros_log: errosLog,
    truncados,
  });
}

export default async function handler(req: PushTickReq, res: PushTickRes) {
  return processarPushTick(req, res);
}
