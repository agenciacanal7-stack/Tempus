import { addDays, ymd } from './dates';

// Entende frases naturais em português do Brasil:
// Ex.: "ligar pro banco amanhã às 3 da tarde 15 min", "estudar 2 horas na sexta", "dentista dia 20 às 10", "reunião daqui a 2 horas".
export type Parsed = { title: string; due_date: string | null; due_time: string | null; minutes: number | null };

const WEEK: Record<string, number> = {
  domingo: 0,
  segunda: 1, 'segunda-feira': 1,
  terca: 2, 'terça': 2, 'terça-feira': 2, 'terca-feira': 2,
  quarta: 3, 'quarta-feira': 3,
  quinta: 4, 'quinta-feira': 4,
  sexta: 5, 'sexta-feira': 5,
  sabado: 6, 'sábado': 6,
};

const MESES: Record<string, number> = {
  janeiro: 1, jan: 1,
  fevereiro: 2, fev: 2,
  'março': 3, marco: 3, mar: 3,
  abril: 4, abr: 4,
  maio: 5, mai: 5,
  junho: 6, jun: 6,
  julho: 7, jul: 7,
  agosto: 8, ago: 8,
  setembro: 9, set: 9,
  outubro: 10, out: 10,
  novembro: 11, nov: 11,
  dezembro: 12, dez: 12,
};

function ajustarHora12Para24(h: number, periodo?: string): number {
  if (h < 0 || h > 23) return -1;
  const p = (periodo || '').toLowerCase();
  if (p.includes('tarde')) {
    if (h >= 1 && h <= 11) return h + 12;
    return h;
  }
  if (p.includes('noite')) {
    if (h === 12) return 0;
    if (h >= 1 && h <= 11) return h + 12;
    return h;
  }
  if (p.includes('manh') || p.includes('madrugada')) {
    if (h === 12) return 0;
    return h;
  }
  return h;
}

