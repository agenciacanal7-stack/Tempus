// Porta das IAs: Claude e ChatGPT criam, listam e concluem tarefas no Dito.
// - /api/mcp      → servidor MCP (Claude, ChatGPT conectores)
// - /api/tarefas  → API simples (ChatGPT GPT com Ações)
// A chave pessoal vem em ?k=..., ou no cabeçalho Authorization: Bearer ...
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

type Req = { method?: string; url?: string; headers: Record<string, string | string[] | undefined>; body?: unknown; query?: Record<string, string | string[]> };
type Res = { status: (n: number) => Res; json: (b: unknown) => void; setHeader: (k: string, v: string) => void; end: (s?: string) => void };

const TZ = 'America/Sao_Paulo';

function hojeSP(offsetDays = 0): string {
  const d = new Date(Date.now() + offsetDays * 86400000);
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}
function diaSemanaSP(): string {
  return new Intl.DateTimeFormat('pt-BR', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date());
}

type NovaTarefa = { titulo?: string; title?: string; data?: string; hora?: string; duracao_min?: number; notas?: string; essencial?: boolean; lista?: string; repetir?: string; prioridade?: string; tags?: string[]; subtarefas?: string[]; tipo?: string };

const DATA_RE = /^\d{4}-\d{2}-\d{2}$/;
const HORA_RE = /^\d{1,2}:\d{2}$/;

export const config = { maxDuration: 60 };

// Texto cru (Siri, atalhos): a IA lê dia, hora, prioridade e separa os itens.
// Só usa o que a pessoa falou: nunca inventa dia ou hora.
const ehTextoCru = (lista: NovaTarefa[]) => lista.length === 1 && !!(lista[0].titulo || lista[0].title) &&
  !lista[0].data && !lista[0].hora && !lista[0].prioridade && !lista[0].tipo && !lista[0].subtarefas && !lista[0].tags;

