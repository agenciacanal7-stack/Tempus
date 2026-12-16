// Ditado inteligente: recebe áudio, texto ou arquivo (foto/PDF), transcreve com fidelidade
// em português do Brasil e separa tarefas, compromissos, anotações e aniversários com datas e horários exatos.
import { createClient } from '@supabase/supabase-js';
import { verificarUsoIA } from './_controle.js';
import {
  calendarioReferencia,
  chamarGeminiComRodizio,
  dataNoFuso,
  dataParaHoraSemDia,
  normalizarData,
  normalizarHora,
  REGRAS_DATAS_HORAS_PTBR,
  resolverFuso,
} from './_datas.js';

export const config = { maxDuration: 120 };

type Req = { method?: string; headers: Record<string, string | string[] | undefined>; body?: unknown };
type Res = { status: (n: number) => { json: (b: unknown) => void } };

const SCHEMA_TRANSCRICAO = {
  type: 'OBJECT',
  properties: {
    transcricao: { type: 'STRING', description: 'Transcrição fiel do que a pessoa falou em português do Brasil, com pontuação correta. Vazio se o áudio estiver mudo ou inaudível.' },
  },
  required: ['transcricao'],
};

const SCHEMA = {
  type: 'OBJECT',
  properties: {
    transcricao: { type: 'STRING', description: 'O que a pessoa realmente falou, em português correto, com pontuação e uma linha (\\n) para cada assunto. Vazio se não houver fala audível.' },
    tarefas: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          tipo: { type: 'STRING', enum: ['tarefa', 'compromisso', 'nota', 'aniversario'], description: 'aniversario = aniversário de alguém (titulo = só o nome da pessoa, data = próxima data do aniversário); tarefa = algo a fazer; compromisso = tem dia e hora marcados com alguém ou num lugar (reunião, consulta, aula); nota = ideia, lembrete solto ou informação sem ação.' },
          titulo: { type: 'STRING', description: 'Curto e claro (até ~8 palavras, sem ponto final). Tarefa começa com verbo. Ex.: "Finalizar o app Dito".' },
          data: { type: 'STRING', description: 'AAAA-MM-DD exato ou vazio.' },
          hora: { type: 'STRING', description: 'HH:MM (24h, com zero à esquerda) ou vazio.' },
          duracao_min: { type: 'INTEGER', description: 'Duração estimada em minutos. 0 para notas/aniversários.' },
          repetir: { type: 'STRING', enum: ['nao', 'diario', 'dias_uteis', 'semanal'] },
          prioridade: { type: 'STRING', enum: ['essencial', 'importante', 'normal', 'pode_esperar'], description: 'essencial = urgente, prazo imediato ou a pessoa disse que é prioridade; importante = relevante mas tem folga; pode_esperar = sem pressa.' },
          tags: { type: 'ARRAY', items: { type: 'STRING' }, description: '1 a 3 tags curtas, minúsculas, sem #: área (trabalho, casa, saúde, finanças, estudo, pessoal) e cliente/projeto se houver.' },
          subtarefas: { type: 'ARRAY', items: { type: 'STRING' }, description: 'Passos pequenos e concretos quando a tarefa tem várias etapas citadas pela pessoa. Vazio se for simples.' },
          notas: { type: 'STRING', description: 'Detalhe útil que a pessoa mencionou e não cabe no título, ou vazio.' },
          sugerido: { type: 'BOOLEAN', description: 'true SOMENTE se a IA escolheu a data ou a hora; false se a pessoa informou.' },
        },
        required: ['tipo', 'titulo', 'data', 'hora', 'duracao_min', 'repetir', 'prioridade', 'tags', 'subtarefas', 'notas', 'sugerido'],
      },
    },
    plano: { type: 'STRING', description: 'Explicação curta (1 a 2 frases, tom calmo) de como você organizou.' },
  },
  required: ['transcricao', 'tarefas', 'plano'],
};

