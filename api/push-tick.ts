// Roda a cada minuto (chamado pelo relógio do Supabase) e envia as notificações.
import * as webpush from 'web-push';
import { createClient } from '@supabase/supabase-js';
import { chavesGemini } from './_controle.js';

const SUPABASE_URL = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '';
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';

function local(tz: string, offsetMin = 0) {
  const d = new Date(Date.now() + offsetMin * 60000);
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(d).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, hm: `${p.hour}:${p.minute}`, min: Number(p.hour) * 60 + Number(p.minute) };
}
const toMin = (hm: string) => { const [h, m] = hm.split(':').map(Number); return h * 60 + m; };
const fmtL = (ml: number) => `${(ml / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 2 })} L`;
const NOTIF_PADRAO = { tarefa_antes: true, antecedencia: 10, tarefa_agora: true, remedio: true, remedio_lembrete: true, remedio_intervalo: 5, comida: true, agua: true, bom_dia: false, bom_dia_hora: '08:00', fim_do_dia: false, fim_do_dia_hora: '21:00', prazo_amanha: false, semana: false, silencio: false, silencio_de: '22:00', silencio_ate: '08:00', ansiedade: true, coach: true, som: 'dito-01', fixa: true, pular: true };
const list = (s: string | null) => (s || '').split(',').map((x) => x.trim()).filter((x) => /^\d{1,2}:\d{2}$/.test(x));

export const config = { maxDuration: 60 };

// iPhone sem conta paga da Apple: os avisos do servidor chegam pelo app grátis ntfy.
// A inscrição fica em push_subscriptions com endpoint "ntfy:<tópico secreto>".
async function enviarNtfy(endpoint: string, m: { title: string; body: string; url?: string }) {
  const topic = String(endpoint).slice(5);
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(topic)) return false;
  try {
    const r = await fetch('https://ntfy.sh/', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ topic, title: m.title, message: m.body, priority: 4, click: `dito://abrir${m.url && m.url !== '/' ? m.url : ''}` }),
    });
    return r.ok;
  } catch { return false; }
}


// Texto curto do coach para a notificação, sempre novo. Se a IA não responder, usa uma frase pronta.
async function fraseCoach(contexto: string, reserva: string) {
  const chaves = chavesGemini();
  if (!chaves.length) return reserva;
  for (const key of chaves) {
    try {
      const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 12000);
      const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-lite-latest:generateContent', {
        method: 'POST', signal: ctl.signal, headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: `Você é o coach pessoal, carinhoso e próximo, de uma pessoa com TDAH e ansiedade, dentro do app Dito. Escreva UMA notificação curta (até 120 caracteres), em português do Brasil, falando direto com a pessoa (palavras neutras de gênero, sem emoji, sem aspas). Puxe conversa: pergunte como ela está, se travou em algo ou se quer ajuda, usando a situação real abaixo. Nunca cobre nem culpe. Situação: ${contexto}` }] }], generationConfig: { temperature: 1, maxOutputTokens: 80, thinkingConfig: { thinkingBudget: 0 } } }),
      });
      clearTimeout(t);
      if (!r.ok) continue;
      const j = await r.json();
      const txt = String(j?.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text || '').join('') || '').replace(/["“”]/g, '').trim();
      if (txt && txt.length <= 180) return txt;
    } catch { continue; }
  }
  return reserva;
}