async function entenderTexto(texto: string, agenda = ''): Promise<{ itens: NovaTarefa[] | null; erro?: string }> {
  const gkey = process.env.GEMINI_API_KEY || '';
  if (!gkey) return { itens: null, erro: 'sem GEMINI_API_KEY' };
  const agora = new Intl.DateTimeFormat('pt-BR', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date());
  const schema = { type: 'ARRAY', items: { type: 'OBJECT', properties: {
    tipo: { type: 'STRING', enum: ['tarefa', 'compromisso', 'nota'] },
    titulo: { type: 'STRING', description: 'Título curto do assunto (até 8 palavras), começando com verbo se for tarefa.' },
    data: { type: 'STRING', description: 'AAAA-MM-DD ou vazio.' }, hora: { type: 'STRING', description: 'HH:MM 24h ou vazio.' },
    duracao_min: { type: 'INTEGER' }, repetir: { type: 'STRING', enum: ['nao', 'diario', 'dias_uteis', 'semanal'] },
    prioridade: { type: 'STRING', enum: ['essencial', 'importante', 'normal', 'pode_esperar'] },
    subtarefas: { type: 'ARRAY', items: { type: 'STRING' } },
    tags: { type: 'ARRAY', items: { type: 'STRING' } }, notas: { type: 'STRING', description: 'Resumo curto do que a pessoa falou sobre o assunto, ou vazio.' },
  }, required: ['tipo', 'titulo', 'data', 'hora', 'duracao_min', 'repetir', 'prioridade', 'subtarefas', 'tags', 'notas'] } };
  const prompt = `Você organiza as tarefas do Micael no app Dito. Agora é ${agora} (hoje = ${hojeSP()}), fuso de Brasília.
Ele ditou pela Siri (reconhecimento de voz, pode vir sem pontuação e com erros): "${texto.slice(0, 4000)}"
Entenda e transforme em itens do Dito:
1) Descubra o ASSUNTO. Se for um assunto só (mesmo que a fala seja longa), crie UM item: título curto que resume o assunto (não copie a frase inteira), "notas" com um resumo de 1 a 2 frases do que ele falou, e "subtarefas" com os passos/partes que ele citou (até 6, curtas, começando com verbo). Só crie mais de um item se ele falou de assuntos realmente diferentes.
2) data: AAAA-MM-DD se ele falou um dia (hoje, amanhã, depois de amanhã, sexta, dia 20, semana que vem = próxima segunda). Dia da semana = a próxima ocorrência. Se não falou dia mas falou hora, use hoje (ou amanhã se a hora já passou). Se não falou nada, vazio.
3) hora: HH:MM 24h se falou ("3 da tarde" = 15:00, "8 da noite" = 20:00, "meio-dia" = 12:00, "de manhã" = 08:00, "à tarde" = 14:00, "à noite" = 19:00). IMPORTANTE: se ele informou uma DATA (ex.: hoje, amanhã, dia 20) para uma tarefa ou compromisso, mas NÃO falou um horário, analise a grade já ocupada daquele dia abaixo e escolha um horário livre específico (entre 07:00 e 21:30, com folga de 15 a 30 min do que já existe; se for hoje, escolha após o horário atual). Para notas sem data, deixe data e hora vazias.
4) duracao_min: analise o que é a atividade para estimar quantos minutos faz sentido levar (ex.: 15 min para checklist rápido/ligação, 30-45 min para tarefa média, 60-90 min para trabalho focado/reunião). Para nota, use 0.
5) prioridade, analisando o conteúdo: essencial = urgente, prazo hoje/amanhã, dinheiro/saúde/cliente esperando, ou ele disse que é prioridade; importante = conta muito mas tem folga; normal = rotina; pode_esperar = sem pressa, "quando der", ideia.
6) tipo: compromisso = hora marcada com alguém ou num lugar (reunião, consulta); nota = ideia ou informação sem ação; senão tarefa.
7) "todo dia" = diario; "dias úteis" = dias_uteis; "toda semana" = semanal; senão nao. 1 ou 2 tags curtas minúsculas (trabalho, casa, saúde, finanças, estudo, pessoal, nome do cliente/projeto).
8) Corrija palavras mal reconhecidas ("tempos" = Dito). Tire muletas ("tá", "né", "aí").
Agenda já ocupada nos próximos dias:
${agenda || '(nada marcado)'}`;
  const chamar = (extra: Record<string, unknown>) => fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-lite-latest:generateContent', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': gkey },
    body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig: { temperature: 0.2, responseMimeType: 'application/json', responseSchema: schema, ...extra } }),
  });
  try {
    let r = await chamar({ thinkingConfig: { thinkingLevel: 'minimal' } });
    if (r.status === 400) r = await chamar({ thinkingConfig: { thinkingBudget: 0 } });
    if (r.status === 400) r = await chamar({});
    const j = await r.json();
    if (!r.ok) return { itens: null, erro: `gemini ${r.status}: ${j?.error?.message || ''}`.slice(0, 200) };
    const txt = j?.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text || '').join('') || '';
    const itens = JSON.parse(txt) as (NovaTarefa & { repetir?: string; duracao_min?: number })[];
    if (!Array.isArray(itens) || !itens.length) return { itens: null, erro: 'resposta vazia' };
    return { itens: itens.slice(0, 10).map((t) => ({
      titulo: t.titulo, tipo: t.tipo, prioridade: t.prioridade, tags: t.tags, notas: t.notas || undefined,
      subtarefas: Array.isArray(t.subtarefas) && t.subtarefas.length ? t.subtarefas : undefined,
      data: t.data && DATA_RE.test(t.data) ? t.data : undefined,
      hora: t.hora && HORA_RE.test(t.hora) ? t.hora : undefined,
      repetir: t.repetir && t.repetir !== 'nao' ? t.repetir : undefined,
      duracao_min: t.duracao_min || undefined,
    })) };
  } catch (e) { return { itens: null, erro: (e as Error).message.slice(0, 200) }; }
}

function resumo(t: { title: string; due_date: string | null; due_time: string | null }) {
  let quando = '';
  if (t.due_date) {
    const [y, m, d] = t.due_date.split('-').map(Number);
    quando = t.due_date === hojeSP() ? ' hoje' : t.due_date === hojeSP(1) ? ' amanhã' : ` ${new Intl.DateTimeFormat('pt-BR', { weekday: 'long', day: 'numeric', month: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(y, m - 1, d)))}`;
  }
  return `${t.title}${quando}${t.due_time ? ` às ${String(t.due_time).slice(0, 5)}` : ''}`;
}