function promptOrganizar(textoExtra: string, agenda: string, limite: number, tz: string, base: Date) {
  return `Você organiza a vida da pessoa no app Dito.
${calendarioReferencia(tz, base)}

${textoExtra}

INSTRUÇÕES OBRIGATÓRIAS:
1) TRANSCRIÇÃO FIEL:
   - Se houver áudio, ouça com atenção máxima e transcreva EXATAMENTE o que a pessoa falou em português do Brasil, com pontuação correta e uma linha por assunto.
   - NUNCA invente palavras, tarefas ou compromissos que não estão no áudio/texto. Se o áudio estiver mudo, só ruído ou inaudível, devolva transcricao="" e tarefas=[] e explique com calma em "plano".
   - Corrija apenas erros claros de pronúncia/reconhecimento conhecidos ("tempos"/"tempus" → "Dito", o app; "carisma" → "Carisma", cliente) e limpe muletas ("tá", "né", "aí", "tipo assim").

2) SEPARAÇÃO DE ITENS (SEM FRAGMENTAR NEM MISTURAR):
   - Se a pessoa falou de assuntos/ações diferentes (ex.: "pagar a luz amanhã e também ligar pro dentista sexta"), crie UM item para cada assunto.
   - Se a pessoa falou de UM assunto com vários detalhes ou etapas (ex.: "fazer compras no mercado: arroz, feijão e leite"), crie UM item só com os detalhes em "subtarefas" ou "notas".
   - Classifique cada item em: tarefa (algo a fazer), compromisso (hora marcada com alguém ou num lugar: reunião, consulta, aula, almoço marcado), nota (ideia/informação sem ação) ou aniversario.

3) ${REGRAS_DATAS_HORAS_PTBR}
   - "todo dia" → repetir="diario" e data = ${dataNoFuso(tz, 0, base)} (se não disse outra data de início).
   - "dias úteis" / "de segunda a sexta" → repetir="dias_uteis".
   - "toda semana" / "toda <dia da semana>" → repetir="semanal" e data = próxima ocorrência desse dia na tabela.
   - Aniversário ("aniversário de Fulano dia 12 de março"): tipo="aniversario", titulo="Fulano", data = próxima ocorrência futura dessa data, hora="", repetir="nao", duracao_min=0, sugerido=false. Se também pedir para comprar presente ou dar parabéns, crie uma tarefa separada.

4) HORÁRIOS FALTANTES E AGENDA:
   - Se a pessoa INFORMOU data e hora explícitas: preserve EXATAMENTE a data e a hora dela, e marque sugerido=false.
   - Se a pessoa informou só a data (sem hora) para tarefa ou compromisso: escolha um horário livre na grade daquele dia abaixo (entre 07:00 e 21:30, com folga de 15 a 30 min do que já existe; se for hoje, depois da hora atual) e marque sugerido=true.
   - Se não informou data nem hora para uma tarefa: encaixe na agenda nos próximos dias (essenciais hoje ou amanhã, demais na semana, respeitando o limite de ${limite} por dia, tarefas difíceis de manhã) e marque sugerido=true.
   - Notas ficam com data="", hora="", duracao_min=0, sugerido=false (a menos que a pessoa explicitamente pediu para lembrar num dia).

5) DURAÇÃO, PRIORIDADE E TÍTULO:
   - Se a pessoa falou a duração (ex.: "30 min", "1 hora", "2h"), use exatamente esse valor em duracao_min. Senão, estime de forma realista (15 min ligação/rápida, 30–45 min tarefa média, 60–90 min foco/reunião; 0 para notas/aniversários).
   - Prioridade: essencial (urgente, prazo hoje/amanhã, ou disse que é prioridade), importante, normal ou pode_esperar.
   - Títulos: até ~8 palavras, primeira letra maiúscula, sem ponto final, sem repetir data/hora no título.
   - Dê 1 a 3 tags curtas em minúsculas sem #.

Agenda já ocupada:
${agenda || '(nada marcado)'}`;
}

