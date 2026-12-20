// Utilitários de calendário, validação de data/hora e chamada centralizada ao Gemini (chave única, sem rodízio)
// compartilhados pelas rotas de IA (/api/organizar, /api/ia, /api/assistente).
import { registrarMetricaIA, type ModalidadeIA, type PlataformaCliente } from './_provedor_ia.js';

const TZ_PADRAO = 'America/Sao_Paulo';
const DATA_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const HORA_RE = /^(\d{1,2}):(\d{2})(?::\d{2})?$/;

const DIAS_PT = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];
const MESES_PT = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

function fusoSeguro(fuso?: string): string {
  const f = String(fuso || '').trim();
  if (!f || f.length > 60) return TZ_PADRAO;
  try {
    new Intl.DateTimeFormat('en-CA', { timeZone: f }).format(new Date());
    return f;
  } catch {
    return TZ_PADRAO;
  }
}

export function dataRealValida(ano: number, mes: number, dia: number): boolean {
  if (ano < 1900 || ano > 2100 || mes < 1 || mes > 12 || dia < 1 || dia > 31) return false;
  const d = new Date(Date.UTC(ano, mes - 1, dia, 12, 0, 0));
  return d.getUTCFullYear() === ano && d.getUTCMonth() === mes - 1 && d.getUTCDate() === dia;
}

