// Ditado e anotação inteligente: recebe áudio, texto digitado ou arquivo (foto/PDF),
// transcreve com alta fidelidade em português do Brasil e organiza rapidamente tarefas,
// subtarefas, compromissos, anotações e aniversários com datas e horários exatos.
import { createClient } from '@supabase/supabase-js';
import { chavesGemini, verificarUsoIA } from './_controle.js';
import {
  ajustarSugestaoPassada, chamarGeminiComRodizio, contextoTempo, normalizarData, normalizarHora, somarDiasISO,
  type ContextoTempo,
} from './_calendario.js';

export const config = { maxDuration: 120 };

type Req = { method?: string; headers: Record<string, string | string[] | undefined>; body?: unknown };
type Res = { status: (n: number) => { json: (b: unknown) => void } };

const SCHEMA = {
  type: 'OBJECT',
  properties: {
    transcricao: { type: 'STRING', description: 'Transcrição fiel palavra por palavra em português do Brasil, com pontuação correta e uma linha (\\n) por assunto. Vazio se o áudio estiver mudo.' },
    tarefas: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          tipo: { type: 'STRING', enum: ['tarefa', 'compromisso', 'nota', 'aniversario'], description: 'aniversario = aniversário de alguém (titulo = só o nome, data = próxima data AAAA-MM-DD); tarefa = algo a fazer; compromisso = hora marcada com alguém ou num lugar; nota = ideia/informação sem ação.' },
          titulo: { type: 'STRING', description: 'Curto e claro (até ~8 palavras, sem ponto final e sem repetir data/hora). Tarefa começa com verbo.' },
          data: { type: 'STRING', description: 'AAAA-MM-DD (da tabela de referência) ou vazio.' },
          hora: { type: 'STRING', description: 'HH:MM em 24h (ex.: 09:00, 15:30) ou vazio.' },
          duracao_min: { type: 'INTEGER', description: 'Duração estimada em minutos. 0 para notas e aniversários.' },
          repetir: { type: 'STRING', enum: ['nao', 'diario', 'dias_uteis', 'semanal'] },
          prioridade: { type: 'STRING', enum: ['essencial', 'importante', 'normal', 'pode_esperar'] },
          tags: { type: 'ARRAY', items: { type: 'STRING' }, description: '1 a 3 tags curtas minúsculas sem #.' },
          subtarefas: { type: 'ARRAY', items: { type: 'STRING' }, description: 'Passos, etapas ou itens concretos quando a tarefa tem partes citadas pela pessoa (até 8). Vazio se for simples.' },
          notas: { type: 'STRING', description: 'Detalhe útil mencionado que não cabe no título, ou vazio.' },
          sugerido: { type: 'BOOLEAN', description: 'true SOMENTE se você escolheu a data ou a hora; false se a pessoa informou.' },
        },
        required: ['tipo', 'titulo', 'data', 'hora', 'duracao_min', 'repetir', 'prioridade', 'tags', 'subtarefas', 'notas', 'sugerido'],
      },
    },
    plano: { type: 'STRING', description: 'Explicação bem curta (1 a 2 frases calmas) de como organizou.' },
  },
  required: ['transcricao', 'tarefas', 'plano'],
};