function sanitizarItem(
  t: Record<string, unknown>,
  tz: string,
  base: Date
): Record<string, unknown> | null {
  const titulo = String(t.titulo || '').trim().replace(/\.+$/, '');
  if (!titulo) return null;

  const tipoVal = String(t.tipo || 'tarefa');
  const tipo = ['tarefa', 'compromisso', 'nota', 'aniversario'].includes(tipoVal) ? tipoVal : 'tarefa';

  let data = normalizarData(t.data, tz, base);
  let hora = normalizarHora(t.hora);

  if (tipo === 'aniversario') {
    hora = '';
  } else if (tipo === 'nota' && !data) {
    hora = '';
  } else if (hora && !data) {
    data = dataParaHoraSemDia(hora, tz, base);
  }

  const prioVal = String(t.prioridade || 'normal');
  const prioridade = ['essencial', 'importante', 'normal', 'pode_esperar'].includes(prioVal) ? prioVal : 'normal';
  const repVal = String(t.repetir || '');
  const repetir = ['diario', 'dias_uteis', 'semanal'].includes(repVal) ? repVal : '';
  const durRaw = Number(t.duracao_min || 0);
  const duracao_min = tipo === 'nota' || tipo === 'aniversario'
    ? 0
    : Number.isFinite(durRaw) && durRaw > 0 ? Math.max(5, Math.min(600, Math.round(durRaw))) : 0;

  const tags = Array.isArray(t.tags)
    ? t.tags.map((x) => String(x || '').trim().replace(/^#/, '').toLowerCase().slice(0, 30)).filter(Boolean).slice(0, 4)
    : [];
  const subtarefas = Array.isArray(t.subtarefas)
    ? t.subtarefas.map((x) => String(x || '').trim().replace(/\.+$/, '').slice(0, 200)).filter(Boolean).slice(0, 8)
    : [];

  return {
    tipo,
    titulo: titulo.slice(0, 160),
    data,
    hora,
    duracao_min,
    repetir,
    prioridade,
    essencial: prioridade === 'essencial',
    tags,
    subtarefas,
    notas: String(t.notas || '').trim().slice(0, 1000),
    sugerido: Boolean(t.sugerido),
  };
}

export default async function handler(req: Req, res: Res) {
  if (req.method !== 'POST') return res.status(405).json({ erro: 'Use POST.' });

  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '';
  const sk = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  const auth = String(req.headers.authorization || '').replace('Bearer ', '');
  const db = createClient(url, sk, { auth: { persistSession: false } });
  const { data: u } = await db.auth.getUser(auth);
  if (!u.user) return res.status(401).json({ erro: 'Entre de novo no Dito.' });

  const perm = await verificarUsoIA(db, u.user, 'ditado');
  if (!perm.permitido) return res.status(429).json({ erro: perm.erro });

  const body = (typeof req.body === 'string' ? JSON.parse(req.body) : req.body) as {
    modo?: string;
    texto?: string;
    audio?: string;
    arquivo?: string;
    mime?: string;
    agenda?: string;
    limite?: number;
    glossario?: string;
    modelo?: string;
    tz?: string;
    agoraIso?: string;
  };

  const tz = resolverFuso(body?.tz);
  // Usa o relógio do servidor por padrão; se o cliente mandou agoraIso coerente (até 12h de diferença), respeita.
  let base = new Date();
  if (body?.agoraIso) {
    const parsed = new Date(body.agoraIso);
    if (!Number.isNaN(parsed.getTime()) && Math.abs(parsed.getTime() - base.getTime()) < 12 * 3_600_000) {
      base = parsed;
    }
  }

  const glos = body?.glossario ? `\nJeito de falar da pessoa (use para reconhecer nomes e expressões dela):\n${String(body.glossario).slice(0, 2000)}\n` : '';
  const t0 = Date.now();

  // Modo rápido: só transcrever áudio com precisão (usado na Conversa por voz do Assistente).
  if (body?.modo === 'transcrever') {
    if (!body?.audio) return res.status(400).json({ erro: 'Sem áudio para transcrever.' });
    const mime = String(body.mime || 'audio/webm').split(';')[0].trim() || 'audio/webm';
    const r = await chamarGeminiComRodizio({
      parts: [
        {
          text: `Transcreva com máxima fidelidade, em português do Brasil, exatamente o que a pessoa falou neste áudio. Corrija pontuação e nomes óbvios ("tempos"/"tempus" = "Dito"). Não invente nada se o áudio estiver mudo ou inaudível.${glos}`,
        },
        { inline_data: { mime_type: mime, data: body.audio } },
      ],
      modelos: ['gemini-2.5-flash', 'gemini-flash-latest', 'gemini-2.5-flash-lite', 'gemini-flash-lite-latest'],
      generationConfig: { temperature: 0.1, responseMimeType: 'application/json', responseSchema: SCHEMA_TRANSCRICAO },
      thinkingConfigs: [{ thinkingConfig: { thinkingBudget: 0 } }, { thinkingConfig: { thinkingLevel: 'minimal' } }, {}],
      timeoutMs: 45_000,
    });
    if (!r.ok) return res.status(r.status === 501 ? 501 : 502).json({ erro: `Não consegui transcrever agora: ${r.erro}` });
    try {
      const out = JSON.parse(r.texto);
      return res.status(200).json({ transcricao: String(out.transcricao || '').trim(), _ms: Date.now() - t0, _modelo: r.modelo });
    } catch {
      return res.status(502).json({ erro: 'Não entendi a transcrição. Tente de novo.' });
    }
  }

  const agenda = String(body?.agenda || '').slice(0, 12000);
  const limite = Math.max(1, Math.min(20, Number(body?.limite) || 5));
  const parts: unknown[] = [];
  let temMidia = false;

  if (body?.arquivo) {
    temMidia = true;
    parts.push({
      text: promptOrganizar(
        `O conteúdo está na imagem ou documento a seguir (foto, print de conversa, PDF). Leia tudo e extraia as tarefas, compromissos, aniversários e notas. Em "transcricao", resuma em poucas linhas o que o arquivo mostra.${body.texto ? ` A pessoa comentou: "${body.texto.slice(0, 1000)}".` : ''}${glos}`,
        agenda, limite, tz, base
      ),
    });
    parts.push({ inline_data: { mime_type: (body.mime || 'image/jpeg').split(';')[0], data: body.arquivo } });
  } else if (body?.audio) {
    temMidia = true;
    const mime = String(body.mime || 'audio/webm').split(';')[0].trim() || 'audio/webm';
    parts.push({
      text: promptOrganizar(
        `A fala da pessoa está no ÁUDIO anexado. Ouça o áudio do início ao fim com atenção para transcrever corretamente palavras, nomes, datas e horários.${glos}`,
        agenda, limite, tz, base
      ),
    });
    parts.push({ inline_data: { mime_type: mime, data: body.audio } });
  } else if (body?.texto) {
    parts.push({
      text: promptOrganizar(
        `Texto ditado ou digitado pela pessoa (pode vir sem pontuação): "${body.texto.slice(0, 8000)}"${glos}`,
        agenda, limite, tz, base
      ),
    });
  } else {
    return res.status(400).json({ erro: 'Nada para organizar.' });
  }

  const permitidos = ['gemini-2.5-flash', 'gemini-flash-latest', 'gemini-2.5-flash-lite', 'gemini-flash-lite-latest'];
  const pedido = String(body?.modelo || '');
  const modelosBase = temMidia
    ? ['gemini-2.5-flash', 'gemini-flash-latest', 'gemini-2.5-flash-lite', 'gemini-flash-lite-latest']
    : [process.env.GEMINI_MODEL || '', 'gemini-2.5-flash', 'gemini-flash-latest', 'gemini-2.5-flash-lite', 'gemini-flash-lite-latest'];
  const modelos = permitidos.includes(pedido) ? [pedido, ...modelosBase] : modelosBase;

  const r = await chamarGeminiComRodizio({
    parts,
    modelos,
    generationConfig: { temperature: 0.15, responseMimeType: 'application/json', responseSchema: SCHEMA },
    thinkingConfigs: [{ thinkingConfig: { thinkingBudget: 512 } }, { thinkingConfig: { thinkingLevel: 'low' } }, {}],
    timeoutMs: 90_000,
  });

  if (!r.ok) return res.status(r.status === 501 ? 501 : 502).json({ erro: `A IA não respondeu: ${r.erro}` });

  try {
    const out = JSON.parse(r.texto) as { transcricao?: string; tarefas?: Record<string, unknown>[]; plano?: string; _ms?: number; _modelo?: string };
    const tarefas = (Array.isArray(out.tarefas) ? out.tarefas : [])
      .map((t) => sanitizarItem(t, tz, base))
      .filter(Boolean);
    return res.status(200).json({
      transcricao: String(out.transcricao || '').trim(),
      tarefas,
      plano: String(out.plano || '').trim(),
      _ms: Date.now() - t0,
      _modelo: r.modelo,
    });
  } catch {
    return res.status(502).json({ erro: 'A IA respondeu num formato estranho. Tente de novo.' });
  }
}
