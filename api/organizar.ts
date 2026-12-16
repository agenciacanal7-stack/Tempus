// Ditado inteligente: recebe o áudio (ou texto/arquivo) e devolve a transcrição fiel com pontuação
// e as tarefas separadas, com datas e horários precisos. Usa o Gemini (plano gratuito, com rodízio de chaves).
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
    transcricao: { type: 'STRING', description: 'Transcrição fiel e completa do que a pessoa falou, em português do Brasil correto, com pontuação e uma linha (\\n) para cada assunto. Não invente nem resuma o que foi dito.' },
    tarefas: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          tipo: { type: 'STRING', enum: ['tarefa', 'compromisso', 'nota', 'aniversario'], description: 'aniversario = aniversário de alguém (titulo = só o nome da pessoa, data = próxima data AAAA-MM-DD); tarefa = algo a fazer; compromisso = tem dia e hora marcados com alguém ou num lugar (reunião, consulta, aula); nota = ideia, lembrete solto ou informação sem ação.' },
          titulo: { type: 'STRING', description: 'Curto e claro (até ~8 palavras). Tarefa começa com verbo. Ex.: "Finalizar o app Dito".' },
          data: { type: 'STRING', description: 'AAAA-MM-DD (usando a tabela de referência) ou vazio.' },
          hora: { type: 'STRING', description: 'HH:MM em 24h (ex.: 09:00, 15:30) ou vazio.' },
          duracao_min: { type: 'INTEGER', description: 'Duração estimada em minutos. 0 para notas e aniversários.' },
          repetir: { type: 'STRING', enum: ['nao', 'diario', 'dias_uteis', 'semanal'] },
          prioridade: { type: 'STRING', enum: ['essencial', 'importante', 'normal', 'pode_esperar'], description: 'essencial = urgente, prazo imediato ou a pessoa disse que é prioridade; importante = relevante mas com folga; pode_esperar = sem pressa.' },
          tags: { type: 'ARRAY', items: { type: 'STRING' }, description: '1 a 3 tags curtas, minúsculas, sem #: área (trabalho, casa, saúde, finanças, estudo, pessoal) e cliente/projeto se houver (ex.: carisma, dito).' },
          subtarefas: { type: 'ARRAY', items: { type: 'STRING' }, description: 'Passos pequenos e concretos quando a tarefa tem várias partes ou a pessoa listou etapas. Vazio se for simples.' },
          notas: { type: 'STRING', description: 'Detalhe útil mencionado pela pessoa que não cabe no título, ou vazio.' },
          sugerido: { type: 'BOOLEAN', description: 'true SOMENTE se você escolheu/sugeriu a data ou a hora; false se a pessoa falou explicitamente.' },
        },
        required: ['tipo', 'titulo', 'data', 'hora', 'duracao_min', 'repetir', 'prioridade', 'tags', 'subtarefas', 'notas', 'sugerido'],
      },
    },
    plano: { type: 'STRING', description: 'Explicação curta (2 a 3 frases, tom calmo) de como você organizou.' },
  },
  required: ['transcricao', 'tarefas', 'plano'],
};