function normaliza(t: NovaTarefa) {
  const title = String(t.titulo || t.title || '').trim().slice(0, 300);
  if (!title) throw new Error('Falta o título da tarefa.');
  let due_date: string | null = null;
  if (t.data) {
    const d = String(t.data).trim().toLowerCase();
    if (d === 'hoje') due_date = hojeSP();
    else if (d === 'amanhã' || d === 'amanha') due_date = hojeSP(1);
    else if (DATA_RE.test(d)) due_date = d;
    else throw new Error(`Data "${t.data}" inválida. Use AAAA-MM-DD.`);
  }
  let due_time: string | null = null;
  if (t.hora) {
    const h = String(t.hora).trim();
    if (!HORA_RE.test(h)) throw new Error(`Hora "${t.hora}" inválida. Use HH:MM.`);
    due_time = h.padStart(5, '0');
    if (!due_date) due_date = hojeSP();
  }
  const minutes = t.duracao_min ? Math.max(1, Math.min(600, Math.round(Number(t.duracao_min)))) : null;
  return {
    title, due_date, due_time, minutes,
    notes: t.notas ? String(t.notas).slice(0, 2000) : null,
    priority: ['essencial', 'importante', 'normal', 'pode_esperar'].includes(String(t.prioridade)) ? String(t.prioridade) : (t.essencial ? 'essencial' : 'normal'),
    essential: t.prioridade ? t.prioridade === 'essencial' : Boolean(t.essencial),
    kind: ['tarefa', 'nota', 'compromisso'].includes(String(t.tipo)) ? String(t.tipo) : 'tarefa',
    tags: Array.isArray(t.tags) ? t.tags.map((x) => String(x).trim().replace(/^#/, '').toLowerCase().slice(0, 30)).filter(Boolean).slice(0, 5) : [],
    subtasks: Array.isArray(t.subtarefas) ? t.subtarefas.map((x) => String(x).trim().slice(0, 200)).filter(Boolean).slice(0, 15).map((x) => ({ t: x, done: false })) : [],
    list: t.lista ? String(t.lista).slice(0, 40) : 'Geral',
    repeat: ['diario', 'dias_uteis', 'semanal'].includes(String(t.repetir)) ? String(t.repetir) : null,
    source: 'ia',
  };
}

async function criar(db: SupabaseClient, uid: string, itens: NovaTarefa[]) {
  if (!itens.length) throw new Error('Nenhuma tarefa enviada.');
  if (itens.length > 50) throw new Error('Mande no máximo 50 tarefas por vez.');
  const rows = itens.map((t) => ({ ...normaliza(t), user_id: uid }));
  const { data, error } = await db.from('tasks').insert(rows).select('id,title,due_date,due_time');
  if (error) throw new Error(error.message);
  return data || [];
}

async function listar(db: SupabaseClient, uid: string, periodo: string) {
  let q = db.from('tasks').select('id,title,due_date,due_time,minutes,essential,priority,tags,kind,subtasks,list,done_at').eq('user_id', uid).is('done_at', null).is('status', null);
  if (periodo === 'hoje') q = q.eq('due_date', hojeSP());
  else if (periodo === 'atrasadas') q = q.lt('due_date', hojeSP());
  else if (periodo === 'semana') q = q.gte('due_date', hojeSP()).lte('due_date', hojeSP(6));
  else if (periodo === 'sem_data') q = q.is('due_date', null);
  const { data, error } = await q.order('due_date', { ascending: true, nullsFirst: false }).order('due_time', { ascending: true, nullsFirst: false }).limit(100);
  if (error) throw new Error(error.message);
  return data || [];
}

async function concluir(db: SupabaseClient, uid: string, id: string) {
  const { data, error } = await db.from('tasks').update({ done_at: new Date().toISOString() }).eq('user_id', uid).eq('id', id).select('id,title');
  if (error) throw new Error(error.message);
  if (!data?.length) throw new Error('Tarefa não encontrada.');
  await db.from('xp_events').insert({ user_id: uid, points: 10, reason: 'Tarefa feita (pela IA)' });
  return data[0];
}

// ---------- MCP ----------
const TAREFA_SCHEMA = {
  type: 'object',
  properties: {
    titulo: { type: 'string', description: 'O que fazer, curto e claro. Ex.: "Ligar para o banco".' },
    data: { type: 'string', description: 'Dia no formato AAAA-MM-DD (ou "hoje"/"amanhã"). Deixe vazio se não houver dia.' },
    hora: { type: 'string', description: 'Horário HH:MM (24h), se houver.' },
    duracao_min: { type: 'number', description: 'Quanto tempo deve levar, em minutos (opcional).' },
    notas: { type: 'string', description: 'Detalhes extras (opcional).' },
    essencial: { type: 'boolean', description: 'true se for muito importante para o dia.' },
    lista: { type: 'string', description: 'Lista/projeto (opcional). Ex.: "Trabalho", "Casa".' },
    repetir: { type: 'string', enum: ['diario', 'dias_uteis', 'semanal'], description: 'Se a tarefa se repete (opcional).' },
    tipo: { type: 'string', enum: ['tarefa', 'compromisso', 'nota'], description: 'tarefa (algo a fazer), compromisso (dia e hora marcados, ex.: reunião, consulta) ou nota (ideia/informação sem ação). Padrão: tarefa.' },
    prioridade: { type: 'string', enum: ['essencial', 'importante', 'normal', 'pode_esperar'], description: 'Prioridade. Use essencial para urgente ou com prazo curto.' },
    tags: { type: 'array', items: { type: 'string' }, description: '1 a 3 tags curtas em minúsculas (ex.: trabalho, saúde, carisma).' },
    subtarefas: { type: 'array', items: { type: 'string' }, description: 'Passos pequenos quando a tarefa tem etapas (opcional).' },
  },
  required: ['titulo'],
};

function tools() {
  const quando = `Hoje é ${diaSemanaSP()} (${hojeSP()}), fuso de Brasília.`;
  return [
    { name: 'criar_tarefas', description: `Cria uma ou mais tarefas no Dito, o app de tarefas do Micael. Elas aparecem na hora no site, no Mac e no iPhone, e as que têm horário vão para o Google Agenda. ${quando} Converta datas relativas ("sexta", "dia 20") para AAAA-MM-DD. Quando a pessoa passar várias coisas, separe cada uma em uma tarefa e, se ela pedir para organizar, use listar_tarefas antes para ver a agenda e distribua com folgas (ela tem TDAH: dias leves, coisas difíceis de manhã).`, inputSchema: { type: 'object', properties: { tarefas: { type: 'array', items: TAREFA_SCHEMA, description: 'Lista de tarefas a criar.' } }, required: ['tarefas'] } },
    { name: 'listar_tarefas', description: `Lista as tarefas abertas do Dito. ${quando}`, inputSchema: { type: 'object', properties: { periodo: { type: 'string', enum: ['hoje', 'semana', 'atrasadas', 'sem_data', 'todas'], description: 'Quais tarefas mostrar.' } } } },
    { name: 'concluir_tarefa', description: 'Marca uma tarefa como feita (use o id de listar_tarefas).', inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] } },
  ];
}