function systemOrganizar(limite: number, tempo: ContextoTempo) {
  return `Você é especialista em transcrição fiel de português do Brasil e organização de agenda no app Dito. Seja preciso e rápido.

1) TRANSCRIÇÃO E LEITURA FIEL:
- Em áudio, escute do primeiro ao último segundo palavra por palavra, com atenção máxima a números, horários ("seis" vs "sete", "três" vs "treze", "quatro" vs "quatorze"), dias da semana, nomes próprios e detalhes falados no final.
- NUNCA invente palavras ou tarefas inexistentes. Se o áudio estiver mudo ou inaudível, devolva transcricao="", tarefas=[] e explique em "plano".
- Corrija apenas erros óbvios ("tempos"/"tempus" → "Dito", "carisma" → "Carisma") e limpe muletas ("tá", "né", "aí") sem omitir conteúdo, datas ou horas.

2) TAREFAS E SUBTAREFAS:
- Assuntos independentes viram itens separados em "tarefas" (nunca misture data/hora de um item em outro).
- Um mesmo assunto com etapas, checklist, partes ou itens listados (tanto em voz quanto em texto digitado) vira UM item com "subtarefas" curtas e concretas (até 8) e "notas" para contexto extra.
- Classifique em tarefa, compromisso (com hora/local/alguém), nota (sem ação) ou aniversario.

3) DATAS (USE SEMPRE A TABELA DE 14 DIAS ENVIADA):
- "hoje" = ${tempo.hoje}, "amanhã", "depois de amanhã", dias da semana = data EXATA da tabela.
- "dia 20" = dia 20 deste mês se >= ${tempo.hoje}; senão dia 20 do próximo mês. "semana que vem" = próxima segunda da tabela.
- "todo dia" → repetir="diario" e data="${tempo.hoje}". "dias úteis" → "dias_uteis". "toda semana" → "semanal".
- Aniversário: tipo="aniversario", titulo=só o nome, data=próxima ocorrência, hora="", repetir="nao", duracao_min=0, sugerido=false.

4) HORÁRIOS (24h HH:MM):
- Respeite EXATAMENTE o horário falado/escrito (sugerido=false): "3 da tarde"=15:00, "3 e meia"=15:30, "8 da noite"=20:00, "meio-dia"=12:00, "meio-dia e meia"=12:30, "meia-noite"=00:00.
- "às 2"–"às 6" sem "manhã/madrugada" = tarde (14:00–18:00). "daqui a X min/horas" = somar a ${tempo.horaAtual}.
- "de manhã"=08:00; "à tarde"=14:00; "final da tarde"=17:00; "à noite"=19:00.
- Só hora (sem dia): hoje (${tempo.hoje}) se > ${tempo.horaAtual}, senão amanhã (${somarDiasISO(tempo.hoje, 1)}), sugerido=false.
- NUNCA confunda duração ("por 2 horas", "1h30", "30 min") com horário do relógio! Duração vai em duracao_min.

5) AGENDA (quando faltar hora ou data):
- Só data (sem hora) em tarefa/compromisso: mantenha a data exata, escolha horário livre na agenda (07:00–21:30, folga 15–30 min; se hoje, após ${tempo.horaAtual}) e marque sugerido=true.
- Sem data e sem hora em tarefa: encaixe nos próximos dias (essenciais hoje após ${tempo.horaAtual} ou amanhã; demais na semana, até ${limite}/dia, difíceis de manhã), sugerido=true. Notas ficam sem data/hora, duracao_min=0, sugerido=false.

6) TÍTULO, DURAÇÃO E PRIORIDADE:
- Duração falada = exata; senão estime (15 min rápida, 30–45 min média, 60–90 min foco/reunião; 0 para nota/aniversário).
- Prioridade: essencial (urgente/prazo imediato/"é prioridade"), importante, normal ou pode_esperar.
- Títulos até ~8 palavras, primeira letra maiúscula, sem ponto final, sem repetir data/hora. 1 a 3 tags minúsculas.`;
}

type TarefaBruta = {
  tipo?: string;
  titulo?: string;
  data?: string;
  hora?: string;
  duracao_min?: number;
  repetir?: string;
  prioridade?: string;
  tags?: string[];
  subtarefas?: string[];
  notas?: string;
  sugerido?: boolean;
  essencial?: boolean;
};

