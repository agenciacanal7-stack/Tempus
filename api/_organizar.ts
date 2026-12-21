// Ditado e anotação inteligente: recebe áudio, texto digitado ou arquivo (foto/PDF),
// transcreve com alta fidelidade em português do Brasil e organiza rapidamente tarefas,
// subtarefas, compromissos, anotações e aniversários com datas e horários exatos.
import { type SupabaseClient } from '@supabase/supabase-js';
import { chavesGemini, criarClienteServico, verificarAcessoConta, verificarEstadoIAPausada, verificarUsoIA } from './_controle.js';
import { avaliarConformidadePrivacidade, registrarMetricaIA } from './_provedor_ia.js';
import {
  ajustarSugestaoPassada, chamarGeminiComRodizio, contextoTempo, extrairIntervaloDatasPT, normalizarData, normalizarHora, somarDiasISO,
  type ContextoTempo,
} from './_calendario.js';

export const config = { maxDuration: 120 };

type Req = { method?: string; headers: Record<string, string | string[] | undefined>; body?: unknown };
type Res = { setHeader?: (k: string, v: string) => void; status: (n: number) => { json: (b: unknown) => void } };

export type DepsOrganizar = {
  db?: SupabaseClient;
  chaves?: string[];
  chamarGeminiFn?: typeof chamarGeminiComRodizio;
  exigirAssinaturaAtiva?: boolean;
  agora?: Date;
};

const SCHEMA = {
  type: 'OBJECT',
  properties: {
    transcricao: { type: 'STRING', description: 'Transcrição fiel palavra por palavra em português do Brasil, com pontuação correta e uma linha (\\n) por assunto. Vazio se o áudio estiver mudo.' },
    tarefas: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          tipo: { type: 'STRING', enum: ['tarefa', 'compromisso', 'nota', 'aniversario'], description: 'aniversario = aniversário de alguém (titulo = só o nome, data = próxima data AAAA-MM-DD); tarefa = algo a fazer ou prazo; compromisso = evento, reserva/bloqueio de agenda, viagem ou hora marcada; nota = ideia/informação sem ação.' },
          titulo: { type: 'STRING', description: 'Curto e claro (até ~8 palavras, sem ponto final e sem repetir data/hora). Tarefa começa com verbo.' },
          data: { type: 'STRING', description: 'Data inicial AAAA-MM-DD (ex.: 2026-12-19) ou vazio.' },
          data_fim: { type: 'STRING', description: 'Data final inclusiva AAAA-MM-DD para compromissos de vários dias (ex.: 2027-01-03), ou vazio se for dia único.' },
          dia_inteiro: { type: 'BOOLEAN', description: 'true para compromissos de dia inteiro, bloqueios/reservas de agenda sem horário específico ou períodos de vários dias o dia inteiro.' },
          hora: { type: 'STRING', description: 'HH:MM em 24h (ex.: 09:00, 15:30) ou vazio se dia_inteiro=true.' },
          duracao_min: { type: 'INTEGER', description: 'Duração estimada em minutos. 0 para notas, aniversários e dia_inteiro=true.' },
          repetir: { type: 'STRING', enum: ['nao', 'diario', 'dias_uteis', 'semanal'] },
          prioridade: { type: 'STRING', enum: ['essencial', 'importante', 'normal', 'pode_esperar'] },
          tags: { type: 'ARRAY', items: { type: 'STRING' }, description: '1 a 3 tags curtas minúsculas sem #.' },
          subtarefas: { type: 'ARRAY', items: { type: 'STRING' }, description: 'Passos, etapas ou itens concretos quando a tarefa tem partes citadas pela pessoa (até 8). Vazio se for simples.' },
          notas: { type: 'STRING', description: 'Detalhe útil mencionado que não cabe no título, ou vazio.' },
          sugerido: { type: 'BOOLEAN', description: 'true SOMENTE se você escolheu a data ou a hora; false se a pessoa informou.' },
          precisa_confirmacao: { type: 'BOOLEAN', description: 'true SOMENTE se houver ambiguidade real nas datas, duração ou interpretação do pedido.' },
          motivo_confirmacao: { type: 'STRING', description: 'Explicação breve da ambiguidade quando precisa_confirmacao=true; senão vazio.' },
        },
        required: ['tipo', 'titulo', 'data', 'data_fim', 'dia_inteiro', 'hora', 'duracao_min', 'repetir', 'prioridade', 'tags', 'subtarefas', 'notas', 'sugerido', 'precisa_confirmacao', 'motivo_confirmacao'],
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

3) DATAS, INTERVALOS DE VÁRIOS DIAS E DIA INTEIRO:
- "hoje" = ${tempo.hoje}, "amanhã" = ${somarDiasISO(tempo.hoje, 1)}, "depois de amanhã" = ${somarDiasISO(tempo.hoje, 2)}, dias da semana = data EXATA da tabela.
- "dia 20" = dia 20 deste mês se >= ${tempo.hoje}; senão dia 20 do próximo mês. "semana que vem" = próxima segunda da tabela.
- INTERVALOS CONTÍNUOS (ex.: "de amanhã até 3 de janeiro, o dia inteiro", "bloquear agenda de 19/12 a 03/01", "viagem de sexta a domingo"): crie UM ÚNICO item com tipo="compromisso", data=início (AAAA-MM-DD), data_fim=fim INCLUSIVO (AAAA-MM-DD, respeitando virada de mês e ano: se data_fim cair antes de data, avance o mês/ano corretamente!), dia_inteiro=true (se dia inteiro/bloqueio/sem hora), hora="", duracao_min=0, repetir="nao", sugerido=false. NUNCA crie 16 cópias separadas para um período contínuo!
- DIFERENCIE:
  • Compromisso contínuo de vários dias → data + data_fim, repetir="nao", tipo="compromisso".
  • Recorrência ("todo dia", "dias úteis", "toda semana") → repetir="diario"|"dias_uteis"|"semanal", data_fim="".
  • Prazo de tarefa ("entregar relatório até sexta", "pagar conta até dia 10") → tipo="tarefa", data=data do prazo, data_fim="", dia_inteiro=false.