const fmt = (t: { title: string; due_date: string | null; due_time: string | null; id?: string }) =>
  `• ${t.title}${t.due_date ? ` — ${t.due_date}` : ''}${t.due_time ? ` ${String(t.due_time).slice(0, 5)}` : ''}${t.id ? ` (id ${t.id})` : ''}`;

async function mcp(db: SupabaseClient, uid: string, msg: { jsonrpc: string; id?: string | number; method: string; params?: Record<string, unknown> }) {
  const ok = (result: unknown) => ({ jsonrpc: '2.0', id: msg.id, result });
  const texto = (s: string, isError = false) => ok({ content: [{ type: 'text', text: s }], isError });
  switch (msg.method) {
    case 'initialize':
      return ok({
        protocolVersion: (msg.params?.protocolVersion as string) || '2025-06-18',
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'dito', title: 'Dito', version: '1.0.0' },
        instructions: 'Use criar_tarefas sempre que a pessoa pedir para anotar, lembrar, agendar ou organizar tarefas. Responda em português.',
      });
    case 'ping':
      return ok({});
    case 'tools/list':
      return ok({ tools: tools() });
    case 'tools/call': {
      const name = msg.params?.name as string;
      const args = (msg.params?.arguments || {}) as Record<string, unknown>;
      try {
        if (name === 'criar_tarefas') {
          const lista = Array.isArray(args.tarefas) ? (args.tarefas as NovaTarefa[]) : [args as NovaTarefa];
          const feitas = await criar(db, uid, lista);
          return texto(`Criei ${feitas.length} tarefa(s) no Dito:\n${feitas.map(fmt).join('\n')}`);
        }
        if (name === 'listar_tarefas') {
          const l = await listar(db, uid, String(args.periodo || 'hoje'));
          return texto(l.length ? l.map(fmt).join('\n') : 'Nenhuma tarefa aberta nesse período.');
        }
        if (name === 'concluir_tarefa') {
          const t = await concluir(db, uid, String(args.id || ''));
          return texto(`Feito: ${t.title} (+10 XP)`);
        }
        return texto(`Ferramenta desconhecida: ${name}`, true);
      } catch (e) {
        return texto((e as Error).message, true);
      }
    }
    default:
      if (msg.id === undefined) return null; // notificações
      return { jsonrpc: '2.0', id: msg.id, error: { code: -32601, message: `Método não suportado: ${msg.method}` } };
  }
}

