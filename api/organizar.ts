// Ditado inteligente: recebe o áudio (ou texto) e devolve a transcrição com pontuação
// e as tarefas separadas, com dia e hora. Usa o Gemini (plano gratuito).
import { createClient } from '@supabase/supabase-js';
import { verificarUsoIA } from './_controle.js';

export const config = { maxDuration: 120 };

type Req = { method?: string; headers: Record<string, string | string[] | undefined>; body?: unknown };
type Res = { status: (n: number) => { json: (b: unknown) => void } };

const TZ = 'America/Sao_Paulo';
const hoje = () => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const agora = () => new Intl.DateTimeFormat('pt-BR', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date());

const SCHEMA = {
  type: 'OBJECT',
  properties: {
    transcricao: { type: 'STRING', description: 'O que a pessoa falou, em português correto, com pontuação e uma linha (\\n) para cada assunto.' },
    tarefas: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          tipo: { type: 'STRING', enum: ['tarefa', 'compromisso', 'nota', 'aniversario'], description: 'aniversario = a pessoa falou do aniversário de alguém (titulo = só o nome da pessoa, data = a próxima data do aniversário); tarefa = algo a fazer; compromisso = tem dia e hora marcados com alguém ou num lugar (reunião, consulta, aula); nota = ideia, lembrete solto ou informação, sem ação.' },
          titulo: { type: 'STRING', description: 'Curto e claro. Tarefa começa com verbo. Ex.: "Finalizar o app Dito".' },
          data: { type: 'STRING', description: 'AAAA-MM-DD ou vazio.' },
          hora: { type: 'STRING', description: 'HH:MM (24h) ou vazio.' },
          duracao_min: { type: 'INTEGER', description: 'Minutos. 0 se não fizer sentido.' },
          repetir: { type: 'STRING', enum: ['nao', 'diario', 'dias_uteis', 'semanal'] },
          prioridade: { type: 'STRING', enum: ['essencial', 'importante', 'normal', 'pode_esperar'], description: 'essencial = urgente ou com prazo curto, ou a pessoa disse prioridade; importante = conta muito mas tem folga; pode_esperar = sem pressa.' },
          tags: { type: 'ARRAY', items: { type: 'STRING' }, description: '1 a 3 tags curtas, minúsculas, sem #: área (trabalho, casa, saúde, finanças, estudo, pessoal) e cliente/projeto se houver (ex.: carisma, dito).' },
          subtarefas: { type: 'ARRAY', items: { type: 'STRING' }, description: 'Passos pequenos e concretos quando a tarefa tem várias partes ou a pessoa listou etapas. Vazio se for simples.' },
          notas: { type: 'STRING', description: 'Detalhe útil que não cabe no título, ou vazio.' },
          sugerido: { type: 'BOOLEAN', description: 'true se o dia/hora foi escolhido por você.' },
        },
        required: ['tipo', 'titulo', 'data', 'hora', 'duracao_min', 'repetir', 'prioridade', 'tags', 'subtarefas', 'notas', 'sugerido'],
      },
    },
    plano: { type: 'STRING', description: 'Explicação curta (2 a 3 frases, tom calmo) de como você organizou.' },
  },
  required: ['transcricao', 'tarefas', 'plano'],
};

function prompt(textoExtra: string, agenda: string, limite: number) {
  return `Você organiza a vida do Micael no app Dito. Agora é ${agora()} (hoje = ${hoje()}), fuso de Brasília. Seja rápido e objetivo.
${textoExtra}
1) Reescreva a fala em português correto, com pontuação e uma linha por assunto. Corrija palavras mal reconhecidas ("tempos" → "Dito", o app; "carisma" → "Carisma", cliente). Tire muletas ("tá", "né", "aí", "vamos testar aqui").
2) Separe CADA item. Classifique em tarefa, compromisso (dia e hora marcados, com alguém ou num lugar) ou nota (ideia/informação sem ação). Nunca junte tudo numa coisa só.
3) Datas relativas viram AAAA-MM-DD. "de manhã" = 08:00; "à tarde" = 14:00; "à noite" = 19:00. "todo dia" → repetir="diario" e data = hoje.
3b) "aniversário de Fulano dia 12 de março" (ou "Fulano faz aniversário...") → tipo="aniversario", titulo="Fulano", data = a PRÓXIMA ocorrência dessa data, hora vazia, repetir="nao". Se pedir para comprar presente ou ligar, crie também uma tarefa separada.
4) Prioridade: essencial (urgente, prazo curto ou "é prioridade"), importante, normal ou pode_esperar. Dê 1 a 3 tags.
5) Se a tarefa tiver partes ou etapas, crie subtarefas curtas (até 6). Tarefa simples fica sem subtarefas.
6) Títulos com até ~8 palavras, primeira letra maiúscula, sem ponto final.
7) Para TODA tarefa ou compromisso sem horário definido (inclusive quando a pessoa informou apenas a data, como "amanhã", "sexta" ou "dia 20"), analise a grade daquele dia na agenda já ocupada, escolha um horário livre específico (HH:MM entre 07:00 e 21:30, com folga de 15 a 30 min do que já existe) e marque sugerido=true. Analise também o que é a atividade para estimar duracao_min realista (ex.: 15 min para checklist/ligação, 30-45 min para tarefa média, 60-90 min para trabalho focado/reunião). Se não houver data nem hora, encaixe na agenda (essenciais hoje/amanhã, o resto na semana, até ${limite} por dia, difíceis de manhã); notas ficam sem data e duracao_min=0.
Agenda já ocupada:
${agenda || '(nada marcado)'}`;
}