- AMBIGUIDADE: se a frase tiver datas ambíguas (ex.: "do dia 5 até o dia 3" sem mês claro, ou "semana que vem toda" sem confirmar se inclui fim de semana), preencha sua melhor interpretação mas marque precisa_confirmacao=true e explique em motivo_confirmacao.
- Aniversário: tipo="aniversario", titulo=só o nome, data=próxima ocorrência, data_fim="", dia_inteiro=true, hora="", repetir="nao", duracao_min=0, sugerido=false.

4) HORÁRIOS (24h HH:MM):
- Se dia_inteiro=true, deixe hora="" e duracao_min=0.
- Respeite EXATAMENTE o horário falado/escrito (sugerido=false): "3 da tarde"=15:00, "3 e meia"=15:30, "8 da noite"=20:00, "meio-dia"=12:00, "meio-dia e meia"=12:30, "meia-noite"=00:00.
- "às 2"–"às 6" sem "manhã/madrugada" = tarde (14:00–18:00). "daqui a X min/horas" = somar a ${tempo.horaAtual}.
- "de manhã"=08:00; "à tarde"=14:00; "final da tarde"=17:00; "à noite"=19:00.
- Só hora (sem dia): hoje (${tempo.hoje}) se > ${tempo.horaAtual}, senão amanhã (${somarDiasISO(tempo.hoje, 1)}), sugerido=false.
- NUNCA confunda duração ("por 2 horas", "1h30", "30 min") com horário do relógio! Duração vai em duracao_min.

5) AGENDA (quando faltar hora ou data):
- Se for compromisso de dia inteiro ou bloqueio de período, NÃO invente horário (mantenha dia_inteiro=true, hora="").
- Considere dias com compromissos de dia inteiro/vários dias na agenda como OCUPADOS ao sugerir horários para outras tarefas.
- Só data (sem hora e sem dia_inteiro) em tarefa/compromisso: mantenha a data exata, escolha horário livre na agenda (07:00–21:30, folga 15–30 min; se hoje, após ${tempo.horaAtual}) e marque sugerido=true.
- Sem data e sem hora em tarefa: encaixe nos próximos dias livres (essenciais hoje após ${tempo.horaAtual} ou amanhã; demais na semana, até ${limite}/dia, difíceis de manhã), sugerido=true. Notas ficam sem data/hora, duracao_min=0, sugerido=false.