function header(req: Req, k: string) { const v = req.headers[k]; return Array.isArray(v) ? v[0] : v; }

export default async function handler(req: Req, res: Res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'authorization, content-type, mcp-session-id, mcp-protocol-version');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  if (req.method === 'OPTIONS') return res.status(204).end();

  const url = new URL(req.url || '/', 'https://x');
  const modo = url.searchParams.get('modo') || 'mcp';
  const key = url.searchParams.get('k') || (header(req, 'authorization') || '').replace(/^Bearer\s+/i, '').trim();

  const sbUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '';
  const sbKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  if (!sbUrl || !sbKey) return res.status(500).json({ erro: 'Servidor sem configuração.' });
  if (!key || key.length < 20) return res.status(401).json({ erro: 'Falta a chave do Dito (veja Ajustes › Conectar IAs).' });
  const db = createClient(sbUrl, sbKey, { auth: { persistSession: false } });
  const { data: row } = await db.from('ai_keys').select('user_id').eq('key', key).maybeSingle();
  if (!row) return res.status(401).json({ erro: 'Chave inválida. Gere uma nova em Ajustes › Conectar IAs.' });
  const uid = row.user_id as string;

  const body = typeof req.body === 'string' ? JSON.parse(req.body || 'null') : req.body;

  if (modo === 'mcp') {
    if (req.method === 'GET') return res.status(405).json({ erro: 'Use POST.' });
    if (req.method === 'DELETE') return res.status(200).end();
    if (Array.isArray(body)) {
      const out = (await Promise.all(body.map((m) => mcp(db, uid, m)))).filter(Boolean);
      return out.length ? res.status(200).json(out) : res.status(202).end();
    }
    const out = await mcp(db, uid, body);
    return out ? res.status(200).json(out) : res.status(202).end();
  }

  // API simples (ChatGPT Ações)
  try {
    if (req.method === 'GET') {
      const l = await listar(db, uid, url.searchParams.get('periodo') || 'hoje');
      return res.status(200).json({ hoje: hojeSP(), tarefas: l });
    }
    if (req.method === 'POST') {
      let lista: NovaTarefa[] = Array.isArray(body?.tarefas) ? body.tarefas : [body || {}];
      let ia: string | undefined;
      if (ehTextoCru(lista)) {
        const sem = await listar(db, uid, 'semana').catch(() => []);
        const ag = sem.map((t: { due_date: string | null; due_time: string | null; minutes?: number | null; title: string }) => `${t.due_date || ''} ${t.due_time ? String(t.due_time).slice(0, 5) : 'sem hora'}${t.minutes ? ` (${t.minutes}min)` : ''} - ${t.title}`).join('\n');
        const r = await entenderTexto(String(lista[0].titulo || lista[0].title), ag);
        if (r.itens) { lista = r.itens; ia = 'ok'; } else ia = r.erro;
      }
      const feitas = await criar(db, uid, lista);
      return res.status(200).json({ criadas: feitas.length, tarefas: feitas, ia, mensagem: `Anotado no Dito: ${feitas.map(resumo).join('; ')}` });
    }
    return res.status(405).json({ erro: 'Use GET ou POST.' });
  } catch (e) {
    return res.status(400).json({ erro: (e as Error).message });
  }
}