function prompt(textoExtra: string, agenda: string, limite: number, tempo: ContextoTempo) {
  return `Você organiza a vida da pessoa no app Dito.
Agora é ${tempo.agoraTexto} (hoje = ${tempo.hoje}, hora atual = ${tempo.horaAtual}, fuso ${tempo.fuso}).

Calendário de referência (USE ESTA TABELA EXATA para qualquer data relativa — nunca calcule dia da semana de cabeça):
${tempo.tabela14Dias}

${textoExtra}

REGRAS OBRIGATÓRIAS (siga com precisão):
1) TRANSCRIÇÃO: transcreva com fidelidade TUDO o que foi falado, em português do Brasil correto, com pontuação e uma linha por assunto. Corrija nomes próprios mal reconhecidos ("tempos"/"tempus" → "Dito", o app; "carisma" → "Carisma", cliente). Remova apenas vícios de fala vazios ("tá", "né", "aí", "tipo assim") sem omitir nenhum conteúdo, nome, data ou horário.
2) SEPARAÇÃO FIEL: separe CADA tarefa, compromisso, nota ou aniversário citado. Nunca engula um item nem junte dois assuntos diferentes em um só. Nunca misture a data/hora de um item em outro item.
3) DATAS:
   - Converta SEMPRE usando a tabela acima: "hoje" = ${tempo.hoje}, "amanhã", "depois de amanhã", "segunda", "sexta", "sábado", etc.
   - "sexta" / "terça" / "quinta" = a próxima ocorrência na tabela (se hoje já for esse dia da semana, é a da semana seguinte, salvo se disser "hoje").
   - "dia 20" = dia 20 deste mês se ainda não passou; se já passou, dia 20 do próximo mês.
   - "semana que vem" / "próxima semana" = próxima segunda-feira da tabela.
   - "todo dia" → repetir="diario" e data="${tempo.hoje}". "dias úteis" → repetir="dias_uteis". "toda semana" → repetir="semanal".
4) HORÁRIOS (formato 24h HH:MM):
   - Respeite EXATAMENTE o horário que a pessoa falou (e marque sugerido=false):
     • "3 da tarde" = 15:00, "3 e meia da tarde" = 15:30, "8 da noite" = 20:00, "meio-dia" = 12:00, "meio-dia e meia" = 12:30, "meia-noite" = 00:00.
     • "às 2", "às 3", "às 4", "às 5" sem dizer manhã/tarde = tarde (14:00–17:00), nunca madrugada!
     • "às 8" ou "às 9" para jantar/culto/filme (ou se hoje já passou das 09:00) = 20:00 / 21:00; para acordar/café/manhã = 08:00 / 09:00.
     • "daqui a 30 minutos" / "daqui a 2 horas" = some exatamente à hora atual (${tempo.horaAtual}).
     • "de manhã" = 08:00 (ou próximo horário livre da manhã); "à tarde" = 14:00; "final da tarde" = 17:00; "à noite" = 19:00.
   - Se a pessoa falou APENAS a hora (sem falar o dia): se essa hora ainda não passou hoje (depois de ${tempo.horaAtual}), use data="${tempo.hoje}"; se já passou hoje, use amanhã (${somarDiasISO(tempo.hoje, 1)}). Marque sugerido=false.
   - NUNCA confunda duração ("por 2 horas", "1h30", "30 minutos") com horário do relógio! Duração vai em duracao_min.
5) ENCAIXE NA AGENDA (quando faltou hora ou data):
   - Se a pessoa falou a DATA mas NÃO falou o horário (ex.: "amanhã pagar boleto"): mantenha EXATAMENTE a data falada, olhe a agenda daquele dia, escolha um horário livre específico (entre 07:00 e 21:30, com folga de 15 a 30 min; se for hoje ${tempo.hoje}, SEMPRE depois de ${tempo.horaAtual}!) e marque sugerido=true.
   - Se não falou nem data nem hora: para tarefa/compromisso, encaixe num horário livre (essenciais hoje depois de ${tempo.horaAtual} ou amanhã; demais na semana, até ${limite} por dia, coisas difíceis de manhã) e marque sugerido=true. Para nota, deixe data="", hora="", duracao_min=0 e sugerido=false.
6) ANIVERSÁRIOS: "aniversário de Fulano dia 12 de março" → tipo="aniversario", titulo="Fulano", data=próxima ocorrência AAAA-MM-DD, hora="", repetir="nao", duracao_min=0, sugerido=false. Se pedir para comprar presente ou dar parabéns, crie também uma tarefa separada.
7) PRIORIDADE, DURAÇÃO E SUBTAREFAS:
   - Prioridade: essencial (urgente, prazo imediato, ou "é prioridade"), importante, normal ou pode_esperar.
   - duracao_min realista (15 min para ligação/pagamento, 30-45 min para tarefa média, 60-90 min para trabalho focado/reunião; 0 para nota/aniversário).
   - Se a tarefa tiver etapas/partes citadas, crie subtarefas curtas (até 6). Tarefa simples fica com subtarefas=[].
   - Títulos com até ~8 palavras, primeira letra maiúscula, sem ponto final. 1 a 3 tags minúsculas.

Agenda já ocupada:
${agenda || '(nada marcado)'}`;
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

      if (tipo === 'nota') {
        hora = '';
        sugerido = false;
      } else if (tipo === 'aniversario') {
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
  const glos = body?.glossario ? `\nJeito de falar / glossário da pessoa (use para reconhecer nomes e expressões dela):\n${String(body.glossario).slice(0, 2000)}\n` : '';
  const agenda = String(body?.agenda || '').slice(0, 12000);
  const limite = Math.max(1, Math.min(20, Number(body?.limite) || 5));

  const parts: unknown[] = [];
  const temAudioOuArquivo = Boolean(body?.audio || body?.arquivo);

  if (body?.arquivo) {
    parts.push({
      text: prompt(
        `O conteúdo está na imagem ou documento a seguir (foto, print de conversa, PDF). Leia com atenção tudo que aparece e extraia as tarefas, compromissos, datas, horários e notas. Em "transcricao", resuma o que o arquivo mostra em poucas linhas.${body.texto ? ` A pessoa comentou: "${body.texto.slice(0, 1000)}".` : ''}${glos}`,
        agenda, limite, tempo,
      ),
    });
    parts.push({ inline_data: { mime_type: (body.mime || 'image/jpeg').split(';')[0], data: body.arquivo } });
  } else if (body?.audio) {
    const dicaPrev = body.texto
      ? `Há uma prévia automática do navegador (frequentemente com palavras trocadas ou cortes): "${body.texto.slice(0, 3000)}". O ÁUDIO ANEXADO é a fonte soberana — escute o áudio inteiro com atenção e ignore qualquer erro da prévia.`
      : 'Escute o áudio anexado inteiro com atenção e transcreva fielmente em português do Brasil.';
    parts.push({ inline_data: { mime_type: (body.mime || 'audio/webm').split(';')[0], data: body.audio } });
    parts.push({ text: prompt(`${dicaPrev}${glos}`, agenda, limite, tempo) });
  } else if (body?.texto) {
    parts.push({ text: prompt(`Texto ditado/escrito pela pessoa: "${body.texto.slice(0, 8000)}"${glos}`, agenda, limite, tempo) });
  } else {
    return res.status(400).json({ erro: 'Nada para organizar.' });
  }

  const t0 = Date.now();
  // Para áudio/arquivo, usa gemini-flash-latest primeiro (transcrição PT-BR e datas muito mais precisas) com fallback seguro.
  const RAPIDOS = ['gemini-flash-latest', 'gemini-2.5-flash', 'gemini-flash-lite-latest', 'gemini-2.5-flash-lite'];
  const pedido = String(body?.modelo || '');
  const baseModelos = temAudioOuArquivo
    ? ['gemini-flash-latest', 'gemini-2.5-flash', 'gemini-flash-lite-latest']
    : [process.env.GEMINI_MODEL || 'gemini-flash-latest', 'gemini-flash-lite-latest', 'gemini-2.5-flash'];
  const modelos = Array.from(new Set(RAPIDOS.includes(pedido) ? [pedido, ...baseModelos] : baseModelos));

  const resIA = await chamarGeminiComRodizio({
    chaves,
    modelos,
    parts,
    generationConfig: { temperature: 0.15, responseMimeType: 'application/json', responseSchema: SCHEMA },
    thinkingPreferido: 'low',
    timeoutMs: 55000,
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