export default async function handler(req: { headers: Record<string, string | undefined> }, res: { status: (n: number) => { json: (b: unknown) => void } }) {
  if (req.headers.authorization !== `Bearer ${process.env.CRON_SECRET}`) return res.status(401).json({ erro: 'sem permissão' });
  if (!SUPABASE_URL || !SERVICE_KEY || !process.env.VAPID_PRIVATE_KEY) return res.status(500).json({ erro: 'faltam variáveis' });
  webpush.setVapidDetails('mailto:oi@dito.app', process.env.VAPID_PUBLIC_KEY || process.env.VITE_VAPID_PUBLIC_KEY || '', process.env.VAPID_PRIVATE_KEY);
  const db = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });

  const { data: subs } = await db.from('push_subscriptions').select('*');
  const byUser = new Map<string, typeof subs>();
  for (const s of subs || []) byUser.set(s.user_id, [...(byUser.get(s.user_id) || []), s]);
  let sent = 0;

  for (const [userId, us] of byUser) {
    const tz = us![0].tz || 'America/Sao_Paulo';
    const now = local(tz);
    const msgs: { key: string; title: string; body: string; url?: string }[] = [];

    const { data: st } = await db.from('settings').select('*').eq('user_id', userId).maybeSingle();
    const s = st || { meds_times: '', meal_times: '12:30, 19:30', water_every_min: 105, remedios: [], agua_meta_ml: 2000, agua_copo_ml: 250, prefs: {} };
    const n = { ...NOTIF_PADRAO, ...((s.prefs as { notif?: Record<string, unknown> } | null)?.notif || {}) } as typeof NOTIF_PADRAO;
    const ant = Number(n.antecedencia) || 10;

    // Avisos escolhidos em cada tarefa (itens tipo 'alerta'): 1 semana, 1 dia, 1 h, 30 min, 10 min antes e início da contagem.
    const { data: alertas } = await db.from('itens').select('dados').eq('user_id', userId).eq('tipo', 'alerta');
    const comProprios = new Set<string>();
    const ids = (alertas || []).map((a) => (a.dados as { task_id?: string })?.task_id).filter(Boolean) as string[];
    if (ids.length) {
      const { data: alvo } = await db.from('tasks').select('id,title,due_date,due_time').in('id', ids).is('done_at', null).is('status', null).not('due_date', 'is', null);
      const [ny, nm, nd] = now.date.split('-').map(Number);
      const hoje = Date.UTC(ny, nm - 1, nd);
      for (const a of alertas || []) {
        const d = a.dados as { task_id: string; antes?: number[]; contagem?: number | null };
        const t = (alvo || []).find((x) => x.id === d.task_id);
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
            msgs.push({ key: `lemb-${t.id}-${m}`, title: `🔔 Falta${/^1 /.test(nome) ? '' : 'm'} ${nome}`, body: `${t.title}, ${quando}${t.due_time ? ` às ${hora}` : ''}.` });
          }
        }
        const c = Number(d.contagem) || 0;
        if (c > 0 && falta <= c && falta >= c - 2) {
          const cd = Math.floor(c / 1440), ch = Math.floor((c % 1440) / 60), cm = c % 60;
          const nome = [cd ? `${cd} dia${cd > 1 ? 's' : ''}` : '', ch ? `${ch} h` : '', cm ? `${cm} min` : ''].filter(Boolean).join(' e ');
          msgs.push({ key: `cont-${t.id}`, title: '⏱️ Contagem começou', body: `Faltam ${nome} para ${t.title}. O tempo está correndo no Dito.` });
        }
      }
    }

    const { data: tasks } = await db.from('tasks').select('id,title,due_time').eq('user_id', userId).eq('due_date', now.date).is('done_at', null).is('status', null).not('due_time', 'is', null);
    for (const t of tasks || []) {
      const diff = toMin(t.due_time.slice(0, 5)) - now.min;
      if (n.tarefa_antes && !comProprios.has(t.id) && diff <= ant && diff >= ant - 2) msgs.push({ key: `antes-${t.id}`, title: `⏳ Começa em ${ant} min`, body: `${t.title}. Dá tempo de beber água e encerrar o que está fazendo.` });
      if (n.tarefa_agora && diff <= 0 && diff >= -1) msgs.push({ key: `agora-${t.id}`, title: '▶️ Começa agora', body: `${t.title}. Um passo pequeno já vale.` });
    }

    const { data: logs } = await db.from('cuidados_log').select('tipo,ref,ml').eq('user_id', userId).eq('dia', now.date);
    const tomados = new Set((logs || []).filter((l) => l.tipo === 'remedio').map((l) => l.ref));
    const remedios = (Array.isArray(s.remedios) ? s.remedios : []) as { nome: string; dose?: string; horarios: string[]; dias?: number[] }[];
    const diaSemana = new Date(`${now.date}T12:00:00Z`).getUTCDay();
    // Remédio: avisa na hora e repete a cada X min até marcar Tomei (em qualquer aparelho), até o fim do dia.
    const intervalo = Math.max(5, Number(n.remedio_intervalo) || 5);
    for (const r of remedios) {
      if (!r.nome || (Array.isArray(r.dias) && r.dias.length && !r.dias.includes(diaSemana))) continue;
      for (const h of r.horarios || []) {
        const key = `${r.nome}@${h}`;
        const d = now.min - toMin(h);
        if (!n.remedio || d < 0 || tomados.has(key)) continue;
        const nome = `${r.nome}${r.dose ? ` (${r.dose})` : ''}`;
        if (d <= 2) msgs.push({ key: `remedio-${key}`, title: '💊 Hora do remédio', body: `${nome}. Toque em Tomei no Dito.`, url: '/#cuidados' });
        else if (n.remedio_lembrete && d >= intervalo) {
          const k = Math.floor(d / intervalo);
          const atraso = d >= 60 ? `${Math.floor(d / 60)} h${d % 60 ? ` ${d % 60} min` : ''}` : `${d} min`;
          msgs.push({ key: `remedio2-${key}-${k}`, title: '💊 Ainda falta marcar o remédio', body: `${nome}, das ${h} (${atraso}). Já tomou? Toque em Tomei no Dito e eu paro de avisar.`, url: '/#cuidados' });
        }
      }
    }
    if (n.comida) for (const t of list(s.meal_times)) { const d = now.min - toMin(t); if (d >= 0 && d <= 2) msgs.push({ key: `comida-${t}`, title: '🍽️ Cuidado', body: 'Hora de comer alguma coisa.' }); }
    const meta = Number(s.agua_meta_ml) || 0;
    const bebido = (logs || []).filter((l) => l.tipo === 'agua').reduce((a, l) => a + (Number(l.ml) || 0), 0);
    const w = Number(s.water_every_min) || 0;
    if (n.agua && meta > 0 && bebido < meta && w > 0 && now.min >= 8 * 60 && now.min <= 22 * 60) {
      const slot = Math.floor((now.min - 8 * 60) / w);
      const falta = meta - bebido;
      const esperado = Math.round(meta * Math.min(1, (now.min - 8 * 60) / (14 * 60)));
      const copo = Number(s.agua_copo_ml) || 250;
      const dica = bebido + 50 < esperado ? `Você está ${fmtL(esperado - bebido)} atrás do ritmo: ${copo >= 500 ? 'meia garrafa' : 'um copo'} agora ajuda.` : 'Você está no ritmo. Só um gole para manter.';
      if (slot > 0 && (now.min - 8 * 60) % w <= 2) msgs.push({ key: `agua-${slot}`, title: '💧 Hora da água', body: `${dica} Faltam ${fmtL(falta)} para a meta.` });
    }

    // Resumos opcionais
    const naHora = (h: string) => { const d = now.min - toMin(h); return d >= 0 && d <= 2; };
    if (n.bom_dia && naHora(n.bom_dia_hora)) {
      const { data: hoje } = await db.from('tasks').select('title,priority').eq('user_id', userId).eq('due_date', now.date).is('done_at', null).is('status', null);
      const q = (hoje || []).length;
      const primeira = (hoje || []).find((t) => t.priority === 'essencial') || (hoje || [])[0];
      msgs.push({ key: 'bom-dia', title: '☀️ Bom dia', body: q ? `${q === 1 ? 'Uma tarefa' : `${q} tarefas`} para hoje. Comece por: ${primeira?.title}.` : 'Nada marcado para hoje. Dia livre!' });
    }
    if (n.fim_do_dia && naHora(n.fim_do_dia_hora)) msgs.push({ key: 'fim-dia', title: '🌙 Fechar o dia', body: '2 minutos para ver o que deu certo hoje. Sem cobrança.' });
    if (n.prazo_amanha && naHora('18:00')) {
      const amanha = local(tz, 24 * 60).date;
      const { data: am } = await db.from('tasks').select('title').eq('user_id', userId).eq('due_date', amanha).is('done_at', null).is('status', null).limit(3);
      if ((am || []).length) msgs.push({ key: 'prazo-amanha', title: '📌 Amanhã tem', body: (am || []).map((t) => t.title).join(' · ') });
    }
    if (n.semana && new Date(`${now.date}T12:00:00Z`).getUTCDay() === 0 && naHora('18:00')) msgs.push({ key: 'semana', title: '🗒️ Revisão da semana', body: '5 perguntas rápidas no Assistente para fechar a semana.' });

    // Check-in de ansiedade: 3 vezes ao dia, em horários que mudam a cada dia (manhã, tarde, começo da noite).
    if (n.ansiedade) {
      const sem = [...now.date].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 9973, 7);
      const slots = [10 * 60, 14 * 60 + 30, 18 * 60 + 30].map((b, i) => b + ((sem * (i + 3)) % 75));
      const FRASES = ['Está sentindo ansiedade agora? Toque para responder. Um minuto só.', 'Pausa rápida: como está o seu coração agora?', 'Respira. Como você está neste momento?'];
      slots.forEach((m, i) => { const d = now.min - m; if (d >= 0 && d <= 2) msgs.push({ key: `ansiedade-${i}`, title: '🫶 Como você está?', body: FRASES[(sem + i) % FRASES.length], url: '/#agora/ansiedade' }); });
    }

    // Coach puxando conversa: travou numa tarefa, dia parado e 2 check-ins com texto da IA.
    if (n.coach && now.min >= 8 * 60 && now.min <= 21 * 60 + 30) {
      for (const t of tasks || []) {
        const atraso = now.min - toMin(t.due_time.slice(0, 5));
        if (atraso >= 40 && atraso <= 42) msgs.push({ key: `travou-${t.id}`, title: 'Travou em algo?', body: `${t.title} ficou para trás, e tudo bem. Quer que eu quebre em um passo de 2 minutos?`, url: '/#agora' });
      }
      const sem = [...now.date].reduce((a, c) => (a * 17 + c.charCodeAt(0)) % 7919, 11);
      const slots = [11 * 60 + 10, 16 * 60 + 10, 20 * 60 + 15].map((b, i) => b + ((sem * (i + 2)) % 50));
      const parado = 15 * 60 + 30;
      const alvo = slots.findIndex((m) => now.min - m >= 0 && now.min - m <= 2);
      const ehParado = now.min - parado >= 0 && now.min - parado <= 2;
      if (alvo >= 0 || ehParado) {
        const key = alvo >= 0 ? `coach-${alvo}` : 'coach-parado';
        const { data: ja } = await db.from('push_log').select('key').eq('user_id', userId).eq('day', now.date).eq('key', key).maybeSingle();
        if (!ja) {
          const inicioDia = new Date(Date.now() - now.min * 60000).toISOString();
          const { data: pend } = await db.from('tasks').select('title,due_time').eq('user_id', userId).eq('due_date', now.date).is('done_at', null).is('status', null).limit(8);
          const { count: feitas } = await db.from('tasks').select('id', { count: 'exact', head: true }).eq('user_id', userId).gte('done_at', inicioDia);
          const qp = (pend || []).length, qf = feitas || 0;
          if (ehParado ? qf === 0 && qp > 0 : true) {
            const ctx = `agora são ${now.hm}; ${qf} tarefa(s) feita(s) hoje; ${qp} pendente(s) hoje${qp ? `: ${(pend || []).slice(0, 4).map((x) => x.title).join(', ')}` : ''}${ehParado ? '. Ainda não concluiu nada hoje: ofereça ajuda para começar pela menor.' : alvo === 2 ? '. É começo da noite: pergunte como foi o dia e lembre de descansar.' : ''}`;
            const reserva = ehParado ? 'O dia está pesado? Eu escolho a menor tarefa e a gente começa junto, só 2 minutos.' : qf ? `Você já fez ${qf} coisa(s) hoje. Como você está? Precisa de ajuda com algo?` : 'Como você está agora? Se travou em algo, toque aqui que eu te ajudo a dar o primeiro passo.';
            msgs.push({ key, title: 'Seu coach', body: await fraseCoach(ctx, reserva), url: '/#agora' });
          }
        }
      }
    }

    // Horário de silêncio: só remédio passa.
    if (n.silencio) {
      const de = toMin(n.silencio_de), ate = toMin(n.silencio_ate);
      const dentro = de <= ate ? now.min >= de && now.min < ate : now.min >= de || now.min < ate;
      if (dentro) for (let i = msgs.length - 1; i >= 0; i--) if (!msgs[i].key.startsWith('remedio')) msgs.splice(i, 1);
    }

    for (const m of msgs) {
      const { error } = await db.from('push_log').insert({ user_id: userId, key: m.key, day: now.date });
      if (error) continue; // já avisado
      for (const sub of us!) {
        if (String(sub.endpoint).startsWith('ntfy:')) {
          // O app de iPhone já agenda sozinho tarefas, remédio na hora e comida: não repetir.
          if (/^(antes-|agora-|remedio-|comida-|lemb-|cont-)/.test(m.key)) continue;
          if (await enviarNtfy(sub.endpoint, m)) sent += 1;
          continue;
        }
        if (String(sub.endpoint).startsWith('desktop:')) {
          await db.from('desktop_queue').insert({ user_id: userId, endpoint: sub.endpoint, title: m.title, body: m.body });
          sent += 1;
          continue;
        }
        try {
          await webpush.sendNotification({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, JSON.stringify({ title: m.title, body: m.body, tag: m.key, url: m.url || '/', fixa: n.fixa !== false, som: n.som !== 'nenhum' }));
          sent += 1;
        } catch (e) {
          const code = (e as { statusCode?: number }).statusCode;
          if (code === 404 || code === 410) await db.from('push_subscriptions').delete().eq('id', sub.id);
        }
      }
    }
  }
  return res.status(200).json({ ok: true, enviados: sent });
}