6) TÍTULO, ORTOGRAFIA, DURAÇÃO E PRIORIDADE:
- Revise rigorosamente ortografia, acentuação, concordância e pontuação em português do Brasil tanto na transcrição quanto nos títulos, subtarefas e notas. Remova vícios de fala ("ãh", "tipo assim", "né") sem alterar o sentido do que foi dito.
- Duração falada = exata; senão estime (15 min rápida, 30–45 min média, 60–90 min foco/reunião; 0 para nota/aniversário).
- Prioridade: essencial (urgente/prazo imediato/"é prioridade"), importante, normal ou pode_esperar.
- Títulos até ~8 palavras, primeira letra maiúscula, sem ponto final, sem repetir data/hora. 1 a 3 tags minúsculas.

7) ENTREGAS COM PRAZO FINAL ("até X horas") E PROFISSÃO:
- Quando a pessoa disser que precisa ENTREGAR ou FINALIZAR um trabalho/projeto "até HH:MM" (ex.: "entregar vídeo até 14h"), considere a profissão informada no contexto e a complexidade real do trabalho para estimar a duração necessária em duracao_min (ex.: edição de vídeo = 120 a 180 min).
- Calcule automaticamente o HORÁRIO DE INÍCIO subtraindo duracao_min do prazo final (ex.: prazo 14:00 - 3h = hora "11:00" e duracao_min 180, nunca antes de ${tempo.horaAtual} se for hoje) e registre o prazo final nas notas ("Entrega até 14:00").
- Quebre o trabalho em 3 a 6 subtarefas práticas e sequenciais do processo daquela profissão (ex.: separar material, montagem inicial, ajustes finais, revisão e envio) para que nenhuma etapa seja esquecida.`;
}

export type TarefaBruta = {
  tipo?: string;
  titulo?: string;
  data?: string;
  data_fim?: string;
  dia_inteiro?: boolean;
  hora?: string;
  duracao_min?: number;
  repetir?: string;
  prioridade?: string;
  tags?: string[];
  subtarefas?: string[];
  notas?: string;
  sugerido?: boolean;
  essencial?: boolean;
  precisa_confirmacao?: boolean;
  motivo_confirmacao?: string;
};

export function limparTarefas(lista: TarefaBruta[], tempo: ContextoTempo, textoOrigem?: string) {
  const itens = lista.filter((t) => t && String(t.titulo || '').trim());
  const detOrigem = textoOrigem ? extrairIntervaloDatasPT(textoOrigem, tempo.hoje) : null;

  return itens.map((t) => {
    let tipo = ['tarefa', 'compromisso', 'nota', 'aniversario'].includes(String(t.tipo)) ? String(t.tipo) : 'tarefa';
    const prioridade = ['essencial', 'importante', 'normal', 'pode_esperar'].includes(String(t.prioridade)) ? String(t.prioridade) : 'normal';
    let data = normalizarData(t.data, tempo.hoje);
    let dataFim = normalizarData(t.data_fim, data || tempo.hoje);
    let diaInteiro = Boolean(t.dia_inteiro);
    let hora = normalizarHora(t.hora);
    let sugerido = Boolean(t.sugerido);
    let precisaConfirmacao = Boolean(t.precisa_confirmacao);
    let motivoConfirmacao = String(t.motivo_confirmacao || '').trim().slice(0, 240);

    // Guardrail determinístico para item único com intervalo/dia inteiro explícito no texto/transcrição:
    // garante virada de mês/ano correta e impede que um bloqueio contínuo vire tarefa com horário inventado.
    if (itens.length === 1 && detOrigem && !detOrigem.ehRecorrencia && !detOrigem.ehPrazoTarefa) {
      if (detOrigem.dataInicio && detOrigem.dataFim && detOrigem.dataFim >= detOrigem.dataInicio) {
        data = detOrigem.dataInicio;
        dataFim = detOrigem.dataFim;
        tipo = 'compromisso';
        if (detOrigem.diaInteiro) {
          diaInteiro = true;
          hora = '';
        }
        sugerido = false;
      } else if (detOrigem.diaInteiro && detOrigem.dataInicio) {
        data = detOrigem.dataInicio;
        diaInteiro = true;
        hora = '';
        if (tipo === 'tarefa') tipo = 'compromisso';
        sugerido = false;
      }
      if (detOrigem.ambiguo) {
        precisaConfirmacao = true;
        if (!motivoConfirmacao) motivoConfirmacao = detOrigem.motivoAmbiguidade || 'Confirme as datas do período.';
      }
    }

    // Normaliza coerência entre data e data_fim (se data_fim < data, tenta avançar 1 ano se for virada; senão limpa).
    if (data && dataFim) {
      if (dataFim < data) {
        const [y, m, d] = dataFim.split('-').map(Number);
        const proximoAno = `${y + 1}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
        dataFim = proximoAno >= data ? proximoAno : '';
      }
      if (dataFim === data) dataFim = '';
    } else if (!data) {
      dataFim = '';
    }

    if (dataFim && !hora) diaInteiro = true;
    if (diaInteiro) {
      hora = '';
      if (tipo === 'tarefa' && (dataFim || detOrigem?.diaInteiro)) tipo = 'compromisso';
    }

    if (tipo === 'nota' || tipo === 'aniversario') {
      hora = '';
      dataFim = '';
      diaInteiro = tipo === 'aniversario';
      sugerido = false;
    } else {
      if (hora && !data) {
        data = hora >= tempo.horaAtual ? tempo.hoje : somarDiasISO(tempo.hoje, 1);
      }
      if (!diaInteiro && !dataFim) {
        const ajustado = ajustarSugestaoPassada(data, hora, sugerido, tempo.hoje, tempo.horaAtual);
        data = ajustado.data;
        hora = ajustado.hora;
      }
    }

    const dur = tipo === 'nota' || tipo === 'aniversario' || diaInteiro
      ? 0
      : Math.max(0, Math.min(600, Math.round(Number(t.duracao_min) || 0)));
    // Período contínuo de vários dias não deve ser confundido com recorrência.
    const repetir = tipo === 'aniversario' || Boolean(dataFim) || !['diario', 'dias_uteis', 'semanal'].includes(String(t.repetir))
      ? ''
      : String(t.repetir);

    return {
      tipo,
      titulo: String(t.titulo || '').trim().replace(/\.$/, '').slice(0, 200),
      data,
      data_fim: dataFim,
      dia_inteiro: diaInteiro,
      hora,
      duracao_min: dur,
      repetir,
      prioridade,
      essencial: prioridade === 'essencial',
      tags: Array.isArray(t.tags) ? t.tags.map((x) => String(x).trim().replace(/^#/, '').toLowerCase()).filter(Boolean).slice(0, 5) : [],
      subtarefas: Array.isArray(t.subtarefas) ? t.subtarefas.map((x) => String(x).trim()).filter(Boolean).slice(0, 10) : [],
      notas: String(t.notas || '').trim().slice(0, 1500),
      sugerido,
      precisa_confirmacao: precisaConfirmacao,
      motivo_confirmacao: motivoConfirmacao,
    };
  });
}