export function somarDiasISO(iso: string, dias: number): string {
  const m = DATA_RE.exec(iso);
  if (!m) return iso;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + dias, 12, 0, 0));
  const y = d.getUTCFullYear();
  const mo = String(d.getUTCMonth() + 1).padStart(2, '0');
  const da = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${mo}-${da}`;
}

export type ContextoTempo = {
  fuso: string;
  hoje: string;       // AAAA-MM-DD
  horaAtual: string;  // HH:MM
  agoraTexto: string; // ex.: "quarta-feira, 16 de dezembro de 2026, às 14:35"
  tabela14Dias: string;
};

// Monta data/hora atual (preferindo o fuso/relógio local do aparelho) e uma tabela exata
// dos próximos 14 dias para a IA nunca errar "sexta", "terça que vem", "amanhã" etc.
export function contextoTempo(opts?: { hojeLocal?: string; horaLocal?: string; fuso?: string }): ContextoTempo {
  const fuso = fusoSeguro(opts?.fuso);
  const agora = new Date();
  let hoje = new Intl.DateTimeFormat('en-CA', { timeZone: fuso, year: 'numeric', month: '2-digit', day: '2-digit' }).format(agora);
  let horaAtual = new Intl.DateTimeFormat('pt-BR', { timeZone: fuso, hour: '2-digit', minute: '2-digit', hour12: false }).format(agora);

  if (opts?.hojeLocal && DATA_RE.test(opts.hojeLocal)) {
    const [, y, mo, d] = DATA_RE.exec(opts.hojeLocal)!;
    if (dataRealValida(Number(y), Number(mo), Number(d))) hoje = opts.hojeLocal;
  }
  if (opts?.horaLocal && /^\d{2}:\d{2}$/.test(opts.horaLocal)) {
    const [hh, mm] = opts.horaLocal.split(':').map(Number);
    if (hh >= 0 && hh <= 23 && mm >= 0 && mm <= 59) horaAtual = opts.horaLocal;
  }
  if (horaAtual.startsWith('24:')) horaAtual = `00:${horaAtual.slice(3)}`;

  const [, y0, mo0, d0] = DATA_RE.exec(hoje)!;
  const dt0 = new Date(Date.UTC(Number(y0), Number(mo0) - 1, Number(d0), 12, 0, 0));
  const agoraTexto = `${DIAS_PT[dt0.getUTCDay()]}, ${Number(d0)} de ${MESES_PT[Number(mo0) - 1]} de ${y0}, às ${horaAtual}`;

  const linhas: string[] = [];
  for (let i = 0; i < 14; i++) {
    const iso = somarDiasISO(hoje, i);
    const [, y, mo, da] = DATA_RE.exec(iso)!;
    const dt = new Date(Date.UTC(Number(y), Number(mo) - 1, Number(da), 12, 0, 0));
    const sem = DIAS_PT[dt.getUTCDay()];
    const rotulo = i === 0 ? `Hoje (${sem})` : i === 1 ? `Amanhã (${sem})` : i === 2 ? `Depois de amanhã (${sem})` : `${sem.charAt(0).toUpperCase() + sem.slice(1)} (${da}/${mo})`;
    linhas.push(`- ${rotulo}: ${iso}`);
  }

  return { fuso, hoje, horaAtual, agoraTexto, tabela14Dias: linhas.join('\n') };
}

export function normalizarData(raw: unknown, hojeBase: string): string {
  const s = String(raw || '').trim();
  if (!s) return '';
  const low = s.toLowerCase();
  if (low === 'hoje') return hojeBase;
  if (low === 'amanhã' || low === 'amanha') return somarDiasISO(hojeBase, 1);
  if (low === 'depois de amanhã' || low === 'depois de amanha') return somarDiasISO(hojeBase, 2);

  const iso = DATA_RE.exec(s);
  if (iso) {
    const y = Number(iso[1]), mo = Number(iso[2]), d = Number(iso[3]);
    return dataRealValida(y, mo, d) ? s : '';
  }
  const br = /^(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?$/.exec(s);
  if (br) {
    const d = Number(br[1]), mo = Number(br[2]);
    let y = br[3] ? Number(br[3]) : Number(hojeBase.slice(0, 4));
    if (y < 100) y += 2000;
    if (!dataRealValida(y, mo, d)) return '';
    const cand = `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    if (!br[3] && cand < hojeBase && dataRealValida(y + 1, mo, d)) {
      return `${y + 1}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
    return cand;
  }
  return '';
}

export function normalizarHora(raw: unknown): string {
  const s = String(raw || '').trim().toLowerCase();
  if (!s) return '';
  let m = HORA_RE.exec(s);
  if (m) {
    const h = Number(m[1]), mi = Number(m[2]);
    if (h >= 0 && h <= 23 && mi >= 0 && mi <= 59) return `${String(h).padStart(2, '0')}:${String(mi).padStart(2, '0')}`;
    return '';
  }
  m = /^(\d{1,2})\s*h(?:\s*(\d{1,2}))?$/.exec(s);
  if (m) {
    const h = Number(m[1]), mi = m[2] ? Number(m[2]) : 0;
    if (h >= 0 && h <= 23 && mi >= 0 && mi <= 59) return `${String(h).padStart(2, '0')}:${String(mi).padStart(2, '0')}`;
  }
  return '';
}

// Se a IA sugeriu (não foi falado pela pessoa) um horário de hoje que já passou, empurra para o próximo slot futuro.
export function ajustarSugestaoPassada(
  data: string,
  hora: string,
  sugerido: boolean,
  hojeBase: string,
  horaAtual: string,
): { data: string; hora: string } {
  if (!sugerido || !data || !hora || data !== hojeBase) return { data, hora };
  const toMin = (hm: string) => { const [h, m] = hm.split(':').map(Number); return h * 60 + m; };
  const agoraMin = toMin(horaAtual);
  const alvoMin = toMin(hora);
  if (alvoMin >= agoraMin + 5) return { data, hora };
  // Arredonda para o próximo bloco de 15 min com pelo menos 20 min de folga.
  const prox = Math.ceil((agoraMin + 20) / 15) * 15;
  if (prox <= 21 * 60 + 30) {
    return { data, hora: `${String(Math.floor(prox / 60)).padStart(2, '0')}:${String(prox % 60).padStart(2, '0')}` };
  }
  return { data: somarDiasISO(hojeBase, 1), hora: '09:00' };
}

const MESES_MAPA: Record<string, number> = {
  jan: 1, janeiro: 1, fev: 2, fevereiro: 2, mar: 3, marco: 3, 'março': 3,
  abr: 4, abril: 4, mai: 5, maio: 5, jun: 6, junho: 6, jul: 7, julho: 7,
  ago: 8, agosto: 8, set: 9, setembro: 9, out: 10, outubro: 10, nov: 11, novembro: 11, dez: 12, dezembro: 12,
};

const SEMANA_MAPA: Record<string, number> = {
  domingo: 0, segunda: 1, 'segunda-feira': 1, terca: 2, 'terça': 2, 'terça-feira': 2, 'terca-feira': 2,
  quarta: 3, 'quarta-feira': 3, quinta: 4, 'quinta-feira': 4, sexta: 5, 'sexta-feira': 5, sabado: 6, 'sábado': 6,
};

export function contarDiasInclusivos(inicioISO: string, fimISO: string): number {
  if (!DATA_RE.test(inicioISO) || !DATA_RE.test(fimISO) || fimISO < inicioISO) return 0;
  const a = Date.UTC(Number(inicioISO.slice(0, 4)), Number(inicioISO.slice(5, 7)) - 1, Number(inicioISO.slice(8, 10)));
  const b = Date.UTC(Number(fimISO.slice(0, 4)), Number(fimISO.slice(5, 7)) - 1, Number(fimISO.slice(8, 10)));
  return Math.round((b - a) / 86400000) + 1;
}

function formatarISO(ano: number, mes: number, dia: number): string {
  if (!dataRealValida(ano, mes, dia)) return '';
  return `${ano}-${String(mes).padStart(2, '0')}-${String(dia).padStart(2, '0')}`;
}

export function resolverDataExpressaoPT(expr: string, baseISO: string): { iso: string; anoExplicito: boolean } | null {
  const s = expr.trim().toLowerCase().replace(/^(?:o\s+|a\s+|no\s+|na\s+)?(?:dia\s+)?/, '').trim();
  if (!s) return null;
  if (s === 'hoje') return { iso: baseISO, anoExplicito: false };
  if (s === 'amanhã' || s === 'amanha') return { iso: somarDiasISO(baseISO, 1), anoExplicito: false };
  if (s === 'depois de amanhã' || s === 'depois de amanha') return { iso: somarDiasISO(baseISO, 2), anoExplicito: false };

  const anoBase = Number(baseISO.slice(0, 4));
  const mesBase = Number(baseISO.slice(5, 7));

  let m = /^(\d{1,2})\s+de\s+(jan(?:eiro)?|fev(?:ereiro)?|mar(?:[çc]o)?|abr(?:il)?|mai(?:o)?|jun(?:ho)?|jul(?:ho)?|ago(?:sto)?|set(?:embro)?|out(?:ubro)?|nov(?:embro)?|dez(?:embro)?)(?:\s+de\s+(\d{2,4}))?$/i.exec(s);
  if (m) {
    const dia = Number(m[1]);
    const mes = MESES_MAPA[m[2].toLowerCase()];
    let ano = m[3] ? Number(m[3]) : anoBase;
    if (ano < 100) ano += 2000;
    let iso = formatarISO(ano, mes, dia);
    if (iso && !m[3] && iso < baseISO) iso = formatarISO(ano + 1, mes, dia);
    return iso ? { iso, anoExplicito: Boolean(m[3]) } : null;
  }

  m = /^(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?$/.exec(s);
  if (m) {
    const dia = Number(m[1]);
    const mes = Number(m[2]);
    let ano = m[3] ? Number(m[3]) : anoBase;
    if (ano < 100) ano += 2000;
    let iso = formatarISO(ano, mes, dia);
    if (iso && !m[3] && iso < baseISO) iso = formatarISO(ano + 1, mes, dia);
    return iso ? { iso, anoExplicito: Boolean(m[3]) } : null;
  }

  const semLimpo = s.replace(/^(?:pr[óo]xim[ao]\s+)/, '').replace(/\s+(?:que\s+vem|agora)$/, '').trim();
  if (semLimpo in SEMANA_MAPA) {
    const dt = new Date(Date.UTC(anoBase, mesBase - 1, Number(baseISO.slice(8, 10)), 12, 0, 0));
    let diff = (SEMANA_MAPA[semLimpo] - dt.getUTCDay() + 7) % 7;
    if (diff === 0) diff = 7;
    return { iso: somarDiasISO(baseISO, diff), anoExplicito: false };
  }

  m = /^(\d{1,2})$/.exec(s);
  if (m) {
    const dia = Number(m[1]);
    let ano = anoBase;
    let mes = mesBase;
    let iso = formatarISO(ano, mes, dia);
    if (!iso || iso < baseISO) {
      mes += 1;
      if (mes > 12) { mes = 1; ano += 1; }
      iso = formatarISO(ano, mes, dia);
    }
    return iso ? { iso, anoExplicito: false } : null;
  }

  return null;
}

export type IntervaloDetectadoPT = {
  dataInicio: string;
  dataFim: string;
  diaInteiro: boolean;
  dias: number;
  ehBloqueioAgenda: boolean;
  ehPrazoTarefa: boolean;
  ehRecorrencia: boolean;
  ambiguo: boolean;
  motivoAmbiguidade?: string;
  trecho: string;
};

const DATA_ATOM = `(?:depois\\s+de\\s+amanh[ãa]|amanh[ãa]|hoje|(?:dia\\s+)?\\d{1,2}\\s+de\\s+(?:jan(?:eiro)?|fev(?:ereiro)?|mar(?:[çc]o)?|abr(?:il)?|mai(?:o)?|jun(?:ho)?|jul(?:ho)?|ago(?:sto)?|set(?:embro)?|out(?:ubro)?|nov(?:embro)?|dez(?:embro)?)(?:\\s+de\\s+\\d{2,4})?|(?:dia\\s+)?\\d{1,2}\\/\\d{1,2}(?:\\/\\d{2,4})?|(?:pr[óo]xim[ao]\\s+)?(?:domingo|segunda(?:-feira)?|ter[çc]a(?:-feira)?|quarta(?:-feira)?|quinta(?:-feira)?|sexta(?:-feira)?|s[áa]bado)(?:\\s+que\\s+vem)?|(?:dia\\s+)?\\d{1,2})`;

const RE_INTERVALO_PT = new RegExp(
  `(?:^|\\s)(?:(?:de|do\\s+dia|dos\\s+dias|desde|entre|a\\s+partir\\s+de)\\s+)(${DATA_ATOM})\\s+(?:at[ée]\\s+(?:o\\s+dia\\s+)?|a\\s+(?:o\\s+dia\\s+)?|e\\s+(?:o\\s+dia\\s+)?)(${DATA_ATOM})(?=$|[\\s,.;!?])`,
  'i'
);

export function extrairIntervaloDatasPT(texto: string, hojeBase: string): IntervaloDetectadoPT | null {
  const limpo = String(texto || '').trim();
  if (!limpo) return null;

  const ehRecorrencia = /\b(?:todo\s+dia|todos\s+os\s+dias|diariamente|toda\s+semana|semanalmente|dias\s+[úu]teis|todas?\s+as\s+(?:segundas|ter[çc]as|quartas|quintas|sextas|s[áa]bados|domingos))\b/i.test(limpo);
  const ehBloqueioAgenda = /\b(?:reserv(?:e|ar)|bloquei(?:e|ar)|bloquear|indispon[íi]vel|f[ée]rias|viagem|recesso|folga|agenda\s+fechada|ocupad[oa])\b/i.test(limpo);
  const ehPrazoTarefa = !ehBloqueioAgenda && /\b(?:prazo|entregar|finalizar|concluir|pagar|enviar)\s+at[ée]\b/i.test(limpo);
  const diaInteiroExplicito = /\b(?:o\s+dia\s+inteiro|dia\s+inteiro|o\s+dia\s+todo|dia\s+todo|todos\s+os\s+dias\s+inteiros|per[íi]odo\s+integral)\b/i.test(limpo);
  const temHoraRelogio = /(?:às|as)\s*\d{1,2}(?:[:h]\d{0,2})?|\b\d{1,2}:\d{2}\b|\bmeio[- ]dia\b|\bmeia[- ]noite\b/i.test(limpo);

  const m = RE_INTERVALO_PT.exec(` ${limpo} `);
  if (!m) {
    if (ehBloqueioAgenda && /\b(?:alguns\s+dias|uns\s+dias|essa\s+semana\s+toda|pr[óo]ximos\s+dias)\b/i.test(limpo)) {
      return {
        dataInicio: hojeBase,
        dataFim: somarDiasISO(hojeBase, 2),
        diaInteiro: diaInteiroExplicito || !temHoraRelogio,
        dias: 3,
        ehBloqueioAgenda: true,
        ehPrazoTarefa: false,
        ehRecorrencia,
        ambiguo: true,
        motivoAmbiguidade: 'Período aproximado informado sem data exata de início e fim. Confirme as datas.',
        trecho: limpo,
      };
    }
    return null;
  }

  const rawIni = m[1].trim();
  const rawFim = m[2].trim();

  let iniStr = rawIni;
  const mesNoFim = /\s+de\s+(jan(?:eiro)?|fev(?:ereiro)?|mar(?:[çc]o)?|abr(?:il)?|mai(?:o)?|jun(?:ho)?|jul(?:ho)?|ago(?:sto)?|set(?:embro)?|out(?:ubro)?|nov(?:embro)?|dez(?:embro)?)(?:\s+de\s+(\d{2,4}))?$/i.exec(rawFim);
  if (mesNoFim && /^(?:dia\s+)?\d{1,2}$/i.test(rawIni)) {
    iniStr = `${rawIni}${mesNoFim[0]}`;
  }

  const resIni = resolverDataExpressaoPT(iniStr, hojeBase);
  if (!resIni) return null;

  const resFim = resolverDataExpressaoPT(rawFim, resIni.iso);
  if (!resFim) return null;

  let ambiguo = false;
  let motivoAmbiguidade: string | undefined;
  let dataFim = resFim.iso;

  if (dataFim < resIni.iso) {
    if (resFim.anoExplicito) {
      ambiguo = true;
      motivoAmbiguidade = `A data final (${dataFim}) ficou anterior à data inicial (${resIni.iso}). Confirme o período.`;
      dataFim = resIni.iso;
    } else {
      const anoFim = Number(dataFim.slice(0, 4)) + 1;
      const prox = `${anoFim}${dataFim.slice(4)}`;
      if (dataRealValida(anoFim, Number(dataFim.slice(5, 7)), Number(dataFim.slice(8, 10)))) {
        dataFim = prox;
      }
    }
  }

  const dias = contarDiasInclusivos(resIni.iso, dataFim);
  if (dias > 366) {
    ambiguo = true;
    motivoAmbiguidade = 'O intervalo ultrapassa 1 ano. Confirme as datas antes de salvar.';
  } else if (/^(?:dia\s+)?\d{1,2}$/i.test(rawFim) && dataFim.slice(0, 7) !== resIni.iso.slice(0, 7)) {
    ambiguo = true;
    motivoAmbiguidade = `Confirme o mês da data final (${dataFim}) antes de salvar.`;
  }

  return {
    dataInicio: resIni.iso,
    dataFim,
    diaInteiro: diaInteiroExplicito || (dias > 1 && !temHoraRelogio),
    dias,
    ehBloqueioAgenda,
    ehPrazoTarefa,
    ehRecorrencia,
    ambiguo,
    motivoAmbiguidade,
    trecho: m[0].trim(),
  };
}

export async function chamarGeminiComRodizio(params: {
  chaves: string[];
  modelos: string[];
  parts: unknown[];
  systemInstruction?: string;
  generationConfig: Record<string, unknown>;
  thinkingPreferido?: 'off' | 'low' | 'minimal';
  timeoutMs?: number;
  checarPausa?: () => Promise<boolean>;
  modalidade?: ModalidadeIA;
  plataforma?: PlataformaCliente;
}): Promise<{ ok: true; texto: string; modelo: string } | { ok: false; status: number; erro: string }> {
  const { chaves, modelos, parts, systemInstruction, generationConfig, thinkingPreferido = 'off', timeoutMs = 40000, checarPausa, modalidade = 'texto', plataforma = 'api' } = params;
  // Política de chave única: nunca alterna entre múltiplas chaves para contornar limites por projeto.
  const gkey = (chaves[0] || '').trim();
  if (!gkey) {
    registrarMetricaIA({ plataforma, modalidade, erro: true });
    return { ok: false, status: 501, erro: 'Chave principal de IA não configurada.' };
  }
  const t0 = Date.now();
  const thinkingOpts: Record<string, unknown>[] = thinkingPreferido === 'low'
    ? [{ thinkingConfig: { thinkingBudget: 256 } }, { thinkingConfig: { thinkingLevel: 'low' } }, {}]
    : [{ thinkingConfig: { thinkingBudget: 0 } }, { thinkingConfig: { thinkingLevel: 'minimal' } }, {}];

  let ultimoErro = 'A IA não respondeu.';
  let ultimoStatus = 502;
  let bateuLimite = false;

  for (const model of modelos) {
    for (const extra of thinkingOpts) {
      if (checarPausa && (await checarPausa())) {
        registrarMetricaIA({ plataforma, modalidade, bloqueioPausa: true });
        return { ok: false, status: 503, erro: 'A IA está pausada temporariamente pelo administrador.' };
      }
      try {
        const payload: Record<string, unknown> = {
          contents: [{ role: 'user', parts }],
          generationConfig: { ...generationConfig, ...extra },
        };
        if (systemInstruction) {
          payload.systemInstruction = { parts: [{ text: systemInstruction }] };
        }
        const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': gkey },
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(timeoutMs),
        });
        const j = (await r.json().catch(() => ({}))) as {
          candidates?: Array<{ content?: { parts?: Array<{ thought?: boolean; text?: string }> } }>;
          usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
          error?: { message?: string };
        };
        if (r.ok) {
          if (checarPausa && (await checarPausa())) {
            registrarMetricaIA({ plataforma, modalidade, bloqueioPausa: true });
            return { ok: false, status: 503, erro: 'A IA está pausada temporariamente pelo administrador.' };
          }
          const txt = j?.candidates?.[0]?.content?.parts
            ?.filter((p: { thought?: boolean; text?: string }) => !p.thought && typeof p.text === 'string')
            .map((p: { text?: string }) => p.text || '')
            .join('') || '';
          if (txt.trim()) {
            const tokensEntrada = Number(j?.usageMetadata?.promptTokenCount) || 0;
            const tokensSaida = Number(j?.usageMetadata?.candidatesTokenCount) || Math.ceil(txt.length / 4);
            const custoEstimadoUsd = (tokensEntrada / 1_000_000) * 0.30 + (tokensSaida / 1_000_000) * 2.50;
            registrarMetricaIA({ plataforma, modalidade, sucesso: true, latenciaMs: Date.now() - t0, tokensEntrada, tokensSaida, custoEstimadoUsd });
            return { ok: true, texto: txt, modelo: model };
          }
          ultimoErro = 'Resposta vazia da IA.';
          break;
        }
        ultimoStatus = r.status;
        ultimoErro = j?.error?.message || `HTTP ${r.status}`;
        if (r.status === 400) continue; // tenta outro thinkingConfig
        if (r.status === 429) { bateuLimite = true; break; } // respeita o limite do projeto sem contornar
        if (r.status === 404) break;
        break;
      } catch (e) {
        ultimoErro = e instanceof Error ? e.message : 'tempo esgotado';
        break;
      }
    }
    if (bateuLimite) break;
  }

  registrarMetricaIA({ plataforma, modalidade, erro: true, latenciaMs: Date.now() - t0 });
  return {
    ok: false,
    status: bateuLimite ? 429 : ultimoStatus,
    erro: bateuLimite ? 'A IA atingiu o limite temporário do projeto. Tente de novo em 1 minutinho.' : `A IA não respondeu: ${ultimoErro}`,
  };
}