function fmtHM(h: number, m: number): string {
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function parseTask(input: string, now: Date = new Date()): Parsed {
  let t = ` ${input.trim()} `;
  let due_date: string | null = null;
  let due_time: string | null = null;
  let minutes: number | null = null;

  const hojeZero = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  // 1) Tempo relativo ("daqui a 30 min", "daqui a 2 horas", "em 1 hora e meia")
  let m = t.match(/\s(?:daqui\s+a|em)\s+(\d{1,2})\s*(?:h|horas?)\s*(?:e\s*meia)?(?=$|[\s,.;!?])/i);
  if (m) {
    const meia = /e\s*meia/i.test(m[0]) ? 30 : 0;
    const alvo = new Date(now.getTime() + (Number(m[1]) * 60 + meia) * 60_000);
    due_date = ymd(alvo);
    due_time = fmtHM(alvo.getHours(), alvo.getMinutes());
    t = t.replace(m[0], ' ');
  } else {
    m = t.match(/\s(?:daqui\s+a|em)\s+(\d{1,3})\s*(?:min|minutos?)(?=$|[\s,.;!?])/i);
    if (m) {
      const alvo = new Date(now.getTime() + Number(m[1]) * 60_000);
      due_date = ymd(alvo);
      due_time = fmtHM(alvo.getHours(), alvo.getMinutes());
      t = t.replace(m[0], ' ');
    }
  }

  // 2) Duração explícita (ANTES de horário, para "estudar 2h" ou "reunião de 1 hora" não virar 02:00 / 01:00!)
  // Ex.: "por 1h30", "por 2 horas", "de 45 min", "30 min", "meia hora", "2 horas"
  m = t.match(/\s(?:por|durante|de)?\s*(\d{1,2})\s*h\s*(\d{2})\s*(?:min)?(?=\s|$|[,.;!?])/i);
  if (m && !/(?:às|as|a partir das)\s*$/i.test(t.slice(0, t.indexOf(m[0]) + 1)) && /\b(?:por|durante|de)\b/i.test(m[0])) {
    minutes = Number(m[1]) * 60 + Number(m[2]);
    t = t.replace(m[0], ' ');
  }
  if (!minutes) {
    m = t.match(/\s(?:por|durante|de)?\s*(\d{1,3})\s*(?:min|minutos?)(?=$|[\s,.;!?])/i);
    if (m) {
      minutes = Number(m[1]);
      t = t.replace(m[0], ' ');
    }
  }
  if (!minutes) {
    m = t.match(/\s(?:por|durante|de)?\s*meia\s+hora(?=$|[\s,.;!?])/i);
    if (m) {
      minutes = 30;
      t = t.replace(m[0], ' ');
    }
  }
  if (!minutes) {
    // "por 2h", "durante 1h", "por 2 horas", "de 1 hora", ou "2 horas" (sem "às" antes e sem "da tarde/noite/manhã" depois)
    m = t.match(/\s(?:(por|durante|de)\s+)?(\d{1,2})\s*(?:horas?(?!\s+d[aeo]\s+(?:manh|tarde|noite|madrugada))|(?:h)(?=$|[\s,.;!?]))(?:\s+e\s+meia)?(?=$|[\s,.;!?])/i);
    if (m) {
      const antes = t.slice(0, t.indexOf(m[0]) + 1);
      const ehHorario = /(?:às|as|a partir das|até as|até às)\s*$/i.test(antes);
      const usouPalavraHora = /horas?/i.test(m[0]);
      const temPrepDuracao = Boolean(m[1]);
      if (!ehHorario && (usouPalavraHora || temPrepDuracao)) {
        const meia = /e\s+meia/i.test(m[0]) ? 30 : 0;
        const hrs = Number(m[2]);
        if (hrs >= 1 && hrs <= 12) {
          minutes = hrs * 60 + meia;
          t = t.replace(m[0], ' ');
        }
      }
    }
  }

  // 3) Horário falado / escrito
  if (!due_time) {
    // "meio-dia e meia" / "meio-dia" / "meia-noite"
    m = t.match(/\s(?:ao|às|as)?\s*meio[-\s]dia(?:\s+e\s+meia)?(?=$|[\s,.;!?])/i);
    if (m) {
      due_time = /e\s+meia/i.test(m[0]) ? '12:30' : '12:00';
      t = t.replace(m[0], ' ');
    } else {
      m = t.match(/\s(?:à|a|às|as)?\s*meia[-\s]noite(?:\s+e\s+meia)?(?=$|[\s,.;!?])/i);
      if (m) {
        due_time = /e\s+meia/i.test(m[0]) ? '00:30' : '00:00';
        t = t.replace(m[0], ' ');
      }
    }
  }

  if (!due_time) {
    // Formatos completos:
    // - "às 15:30", "15:30", "às 15h30", "15h", "às 3 da tarde", "3h da tarde", "às 8 e meia da noite", "às 10", "às 14 horas"
    m = t.match(
      /\s(?:(?:às|as|a partir das)\s+)?(\d{1,2})(?:(?:h|:)(\d{2})?|(?:\s+e\s+(meia|quinze))|(?:\s+horas?))(?:\s*(?:da\s+(manh[ãa]|tarde|noite|madrugada)))?(?=$|[\s,.;!?])/i
    );
    if (!m) {
      // "às 10" / "as 3" / "às 3 da tarde" / "3 da tarde" (sem h/: mas com "às/as" ou "da manhã/tarde/noite")
      m = t.match(
        /\s(?:(?:às|as|a partir das)\s+(\d{1,2})(?:\s+e\s+(meia|quinze))?(?:\s+da\s+(manh[ãa]|tarde|noite|madrugada))?|(\d{1,2})(?:\s+e\s+(meia|quinze))?\s+da\s+(manh[ãa]|tarde|noite|madrugada))(?=$|[\s,.;!?])/i
      );
      if (m) {
        const hBruto = Number(m[1] || m[4]);
        const frac = (m[2] || m[5] || '').toLowerCase();
        const per = m[3] || m[6] || '';
        let h = ajustarHora12Para24(hBruto, per);
        // "às 1".."às 6" sem "da manhã/madrugada" no Brasil significa 13h..18h
        if (!per && h >= 1 && h <= 6) h += 12;
        if (h >= 0 && h <= 23) {
          const min = frac === 'meia' ? 30 : frac === 'quinze' ? 15 : 0;
          due_time = fmtHM(h, min);
          t = t.replace(m[0], ' ');
        }
      }
    } else {
      const hBruto = Number(m[1]);
      const minDig = m[2] !== undefined ? Number(m[2]) : null;
      const frac = (m[3] || '').toLowerCase();
      const per = m[4] || '';
      const temPrep = /^\s*(?:às|as|a partir das)\b/i.test(m[0]);
      const min = minDig !== null ? minDig : frac === 'meia' ? 30 : frac === 'quinze' ? 15 : 0;
      let h = ajustarHora12Para24(hBruto, per);
      if (!per && temPrep && h >= 1 && h <= 6) h += 12;
      if (h >= 0 && h <= 23 && min >= 0 && min <= 59) {
        due_time = fmtHM(h, min);
        t = t.replace(m[0], ' ');
      }
    }
  }

  // Período do dia sem hora exata ("de manhã", "à tarde", "à noite")
  if (!due_time) {
    if (/\s(?:de|pela|na)\s+manh[ãa](?=$|[\s,.;!?])/i.test(t)) {
      due_time = '08:00';
      t = t.replace(/\s(?:de|pela|na)\s+manh[ãa](?=$|[\s,.;!?])/i, ' ');
    } else if (/\s(?:à|a|de|pela)\s+tarde(?=$|[\s,.;!?])/i.test(t)) {
      due_time = '14:00';
      t = t.replace(/\s(?:à|a|de|pela)\s+tarde(?=$|[\s,.;!?])/i, ' ');
    } else if (/\s(?:à|a|de)\s+noite(?=$|[\s,.;!?])/i.test(t)) {
      due_time = '19:00';
      t = t.replace(/\s(?:à|a|de)\s+noite(?=$|[\s,.;!?])/i, ' ');
    }
  }

  // 4) Data (se ainda não foi resolvida por "daqui a ...")
  if (!due_date) {
    if (/\sdepois\s+de\s+amanh[ãa](?=$|[\s,.;!?])/i.test(t)) {
      due_date = ymd(addDays(now, 2));
      t = t.replace(/\sdepois\s+de\s+amanh[ãa](?=$|[\s,.;!?])/i, ' ');
    } else if (/\samanh[ãa](?=$|[\s,.;!?])/i.test(t)) {
      due_date = ymd(addDays(now, 1));
      t = t.replace(/\samanh[ãa](?=$|[\s,.;!?])/i, ' ');
    } else if (/\shoje(?=$|[\s,.;!?])/i.test(t)) {
      due_date = ymd(now);
      t = t.replace(/\shoje(?=$|[\s,.;!?])/i, ' ');
    } else {
      // "dia 15/01", "15/01/2027"
      m = t.match(/\s(?:no\s+)?(?:dia\s+)?(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?(?=$|[\s,.;!?])/i);
      if (m) {
        let y = m[3] ? Number(m[3]) : now.getFullYear();
        if (y < 100) y += 2000;
        const d = new Date(y, Number(m[2]) - 1, Number(m[1]));
        if (!m[3] && d < hojeZero) d.setFullYear(y + 1);
        due_date = ymd(d);
        t = t.replace(m[0], ' ');
      } else {
        // "dia 5 de janeiro", "20 de dezembro"
        const mesNomes = Object.keys(MESES).join('|');
        m = t.match(new RegExp(`\\s(?:no\\s+)?(?:dia\\s+)?(\\d{1,2})\\s+de\\s+(${mesNomes})(?:\\s+de\\s+(\\d{4}))?(?=$|[\\s,.;!?])`, 'i'));
        if (m) {
          const diaNum = Number(m[1]);
          const mesNum = MESES[m[2].toLowerCase()];
          const y = m[3] ? Number(m[3]) : now.getFullYear();
          const d = new Date(y, mesNum - 1, diaNum);
          if (!m[3] && d < hojeZero) d.setFullYear(y + 1);
          if (d.getDate() === diaNum && d.getMonth() === mesNum - 1) {
            due_date = ymd(d);
            t = t.replace(m[0], ' ');
          }
        } else {
          // "dia 20" (sem mês: este mês se >= hoje, senão próximo mês)
          m = t.match(/\s(?:no\s+)?dia\s+(\d{1,2})(?=$|[\s,.;!?])/i);
          if (m) {
            const diaNum = Number(m[1]);
            if (diaNum >= 1 && diaNum <= 31) {
              let d = new Date(now.getFullYear(), now.getMonth(), diaNum);
              if (d < hojeZero || d.getDate() !== diaNum) {
                d = new Date(now.getFullYear(), now.getMonth() + 1, diaNum);
              }
              if (d.getDate() === diaNum) {
                due_date = ymd(d);
                t = t.replace(m[0], ' ');
              }
            }
          } else {
            // Dia da semana (vem ANTES de "semana que vem" para entender "sexta da semana que vem"!)
            m = t.match(
              /\s(?:(?:na|no|nesta|neste|nessa|nesse|essa|esse|pr[óo]xima|pr[óo]ximo)\s+)?(domingo|segunda(?:-feira)?|ter[çc]a(?:-feira)?|quarta(?:-feira)?|quinta(?:-feira)?|sexta(?:-feira)?|s[áa]bado)(?:\s+(que\s+vem|da\s+semana\s+que\s+vem))?(?=$|[\s,.;!?])/i
            );
            if (m) {
              const target = WEEK[m[1].toLowerCase()];
              let diff = (target - now.getDay() + 7) % 7;
              if (diff === 0) diff = 7;
              if (m[2] && /semana\s+que\s+vem/i.test(m[2]) && diff < 7) diff += 7;
              due_date = ymd(addDays(now, diff));
              t = t.replace(m[0], ' ');
            } else if (/\s(?:na\s+)?(?:semana\s+que\s+vem|pr[óo]xima\s+semana)(?=$|[\s,.;!?])/i.test(t)) {
              const diff = ((1 - now.getDay() + 7) % 7) || 7;
              due_date = ymd(addDays(now, diff));
              t = t.replace(/\s(?:na\s+)?(?:semana\s+que\s+vem|pr[óo]xima\s+semana)(?=$|[\s,.;!?])/i, ' ');
            }
          }
        }
      }
    }
  }

  // Hora sem data: hoje se ainda não passou, amanhã se já passou.
  if (due_time && !due_date) {
    const agoraHM = fmtHM(now.getHours(), now.getMinutes());
    due_date = due_time > agoraHM ? ymd(now) : ymd(addDays(now, 1));
  }

  const title = t
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[,.;:-]\s*/, '')
    .replace(/[.,;:-]\s*$/, '')
    .replace(/\s+(?:para|pra|pro|no|na|em|às|as|ao|de)$/i, '')
    .replace(/[.,;:-]\s*$/, '')
    .trim();

  return { title: title || input.trim(), due_date, due_time, minutes };
}