function limparTarefas(lista: TarefaBruta[], tempo: ContextoTempo) {
  return lista
    .filter((t) => t && String(t.titulo || '').trim())
    .map((t) => {
      const tipo = ['tarefa', 'compromisso', 'nota', 'aniversario'].includes(String(t.tipo)) ? String(t.tipo) : 'tarefa';
      const prioridade = ['essencial', 'importante', 'normal', 'pode_esperar'].includes(String(t.prioridade)) ? String(t.prioridade) : 'normal';
      let data = normalizarData(t.data, tempo.hoje);
      let hora = normalizarHora(t.hora);
      let sugerido = Boolean(t.sugerido);

      if (tipo === 'nota' || tipo === 'aniversario') {
        hora = '';
        sugerido = false;
      } else {
        if (hora && !data) {
          data = hora >= tempo.horaAtual ? tempo.hoje : somarDiasISO(tempo.hoje, 1);
        }
        const ajustado = ajustarSugestaoPassada(data, hora, sugerido, tempo.hoje, tempo.horaAtual);
        data = ajustado.data;
        hora = ajustado.hora;
      }

      const dur = tipo === 'nota' || tipo === 'aniversario'
        ? 0
        : Math.max(0, Math.min(600, Math.round(Number(t.duracao_min) || 0)));
      const repetir = tipo === 'aniversario' || !['diario', 'dias_uteis', 'semanal'].includes(String(t.repetir)) ? '' : String(t.repetir);

      return {
        tipo,
        titulo: String(t.titulo || '').trim().replace(/\.$/, '').slice(0, 200),
        data,
        hora,
        duracao_min: dur,
        repetir,
        prioridade,
        essencial: prioridade === 'essencial',
        tags: Array.isArray(t.tags) ? t.tags.map((x) => String(x).trim().replace(/^#/, '').toLowerCase()).filter(Boolean).slice(0, 5) : [],
        subtarefas: Array.isArray(t.subtarefas) ? t.subtarefas.map((x) => String(x).trim()).filter(Boolean).slice(0, 10) : [],
        notas: String(t.notas || '').trim().slice(0, 1500),
        sugerido,
      };
    });
}

export default async function handler(req: Req, res: Res) {
  if (req.method !== 'POST') return res.status(405).json({ erro: 'Use POST.' });
  const chaves = chavesGemini();
  if (!chaves.length) return res.status(501).json({ erro: 'IA do ditado ainda não configurada (falta GEMINI_API_KEY na Vercel).' });

  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '';
  const sk = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  const auth = String(req.headers.authorization || '').replace('Bearer ', '');
  const db = createClient(url, sk, { auth: { persistSession: false } });
  const { data: u } = await db.auth.getUser(auth);
  if (!u.user) return res.status(401).json({ erro: 'Entre de novo no Dito.' });

  const perm = await verificarUsoIA(db, u.user, 'ditado');
  if (!perm.permitido) return res.status(429).json({ erro: perm.erro });

  const body = (typeof req.body === 'string' ? JSON.parse(req.body) : req.body) as {
    texto?: string; audio?: string; arquivo?: string; mime?: string;
    agenda?: string; limite?: number; glossario?: string; modelo?: string;
    hoje_local?: string; hora_local?: string; fuso?: string;
  };
  const tempo = contextoTempo({ hojeLocal: body?.hoje_local, horaLocal: body?.hora_local, fuso: body?.fuso });
  const glos = body?.glossario ? `\nGlossário pessoal (nomes/termos da pessoa):\n${String(body.glossario).slice(0, 1500)}` : '';
  const agenda = String(body?.agenda || '').slice(0, 4500);
  const limite = Math.max(1, Math.min(20, Number(body?.limite) || 5));
  const contexto = `Agora: ${tempo.agoraTexto} (hoje=${tempo.hoje}, hora=${tempo.horaAtual}, fuso=${tempo.fuso}).\nCalendário dos próximos 14 dias:\n${tempo.tabela14Dias}${glos}\n\nAgenda ocupada (próximos 14 dias):\n${agenda || '(livre)'}`;

  const parts: unknown[] = [];

  if (body?.arquivo) {
    parts.push({ inline_data: { mime_type: (body.mime || 'image/jpeg').split(';')[0], data: body.arquivo } });
    parts.push({
      text: `${contexto}\n\nLeia o arquivo/imagem acima e extraia todas as tarefas, subtarefas, compromissos, aniversários e anotações. Em "transcricao", resuma em poucas linhas o conteúdo.${body.texto ? ` Comentário: "${body.texto.slice(0, 1000)}".` : ''}`,
    });
  } else if (body?.audio) {
    // Áudio limpo vai primeiro e sem prévia ruidosa do navegador para transcrição 100% fiel e mais rápida.
    parts.push({ inline_data: { mime_type: (body.mime || 'audio/webm').split(';')[0], data: body.audio } });
    parts.push({
      text: `${contexto}\n\nEscute o áudio acima do início ao fim, transcreva com fidelidade e organize tarefas, subtarefas, compromissos, aniversários e anotações.`,
    });
  } else if (body?.texto) {
    parts.push({
      text: `${contexto}\n\nTexto escrito pela pessoa (organize tarefas, subtarefas, datas, horários e prioridades):\n"""\n${body.texto.slice(0, 8000)}\n"""`,
    });
  } else {
    return res.status(400).json({ erro: 'Nada para organizar.' });
  }

  const t0 = Date.now();
  const RAPIDOS = ['gemini-2.5-flash', 'gemini-flash-latest', 'gemini-2.5-flash-lite', 'gemini-flash-lite-latest'];
  const pedido = String(body?.modelo || '');
  const baseModelos = ['gemini-2.5-flash', 'gemini-flash-latest', 'gemini-2.5-flash-lite', 'gemini-flash-lite-latest'];
  const modelos = Array.from(new Set(RAPIDOS.includes(pedido) ? [pedido, ...baseModelos] : baseModelos));

  const resIA = await chamarGeminiComRodizio({
    chaves,
    modelos,
    systemInstruction: systemOrganizar(limite, tempo),
    parts,
    generationConfig: { temperature: 0.1, responseMimeType: 'application/json', responseSchema: SCHEMA },
    thinkingPreferido: 'off',
    timeoutMs: 40000,
  });

  if (!resIA.ok) return res.status(resIA.status).json({ erro: resIA.erro });

  try {
    const out = JSON.parse(resIA.texto) as { transcricao?: string; tarefas?: TarefaBruta[]; plano?: string; _ms?: number; _modelo?: string };
    out.tarefas = limparTarefas(out.tarefas || [], tempo);
    out._ms = Date.now() - t0;
    out._modelo = resIA.modelo;
    return res.status(200).json(out);
  } catch {
    return res.status(502).json({ erro: 'A IA respondeu num formato estranho. Tente de novo.' });
  }
}