export default async function handler(req: Req, res: Res) {
  if (req.method !== 'POST') return res.status(405).json({ erro: 'Use POST.' });
  const gkey = process.env.GEMINI_API_KEY || '';
  if (!gkey) return res.status(501).json({ erro: 'IA do ditado ainda não configurada (falta GEMINI_API_KEY na Vercel).' });

  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '';
  const sk = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  const auth = String(req.headers.authorization || '').replace('Bearer ', '');
  const db = createClient(url, sk, { auth: { persistSession: false } });
  const { data: u } = await db.auth.getUser(auth);
  if (!u.user) return res.status(401).json({ erro: 'Entre de novo no Dito.' });

  const perm = await verificarUsoIA(db, u.user, 'ditado');
  if (!perm.permitido) return res.status(429).json({ erro: perm.erro });

  const body = (typeof req.body === 'string' ? JSON.parse(req.body) : req.body) as { texto?: string; audio?: string; arquivo?: string; mime?: string; agenda?: string; limite?: number; glossario?: string };
  const glos = body?.glossario ? `\nJeito de falar da pessoa (use para entender expressões dela):\n${String(body.glossario).slice(0, 2000)}\n` : '';
  const agenda = String(body?.agenda || '').slice(0, 12000);
  const limite = Math.max(1, Math.min(20, Number(body?.limite) || 5));
  const parts: unknown[] = [];
  if (body?.arquivo) {
    parts.push({ text: prompt(`O conteúdo está na imagem ou documento a seguir (foto, print de conversa, PDF). Leia tudo e extraia as tarefas, compromissos e notas. Em "transcricao", resuma o que o arquivo mostra em poucas linhas.${body.texto ? ` A pessoa comentou: "${body.texto.slice(0, 1000)}".` : ''}${glos}`, agenda, limite) });
    parts.push({ inline_data: { mime_type: (body.mime || 'image/jpeg').split(';')[0], data: body.arquivo } });
  } else if (body?.audio) {
    parts.push({ text: prompt(body.texto ? `Uma prévia automática (pode ter erros) do que foi dito: "${body.texto.slice(0, 4000)}". Use o ÁUDIO como fonte principal.${glos}` : `A fala está no áudio a seguir.${glos}`, agenda, limite) });
    parts.push({ inline_data: { mime_type: (body.mime || 'audio/webm').split(';')[0], data: body.audio } });
  } else if (body?.texto) {
    parts.push({ text: prompt(`Texto ditado (reconhecimento automático, sem pontuação): "${body.texto.slice(0, 8000)}"${glos}`, agenda, limite) });
  } else return res.status(400).json({ erro: 'Nada para organizar.' });

  const t0 = Date.now();
  const RAPIDOS = ['gemini-flash-lite-latest', 'gemini-flash-latest', 'gemini-2.5-flash-lite', 'gemini-2.5-flash'];
  const pedido = String((body as { modelo?: string })?.modelo || '');
  const model = RAPIDOS.includes(pedido) ? pedido : (process.env.GEMINI_MODEL || 'gemini-flash-lite-latest');
  const chamar = (extra: Record<string, unknown>) => fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': gkey },
    body: JSON.stringify({
      contents: [{ role: 'user', parts }],
      generationConfig: { temperature: 0.2, responseMimeType: 'application/json', responseSchema: SCHEMA, ...extra },
    }),
  });
  // Pensar pouco deixa a resposta bem mais rápida; se o modelo não aceitar, tenta sem.
  let r = await chamar({ thinkingConfig: { thinkingLevel: 'minimal' } });
  if (r.status === 400) r = await chamar({ thinkingConfig: { thinkingBudget: 0 } });
  if (r.status === 400) r = await chamar({ thinkingConfig: { thinkingLevel: 'low' } });
  if (r.status === 400) r = await chamar({});
  const j = await r.json().catch(() => ({}));
  if (!r.ok) return res.status(502).json({ erro: `A IA não respondeu: ${j?.error?.message || r.status}` });
  const txt = j?.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text || '').join('') || '';
  try {
    const out = JSON.parse(txt);
    for (const t of out.tarefas || []) { if (t.repetir === 'nao') t.repetir = ''; t.essencial = t.prioridade === 'essencial'; }
    out._ms = Date.now() - t0; out._modelo = model;
    return res.status(200).json(out);
  } catch {
    return res.status(502).json({ erro: 'A IA respondeu num formato estranho. Tente de novo.' });
  }
}