export async function processarOrganizar(req: Req, res: Res, deps?: DepsOrganizar) {
  res.setHeader?.('Cache-Control', 'no-store');
  res.setHeader?.('Pragma', 'no-cache');
  res.setHeader?.('X-Content-Type-Options', 'nosniff');

  if (req.method !== 'POST') return res.status(405).json({ erro: 'Use POST.' });

  const db = deps?.db ?? criarClienteServico();
  if (!db) {
    return res.status(503).json({ erro: 'Serviço indisponível no momento. Acesso bloqueado por segurança.' });
  }

  // Autorização centralizada no servidor ANTES de ler conteúdo/anexos/áudio, contar cota ou acionar provedor.
  const acesso = await verificarAcessoConta(db, req.headers.authorization, {
    recurso: 'ditado',
    agoraMs: deps?.agora?.getTime(),
    exigirAssinaturaAtiva: deps?.exigirAssinaturaAtiva,
  });
  if (!acesso.ok) {
    return res.status(acesso.httpStatus).json({ erro: acesso.erro });
  }

  let body: {
    texto?: string; audio?: string; arquivo?: string; mime?: string;
    agenda?: string; limite?: number; glossario?: string; modelo?: string;
    hoje_local?: string; hora_local?: string; fuso?: string; profissao?: string;
  };
  try {
    body = (typeof req.body === 'string' ? JSON.parse(req.body) : req.body) as typeof body;
  } catch {
    return res.status(400).json({ erro: 'Corpo da requisição inválido.' });
  }

  if (!body?.arquivo && !body?.audio && !body?.texto) {
    return res.status(400).json({ erro: 'Nada para organizar.' });
  }

  // Bloqueios globais de pausa e conformidade de privacidade antes de verificar chave ou consumir cota.
  const estadoPausaInicial = await verificarEstadoIAPausada(db);
  if (estadoPausaInicial.pausada) {
    registrarMetricaIA({ modalidade: 'audio', bloqueioPausa: true });
    return res.status(503).json({ erro: estadoPausaInicial.erro });
  }
  const confPriv = avaliarConformidadePrivacidade();
  if (!confPriv.autorizado) {
    registrarMetricaIA({ modalidade: 'audio', bloqueioPrivacidade: true });
    return res.status(403).json({ erro: confPriv.motivo });
  }

  const chaves = deps?.chaves ?? chavesGemini();
  if (!chaves.length) return res.status(501).json({ erro: 'IA do ditado ainda não configurada.' });

  const requestIdRaw = Array.isArray(req.headers['x-request-id']) ? req.headers['x-request-id'][0] : req.headers['x-request-id'];
  const plataformaRaw = Array.isArray(req.headers['x-dito-plataforma']) ? req.headers['x-dito-plataforma'][0] : req.headers['x-dito-plataforma'];

  const perm = await verificarUsoIA(db, acesso.user, 'ditado', {
    contemDadosPessoais: true,
    requestId: requestIdRaw ? String(requestIdRaw).slice(0, 120) : null,
    plataforma: plataformaRaw ? String(plataformaRaw).slice(0, 40) : null,
    agora: deps?.agora,
    exigirAssinaturaAtiva: deps?.exigirAssinaturaAtiva,
  });
  if (!perm.permitido) return res.status(perm.status || 429).json({ erro: perm.erro });
  const tempo = contextoTempo({ hojeLocal: body?.hoje_local, horaLocal: body?.hora_local, fuso: body?.fuso });
  const glos = body?.glossario ? `\nGlossário pessoal (nomes/termos da pessoa):\n${String(body.glossario).slice(0, 1500)}` : '';
  const prof = body?.profissao ? `\nProfissão da pessoa: ${String(body.profissao).trim().slice(0, 100)}` : '';
  const agenda = String(body?.agenda || '').slice(0, 4500);
  const limite = Math.max(1, Math.min(20, Number(body?.limite) || 5));
  const contexto = `Agora: ${tempo.agoraTexto} (hoje=${tempo.hoje}, hora=${tempo.horaAtual}, fuso=${tempo.fuso}).${prof}\nCalendário dos próximos 14 dias:\n${tempo.tabela14Dias}${glos}\n\nAgenda ocupada (próximos 14 dias):\n${agenda || '(livre)'}`;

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
  const RAPIDOS = ['gemini-2.5-flash-lite', 'gemini-flash-lite-latest', 'gemini-2.5-flash', 'gemini-flash-latest'];
  const pedido = String(body?.modelo || '');
  const baseModelos = ['gemini-2.5-flash-lite', 'gemini-flash-lite-latest', 'gemini-2.5-flash', 'gemini-flash-latest'];
  const modelos = Array.from(new Set(RAPIDOS.includes(pedido) ? [pedido, ...baseModelos] : baseModelos));

  const chamarGemini = deps?.chamarGeminiFn ?? chamarGeminiComRodizio;

  const resIA = await chamarGemini({
    chaves,
    modelos,
    systemInstruction: systemOrganizar(limite, tempo),
    parts,
    generationConfig: { temperature: 0.1, responseMimeType: 'application/json', responseSchema: SCHEMA },
    thinkingPreferido: 'off',
    timeoutMs: 25000,
    checarPausa: async () => (await verificarEstadoIAPausada(db)).pausada,
  });

  if (!resIA.ok) return res.status(resIA.status).json({ erro: resIA.erro });

  try {
    const out = JSON.parse(resIA.texto) as { transcricao?: string; tarefas?: TarefaBruta[]; plano?: string; _ms?: number; _modelo?: string };
    const origemTexto = String(out.transcricao || body?.texto || '').trim();
    out.tarefas = limparTarefas(out.tarefas || [], tempo, origemTexto);
    out._ms = Date.now() - t0;
    out._modelo = resIA.modelo;
    return res.status(200).json(out);
  } catch {
    return res.status(502).json({ erro: 'A IA respondeu num formato estranho. Tente de novo.' });
  }
}

export default async function handler(req: Req, res: Res) {
  return processarOrganizar(req, res);
}
