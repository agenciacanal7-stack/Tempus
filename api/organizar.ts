// Ditado inteligente: recebe o áudio (ou texto) e devolve a transcrição com pontuação
// e as tarefas separadas, com dia e hora. Usa o Gemini (plano gratuito).
import { createClient } from '@supabase/supabase-js';

export const config = { maxDuration: 120 };

type Req = { method?: string; headers: Record<string, string | string[] | undefined>; body?: unknown };
type Res = { status: (n: number) => { json: (b: unknown) => void } };

const TZ = 'America/Sao_Paulo';
const hoje = () => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const agora = () => new Intl.DateTimeFormat('pt-BR', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date());

const SCHEMA = {
  type: 'OBJECT',
  properties: {
    transcricao: { type: 'STRING', description: 'O que a pessoa falou, em português correto, com pontuação e parágrafos (\\n) separando os assuntos.' },
    tarefas: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          titulo: { type: 'STRING', description: 'Ação curta e clara, começando com verbo. Ex.: "Finalizar o app Tempus".' },
          data: { type: 'STRING', description: 'AAAA-MM-DD ou vazio.' },
          hora: { type: 'STRING', description: 'HH:MM (24h) ou vazio.' },
          duracao_min: { type: 'INTEGER', description: 'Minutos, se a pessoa disse. 0 se não.' },
          repetir: { type: 'STRING', enum: ['nao', 'diario', 'dias_uteis', 'semanal'], description: '"nao" se não repete. Se a pessoa disse que é todo dia, dias úteis ou toda semana.' },
          essencial: { type: 'BOOLEAN', description: 'true se a pessoa disse que é prioridade/importante/urgente.' },
          notas: { type: 'STRING', description: 'Detalhe útil que não cabe no título, ou vazio.' },
          sugerido: { type: 'BOOLEAN', description: 'true se o dia/hora foi escolhido por você (não dito pela pessoa).' },
        },
        required: ['titulo', 'data', 'hora', 'duracao_min', 'repetir', 'essencial', 'notas', 'sugerido'],
      },
    },
    plano: { type: 'STRING', description: 'Explicação curta (2 a 4 frases, tom calmo) de como você encaixou as tarefas na agenda e por quê.' },
  },
  required: ['transcricao', 'tarefas', 'plano'],
};

function prompt(textoExtra: string, agenda: string, limite: number) {
  return `Você organiza as tarefas do Micael no app Tempus. Agora é ${agora()} (hoje = ${hoje()}), fuso de Brasília.
${textoExtra}
1) Transcreva/reescreva a fala em português do Brasil correto, com pontuação e quebras de linha entre assuntos. Corrija palavras mal reconhecidas pelo contexto (ex.: "tempos" → "Tempus", o nome do app; "carisma" pode ser "Carisma", nome de cliente/marca). Tire repetições e muletas ("tá", "né", "aí", "vamos testar aqui").
2) Separe CADA coisa a fazer em uma tarefa própria. Não junte tudo numa só. Ignore frases que não são tarefas.
3) Datas relativas ("hoje", "amanhã", "sexta") viram AAAA-MM-DD. "de manhã" sem hora = 08:00; "à tarde" = 14:00; "à noite" = 19:00. Sem dia dito: deixe data vazia, a não ser que a pessoa diga "hoje".
4) "todo dia", "diária" → repetir="diario" e data = hoje se não houver outra.
5) Títulos curtos (até ~8 palavras), com a primeira letra maiúscula, sem ponto final.
6) ORGANIZE A AGENDA: para tarefas sem dia/hora ditos, escolha você um encaixe que faça sentido (marque sugerido=true). Regras:
   - Respeite o que já está ocupado (lista abaixo) e não marque nada entre 22:00 e 07:00.
   - Prioridades e prazos primeiro. Coisas urgentes ou "hoje" ficam hoje; o resto distribua na semana; coisas grandes ou sem pressa podem ir para as próximas semanas do mês.
   - No máximo ${limite} tarefas por dia (contando as que já existem). A pessoa tem TDAH e ansiedade: dias leves, tarefas difíceis de manhã, deixe folgas de 15 a 30 min entre blocos para imprevistos, e não lote o fim do dia.
   - Estime duracao_min quando fizer sentido (padrão 30).
   - Tarefas rápidas sem hora certa podem ficar só com data (hora vazia).
Agenda já ocupada (próximos 30 dias):
${agenda || '(nada marcado)'}
No campo "plano", explique em poucas frases como organizou.`;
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
  if (!u.user) return res.status(401).json({ erro: 'Entre de novo no Tempus.' });

  const body = (typeof req.body === 'string' ? JSON.parse(req.body) : req.body) as { texto?: string; audio?: string; mime?: string; agenda?: string; limite?: number };
  const agenda = String(body?.agenda || '').slice(0, 12000);
  const limite = Math.max(1, Math.min(20, Number(body?.limite) || 5));
  const parts: unknown[] = [];
  if (body?.audio) {
    parts.push({ text: prompt(body.texto ? `Uma prévia automática (pode ter erros) do que foi dito: "${body.texto.slice(0, 4000)}". Use o ÁUDIO como fonte principal.` : 'A fala está no áudio a seguir.', agenda, limite) });
    parts.push({ inline_data: { mime_type: (body.mime || 'audio/webm').split(';')[0], data: body.audio } });
  } else if (body?.texto) {
    parts.push({ text: prompt(`Texto ditado (reconhecimento automático, sem pontuação): "${body.texto.slice(0, 8000)}"`, agenda, limite) });
  } else return res.status(400).json({ erro: 'Nada para organizar.' });

  const model = process.env.GEMINI_MODEL || 'gemini-flash-latest';
  const chamar = (extra: Record<string, unknown>) => fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': gkey },
    body: JSON.stringify({
      contents: [{ role: 'user', parts }],
      generationConfig: { temperature: 0.2, responseMimeType: 'application/json', responseSchema: SCHEMA, ...extra },
    }),
  });
  // Pensar pouco deixa a resposta bem mais rápida; se o modelo não aceitar, tenta sem.
  let r = await chamar({ thinkingConfig: { thinkingLevel: 'low' } });
  if (r.status === 400) r = await chamar({ thinkingConfig: { thinkingBudget: 512 } });
  if (r.status === 400) r = await chamar({});
  const j = await r.json().catch(() => ({}));
  if (!r.ok) return res.status(502).json({ erro: `A IA não respondeu: ${j?.error?.message || r.status}` });
  const txt = j?.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text || '').join('') || '';
  try {
    const out = JSON.parse(txt);
    for (const t of out.tarefas || []) if (t.repetir === 'nao') t.repetir = '';
    return res.status(200).json(out);
  } catch {
    return res.status(502).json({ erro: 'A IA respondeu num formato estranho. Tente de novo.' });
  }
}
