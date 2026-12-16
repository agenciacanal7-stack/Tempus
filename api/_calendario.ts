// Utilitários de calendário, validação de data/hora e chamada resiliente ao Gemini
// compartilhados pelas rotas de IA (/api/organizar, /api/ia, /api/assistente).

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

export async function chamarGeminiComRodizio(params: {
  chaves: string[];
  modelos: string[];
  parts: unknown[];
  systemInstruction?: string;
  generationConfig: Record<string, unknown>;
  thinkingPreferido?: 'off' | 'low' | 'minimal';
  timeoutMs?: number;
}): Promise<{ ok: true; texto: string; modelo: string } | { ok: false; status: number; erro: string }> {
  const { chaves, modelos, parts, systemInstruction, generationConfig, thinkingPreferido = 'off', timeoutMs = 40000 } = params;
  // thinkingBudget: 0 vem primeiro para o gemini-2.5-flash responder na primeira tentativa em ~1.5-3s (sem 400 nem 10s de pensamento oculto).
  const thinkingOpts: Record<string, unknown>[] = thinkingPreferido === 'low'
    ? [{ thinkingConfig: { thinkingBudget: 256 } }, { thinkingConfig: { thinkingLevel: 'low' } }, {}]
    : [{ thinkingConfig: { thinkingBudget: 0 } }, { thinkingConfig: { thinkingLevel: 'minimal' } }, {}];

  let ultimoErro = 'A IA não respondeu.';
  let ultimoStatus = 502;
  let bateuLimite = false;

  for (const model of modelos) {
    let modeloInexistente = false;
    for (const gkey of chaves) {
      for (const extra of thinkingOpts) {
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
          const j = await r.json().catch(() => ({}));
          if (r.ok) {
            const txt = j?.candidates?.[0]?.content?.parts
              ?.filter((p: { thought?: boolean; text?: string }) => !p.thought && typeof p.text === 'string')
              .map((p: { text?: string }) => p.text || '')
              .join('') || '';
            if (txt.trim()) return { ok: true, texto: txt, modelo: model };
            ultimoErro = 'Resposta vazia da IA.';
            break;
          }
          ultimoStatus = r.status;
          ultimoErro = j?.error?.message || `HTTP ${r.status}`;
          if (r.status === 400) continue; // tenta outro thinkingConfig
          if (r.status === 429) { bateuLimite = true; break; } // troca de chave/modelo
          if (r.status === 404) { modeloInexistente = true; break; } // pula todas as chaves neste modelo
          break;
        } catch (e) {
          ultimoErro = e instanceof Error ? e.message : 'tempo esgotado';
          break;
        }
      }
      if (modeloInexistente) break;
    }
  }

  return {
    ok: false,
    status: bateuLimite ? 429 : ultimoStatus,
    erro: bateuLimite ? 'A IA atingiu o limite temporário. Tente de novo em 1 minutinho.' : `A IA não respondeu: ${ultimoErro}`,
  };
}
