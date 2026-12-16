// Utilitários compartilhados para as rotas de IA:
// - Calendário exato dos próximos 14 dias no fuso da pessoa (evita erro de aritmética de datas da IA).
// - Regras claras de datas e horários falados em português do Brasil.
// - Sanitização rigorosa de datas (AAAA-MM-DD) e horas (HH:MM 24h).
// - Chamada ao Gemini com rodízio de chaves grátis e fallback de modelos.
import { chavesGemini } from './_controle.js';

export const TZ_PADRAO = 'America/Sao_Paulo';

export function resolverFuso(tz?: unknown): string {
  const s = typeof tz === 'string' ? tz.trim() : '';
  if (!s) return TZ_PADRAO;
  try {
    new Intl.DateTimeFormat('en-CA', { timeZone: s }).format(new Date());
    return s;
  } catch {
    return TZ_PADRAO;
  }
}

export function dataNoFuso(tz = TZ_PADRAO, offsetDays = 0, base = new Date()): string {
  const d = new Date(base.getTime() + offsetDays * 86_400_000);
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d);
}

export function horaNoFuso(tz = TZ_PADRAO, base = new Date()): string {
  const partes = new Intl.DateTimeFormat('en-GB', {
    timeZone: tz,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(base);
  const h = partes.find((p) => p.type === 'hour')?.value || '00';
  const m = partes.find((p) => p.type === 'minute')?.value || '00';
  return `${h === '24' ? '00' : h}:${m}`;
}

export function agoraExtenso(tz = TZ_PADRAO, base = new Date()): string {
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: tz,
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(base);
}

// Monta uma tabela explícita dos próximos 14 dias para o modelo consultar em vez de calcular de cabeça.
export function calendarioReferencia(tz = TZ_PADRAO, base = new Date()): string {
  const linhas: string[] = [];
  for (let i = 0; i < 14; i++) {
    const d = new Date(base.getTime() + i * 86_400_000);
    const iso = dataNoFuso(tz, i, base);
    const sem = new Intl.DateTimeFormat('pt-BR', { timeZone: tz, weekday: 'long' }).format(d);
    let rotulo = sem;
    if (i === 0) rotulo = `hoje (${sem})`;
    else if (i === 1) rotulo = `amanhã (${sem})`;
    else if (i === 2) rotulo = `depois de amanhã (${sem})`;
    else if (i >= 7) rotulo = `${sem} (semana que vem)`;
    linhas.push(`- ${rotulo}: ${iso}`);
  }
  return `Agora: ${agoraExtenso(tz, base)} (hoje = ${dataNoFuso(tz, 0, base)}, hora atual = ${horaNoFuso(tz, base)}, fuso = ${tz}).\nCalendário exato dos próximos 14 dias (CONSULTE ESTA TABELA, nunca chute a data):\n${linhas.join('\n')}`;
}

export const REGRAS_DATAS_HORAS_PTBR = `REGRAS OBRIGATÓRIAS DE DATAS E HORÁRIOS (português do Brasil):
- Datas relativas: consulte SEMPRE a tabela dos próximos 14 dias acima.
  • "hoje", "amanhã", "depois de amanhã", dias da semana ("segunda", "quarta", "sexta", "sábado"): use a data EXATA da tabela.
  • "semana que vem" sem dia específico = próxima segunda-feira da tabela.
  • "dia X" sem mês (ex.: "dia 20"): use dia X deste mês se ainda não passou (>= hoje); se já passou neste mês, use dia X do mês seguinte.
  • "dia X de <mês>" (ex.: "5 de janeiro"): use a próxima ocorrência futura (ou hoje).
- Horários relativos: "daqui a 30 minutos", "daqui a 2 horas", "em 1 hora" = some à hora atual exata (se passar de 23:59, a data vira amanhã).
- Horários falados em português (SEMPRE formato 24h HH:MM, com zero à esquerda):
  • "meio-dia" = 12:00; "meio-dia e meia" = 12:30; "meia-noite" = 00:00.
  • "1 hora" / "à 1" = 13:00; "às 2" = 14:00; "às 3" = 15:00; "às 3 e meia" = 15:30; "às 4" = 16:00; "às 5" = 17:00; "às 6" = 18:00 (só use 01:00–06:00 se a pessoa disser "da manhã" ou "da madrugada").
  • "às 7"–"às 11": use manhã (07:00–11:00) por padrão, OU noite (19:00–23:00) se disser "da noite" ou pelo contexto claro (jantar, culto à noite, dormir).
  • "X e meia" = :30; "X e quinze" / "X e um quarto" = :15; "quinze para as X" = (X-1):45.
  • Períodos sem hora exata: "de manhã" = entre 08:00 e 11:30 (padrão 08:00); "à tarde" = entre 14:00 e 17:30 (padrão 14:00); "à noite" = entre 19:00 e 21:00 (padrão 19:00).
- Hora sem dia: se a pessoa falou um horário (ex.: "às 16h") sem falar o dia, use HOJE se esse horário ainda não passou na hora atual, ou AMANHÃ se já passou.
- NUNCA confunda duração com horário! Ex.: "estudar por 2 horas" -> duracao_min=120 (NÃO hora="02:00"). "Reunião de 1 hora às 15h" -> hora="15:00" e duracao_min=60.
- NUNCA altere uma data ou hora explícita que a pessoa falou.`;

// Valida se YYYY-MM-DD é uma data real do calendário (rejeita 2026-02-30 etc.).
function dataReal(y: number, m: number, d: number): string {
  if (y < 2000 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return '';
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return '';
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

export function normalizarData(v: unknown, tz = TZ_PADRAO, base = new Date()): string {
  if (typeof v !== 'string') return '';
  const s = v.trim();
  if (!s) return '';
  const low = s.toLowerCase();
  if (low === 'hoje') return dataNoFuso(tz, 0, base);
  if (low === 'amanhã' || low === 'amanha') return dataNoFuso(tz, 1, base);
  if (low === 'depois de amanhã' || low === 'depois de amanha') return dataNoFuso(tz, 2, base);
  // YYYY-MM-DD (aceita também ISO com T...)
  const iso = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (iso) return dataReal(Number(iso[1]), Number(iso[2]), Number(iso[3]));
  // DD/MM/YYYY ou DD/MM
  const br = s.match(/^(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?$/);
  if (br) {
    let y = br[3] ? Number(br[3]) : Number(dataNoFuso(tz, 0, base).slice(0, 4));
    if (y < 100) y += 2000;
    return dataReal(y, Number(br[2]), Number(br[1]));
  }
  return '';
}

export function normalizarHora(v: unknown): string {
  if (typeof v !== 'string') return '';
  const s = v.trim().toLowerCase();
  if (!s) return '';
  const m = s.match(/^(\d{1,2})\s*(?::|h)\s*(\d{1,2})?(?::\d{2})?\s*h?$/);
  if (!m) return '';
  const h = Number(m[1]);
  const min = m[2] !== undefined ? Number(m[2]) : 0;
  if (Number.isNaN(h) || Number.isNaN(min) || h < 0 || h > 23 || min < 0 || min > 59) return '';
  return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
}

export function dataParaHoraSemDia(hora: string, tz = TZ_PADRAO, base = new Date()): string {
  const atual = horaNoFuso(tz, base);
  return hora > atual ? dataNoFuso(tz, 0, base) : dataNoFuso(tz, 1, base);
}

// Chama o Gemini com rodízio entre todas as chaves grátis e fallback entre modelos.
export async function chamarGeminiComRodizio(opts: {
  parts: unknown[];
  modelos: string[];
  generationConfig: Record<string, unknown>;
  thinkingConfigs?: Record<string, unknown>[];
  timeoutMs?: number;
}): Promise<{ ok: true; texto: string; modelo: string } | { ok: false; status: number; erro: string }> {
  const chaves = chavesGemini();
  if (!chaves.length) return { ok: false, status: 501, erro: 'Falta GEMINI_API_KEY na Vercel.' };

  const modelos = Array.from(new Set(opts.modelos.filter(Boolean)));
  const thinkings = opts.thinkingConfigs?.length
    ? opts.thinkingConfigs
    : [{ thinkingConfig: { thinkingLevel: 'low' } }, { thinkingConfig: { thinkingBudget: 512 } }, {}];

  let ultimoStatus = 502;
  let ultimoErro = 'A IA não respondeu.';

  for (const modelo of modelos) {
    for (const gkey of chaves) {
      for (const extra of thinkings) {
        try {
          const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${modelo}:generateContent`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'x-goog-api-key': gkey },
            body: JSON.stringify({
              contents: [{ role: 'user', parts: opts.parts }],
              generationConfig: { ...opts.generationConfig, ...extra },
            }),
            signal: opts.timeoutMs ? AbortSignal.timeout(opts.timeoutMs) : undefined,
          });
          const j = await r.json().catch(() => ({}));
          if (r.ok) {
            const texto = j?.candidates?.[0]?.content?.parts
              ?.filter((p: { thought?: boolean; text?: string }) => !p.thought && typeof p.text === 'string')
              .map((p: { text?: string }) => p.text || '')
              .join('') || '';
            if (texto) return { ok: true, texto, modelo };
            ultimoStatus = 502;
            ultimoErro = 'Resposta vazia da IA.';
            break;
          }
          ultimoStatus = r.status;
          ultimoErro = j?.error?.message || `Erro ${r.status}`;
          // 400 pode ser thinkingConfig incompatível com esse modelo: tenta o próximo thinkingConfig.
          if (r.status === 400) continue;
          // 429 / 403 / 5xx: troca de chave (ou modelo).
          break;
        } catch (e) {
          ultimoStatus = 504;
          ultimoErro = e instanceof Error ? e.message : 'Tempo esgotado';
          break;
        }
      }
      // Se o modelo não existe (404), não adianta testar outras chaves no mesmo modelo.
      if (ultimoStatus === 404) break;
    }
  }

  return { ok: false, status: ultimoStatus, erro: ultimoErro };
}
