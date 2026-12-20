import { addDays, ymd } from './dates';

// Entende frases em português natural:
// "ligar pro banco amanhã às 3 da tarde", "estudar 1h30 sexta", "reunião dia 12 de março às 14:30",
// "tomar água daqui a 30 min", "dentista meio-dia e meia", "reserve minha agenda de amanhã até 3 de janeiro, o dia inteiro".
export type Parsed = {
  title: string;
  due_date: string | null;
  end_date: string | null;
  all_day: boolean;
  due_time: string | null;
  minutes: number | null;
  kind?: 'tarefa' | 'compromisso';
  ambiguo?: boolean;
  motivo_ambiguidade?: string;
};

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
  jan: 1, janeiro: 1,
  fev: 2, fevereiro: 2,
  mar: 3, marco: 3, 'março': 3,
  abr: 4, abril: 4,
  mai: 5, maio: 5,
  jun: 6, junho: 6,
  jul: 7, julho: 7,
  ago: 8, agosto: 8,
  set: 9, setembro: 9,
  out: 10, outubro: 10,
  nov: 11, novembro: 11,
  dez: 12, dezembro: 12,
};

const pad2 = (n: number) => String(n).padStart(2, '0');
const fmtHM = (h: number, m: number) => `${pad2(h)}:${pad2(m)}`;

function ajustarPeriodo(h: number, periodo?: string): number {
  const p = (periodo || '').toLowerCase();
  if (/tarde|noite/.test(p)) {
    if (h >= 1 && h <= 11) return h + 12;
  } else if (/manh|madrugada/.test(p)) {
    if (h === 12) return 0;
  }
  return h;
}

function criarDataValida(ano: number, mes: number, dia: number): Date | null {
  if (mes < 1 || mes > 12 || dia < 1 || dia > 31) return null;
  const d = new Date(ano, mes - 1, dia, 12, 0, 0);
  if (d.getFullYear() !== ano || d.getMonth() !== mes - 1 || d.getDate() !== dia) return null;
  return d;
}

function resolverExprDataLocal(expr: string, base: Date, estrito = false): Date | null {
  const s = expr.trim().toLowerCase().replace(/^(?:o\s+)?(?:dia\s+)?/, '').replace(/^(?:no|na|em)\s+/, '').trim();
  const base0 = new Date(base.getFullYear(), base.getMonth(), base.getDate(), 12, 0, 0);
  if (!s) return null;
  if (s === 'hoje') return base0;
  if (s === 'amanhã' || s === 'amanha') return addDays(base0, 1);
  if (s === 'depois de amanhã' || s === 'depois de amanha') return addDays(base0, 2);

  let m = s.match(/^(\d{1,2})\s+de\s+(jan(?:eiro)?|fev(?:ereiro)?|mar(?:[çc]o)?|abr(?:il)?|mai(?:o)?|jun(?:ho)?|jul(?:ho)?|ago(?:sto)?|set(?:embro)?|out(?:ubro)?|nov(?:embro)?|dez(?:embro)?)(?:\s+de\s+(\d{2,4}))?$/i);
  if (m) {
    const dia = Number(m[1]);
    const mes = MESES[m[2].toLowerCase()];
    let ano = m[3] ? Number(m[3]) : base0.getFullYear();
    if (ano < 100) ano += 2000;
    let d = criarDataValida(ano, mes, dia);
    if (d && !m[3] && (estrito ? d <= base0 : d < base0)) d = criarDataValida(ano + 1, mes, dia);
    return d;
  }

  m = s.match(/^(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?$/);
  if (m) {
    const dia = Number(m[1]);
    const mes = Number(m[2]);
    let ano = m[3] ? Number(m[3]) : base0.getFullYear();
    if (ano < 100) ano += 2000;
    let d = criarDataValida(ano, mes, dia);
    if (d && !m[3] && (estrito ? d <= base0 : d < base0)) d = criarDataValida(ano + 1, mes, dia);
    return d;
  }

  m = s.match(/^(\d{1,2})$/);
  if (m) {
    const dia = Number(m[1]);
    let ano = base0.getFullYear();
    let mes = base0.getMonth() + 1;
    let d = criarDataValida(ano, mes, dia);
    if (!d || (estrito ? d <= base0 : d < base0)) {
      mes += 1;
      if (mes > 12) { mes = 1; ano += 1; }
      d = criarDataValida(ano, mes, dia);
    }
    return d;
  }

  const wd = s.replace(/^(?:pr[óo]xim[ao]\s+|nest[ae]\s+|ness[ae]\s+)/, '').replace(/\s+(?:que\s+vem|agora)$/, '').trim();
  if (wd in WEEK) {
    const target = WEEK[wd];
    let diff = (target - base0.getDay() + 7) % 7;
    if (diff === 0 && estrito) diff = 7;
    return addDays(base0, diff);
  }
  return null;
}

export function parseTask(input: string, ref: Date = new Date()): Parsed {
  let t = ` ${input.trim()} `;
  let due_date: string | null = null;
  let end_date: string | null = null;
  let all_day = false;
  let due_time: string | null = null;
  let minutes: number | null = null;
  let kind: 'tarefa' | 'compromisso' | undefined;
  let ambiguo = false;
  let motivo_ambiguidade: string | undefined;
  let disseHoje = false;
  const now = new Date(ref);
  const inicioHoje = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0);

  // 0) Expressão de dia inteiro e intervalos de vários dias (ex.: "de amanhã até 3 de janeiro, o dia inteiro").
  const rxDiaInteiro = /(?:^|[\s,])(?:(?:o\s+)?dia\s+(?:inteiro|todo)|(?:os\s+)?dias\s+inteiros|per[ií]odo\s+integral|full\s*day)(?=$|[\s,.;!?])/i;
  if (rxDiaInteiro.test(t)) {
    all_day = true;
    t = t.replace(rxDiaInteiro, ' ');
  }

  const ehRecorrencia = /(?:todo\s+dia|todos\s+os\s+dias|toda\s+semana|dias\s+[uú]teis|diariamente|semanalmente)/i.test(t);
  if (!ehRecorrencia) {
    const mInt = t.match(/(?:^|\s)(?:d[eo]s?|entre|a\s+partir\s+d[eo])\s+(?:o\s+)?(depois\s+de\s+amanh[ãa]|amanh[ãa]|hoje|(?:dia\s+)?\d{1,2}\s+de\s+[a-zçã]+(?:\s+de\s+\d{2,4})?|(?:dia\s+)?\d{1,2}\/\d{1,2}(?:\/\d{2,4})?|dia\s+\d{1,2}|(?:pr[óo]xim[ao]\s+)?(?:domingo|segunda(?:-feira)?|ter[çc]a(?:-feira)?|quarta(?:-feira)?|quinta(?:-feira)?|sexta(?:-feira)?|s[áa]bado))\s+(?:at[ée]\s+(?:o\s+)?|a\s+|ao\s+|e\s+)(depois\s+de\s+amanh[ãa]|amanh[ãa]|hoje|(?:dia\s+)?\d{1,2}\s+de\s+[a-zçã]+(?:\s+de\s+\d{2,4})?|(?:dia\s+)?\d{1,2}\/\d{1,2}(?:\/\d{2,4})?|dia\s+\d{1,2}|\d{1,2}|(?:pr[óo]xim[ao]\s+)?(?:domingo|segunda(?:-feira)?|ter[çc]a(?:-feira)?|quarta(?:-feira)?|quinta(?:-feira)?|sexta(?:-feira)?|s[áa]bado))(?=$|[\s,.;!?])/i);
    if (mInt) {
      const dIni = resolverExprDataLocal(mInt[1], now, false);
      const dFim = dIni ? resolverExprDataLocal(mInt[2], dIni, true) : null;
      if (dIni && dFim && dFim >= dIni) {
        due_date = ymd(dIni);
        end_date = ymd(dFim) > due_date ? ymd(dFim) : null;
        kind = 'compromisso';
        all_day = true;
        if (/^(?:dia\s+)?\d{1,2}$/i.test(mInt[2].trim()) && dFim.getMonth() !== dIni.getMonth()) {
          ambiguo = true;
          motivo_ambiguidade = 'Confirme o mês da data final informada.';
        }
        t = t.replace(mInt[0], ' ');
      }
    }
  }

  const ehBloqueio = /\b(reserv(?:e|ar)|bloque(?:ie|ar)|indispon[ií]vel|f[ée]rias|recesso|folga|viagem)\b/i.test(input);
  if (ehBloqueio && (all_day || end_date)) {
    kind = 'compromisso';
  }

  // 1) "daqui a X min / horas / meia hora" → calcula data e hora exatas a partir de agora.
  let m = t.match(/(?:^|\s)daqui\s+a\s+(?:(meia\s+hora)|(\d{1,3})\s*(min(?:utos?)?|h(?:oras?)?))(?=$|[\s,.;!?])/i);
  if (m) {
    const addMin = m[1]
      ? 30
      : /^h/i.test(m[3])
        ? Number(m[2]) * 60
        : Number(m[2]);
    if (addMin > 0 && addMin <= 24 * 60 * 7) {
      const alvo = new Date(now.getTime() + addMin * 60000);
      due_date = ymd(alvo);
      due_time = fmtHM(alvo.getHours(), alvo.getMinutes());
      t = t.replace(m[0], ' ');
    }
  }

  // 2) Duração explícita ANTES de horário (para "estudar 1h30" ou "foco 2h" nunca virar 01:30 / 02:00 da madrugada!).
  // 2a) "por/durante/de 1h30" ou "1h30" sem "às/as" antes e com hora <= 5
  m = t.match(/(?:^|\s)(?:(?:por|durante)\s+)?(\d{1,2})\s?h\s?(\d{2})(?:\s?(?:min|minutos?))?(?=$|[\s,.;!?])/i);
  if (m && !/(?:às|as|a partir das|para as|pras)\s*$/i.test(t.slice(0, m.index || 0))) {
    const h = Number(m[1]);
    const mi = Number(m[2]);
    // Heurística segura: "1h30" / "2h30" sem "às" antes e minutos em múltiplos de 5 (ou com por/durante) = duração.
    const temPrep = /(?:por|durante)\s+/i.test(m[0]);
    if ((temPrep || (h >= 1 && h <= 5 && mi > 0 && mi < 60 && mi % 5 === 0)) && h <= 12) {
      minutes = h * 60 + mi;
      t = t.replace(m[0], ' ');
    }
  }
  // 2b) "1 hora e meia", "2 horas", "meia hora" (quando NÃO precedido por "às/as/a partir das")
  if (minutes === null) {
    m = t.match(/(?:^|\s)(?:(?:por|durante)\s+)?(?:(meia\s+hora)|(\d{1,2})\s+horas?\s+e\s+meia|((?:por|durante)\s+)(\d{1,2})\s*(?:h|horas?))(?=$|[\s,.;!?])/i);
    if (m) {
      if (m[1]) minutes = 30;
      else if (m[2]) minutes = Number(m[2]) * 60 + 30;
      else if (m[4]) minutes = Number(m[4]) * 60;
      t = t.replace(m[0], ' ');
    }
  }
  // 2c) "30 min", "45 minutos"
  if (minutes === null) {
    m = t.match(/(?:^|\s)(?:(?:por|durante)\s+)?(\d{1,3})\s?(min|minutos?)(?=$|[\s,.;!?])/i);
    if (m) {
      minutes = Number(m[1]);
      t = t.replace(m[0], ' ');
    }
  }
  // 2d) "2h" ou "2 horas" solto (1..5h sem "às/as" antes e sem "da manhã/tarde/noite" depois)
  if (minutes === null) {
    m = t.match(/(?:^|\s)(\d)\s?(?:h|horas?)(?=$|[\s,.;!?])/i);
    if (m) {
      const antes = t.slice(0, m.index || 0);
      const depois = t.slice((m.index || 0) + m[0].length);
      const pareceHora = /(?:às|as|a partir das|para as|pras|até as|ate as)\s*$/i.test(antes)
        || /^\s*(?:e\s+meia|da\s+manh|da\s+tarde|da\s+noite|da\s+madrugada)/i.test(depois);
      const h = Number(m[1]);
      if (!pareceHora && h >= 1 && h <= 5) {
        minutes = h * 60;
        t = t.replace(m[0], ' ');
      }
    }
  }

  // 3) Horários explícitos em português.
  if (!due_time) {
    // 3a) "meio-dia e meia" / "meio-dia" / "meia-noite"
    m = t.match(/(?:^|\s)(?:(?:ao|às|as|a partir do)\s+)?(meio[- ]dia(?:\s+e\s+meia)?|meia[- ]noite(?:\s+e\s+meia)?)(?=$|[\s,.;!?])/i);
    if (m) {
      const s = m[1].toLowerCase();
      const meia = s.includes('e meia') ? 30 : 0;
      due_time = s.startsWith('meio') ? fmtHM(12, meia) : fmtHM(0, meia);
      t = t.replace(m[0], ' ');
    }
  }
  if (!due_time) {
    // 3b) "às 3 e meia da tarde", "às 7 e meia", "8h30 da noite", "às 15:30", "às 15h", "às 15", "15 horas"
    m = t.match(
      /(?:^|\s)(?:(às|as|a partir das|para as|pras)\s+)?(\d{1,2})(?:(?::|h)(\d{2})?|(?:\s+e\s+(meia))|(?:\s+(horas?)))?(?:\s+da\s+(manh[ãa]|tarde|noite|madrugada))?(?=$|[\s,.;!?])/i,
    );
    if (m) {
      const temPrep = Boolean(m[1]);
      const hBruta = Number(m[2]);
      const temSep = /[:h]/i.test(m[0].replace(/manh[ãa]/i, '').replace(/horas?/i, ''));
      const minStr = m[3];
      const eMeia = Boolean(m[4]);
      const temHorasPalavra = Boolean(m[5]);
      const periodo = m[6];

      const valido = (temPrep || temSep || eMeia || temHorasPalavra || Boolean(periodo))
        && hBruta >= 0 && hBruta <= 23
        && (!minStr || Number(minStr) <= 59);

      if (valido) {
        let h = ajustarPeriodo(hBruta, periodo);
        // "às 3" / "às 4" / "às 2 e meia" sem dizer manhã/tarde geralmente é tarde (13h–17h), nunca madrugada.
        if (!periodo && h >= 1 && h <= 5 && (temPrep || eMeia || temHorasPalavra)) {
          h += 12;
        }
        const mi = eMeia ? 30 : minStr ? Number(minStr) : 0;
        due_time = fmtHM(h, mi);
        t = t.replace(m[0], ' ');
      }
    }
  }

  // 4) Datas em português.
  if (!due_date) {
    if (/(?:^|\s)depois\s+de\s+amanh[ãa](?=$|[\s,.;!?])/i.test(t)) {
      due_date = ymd(addDays(now, 2));
      t = t.replace(/(?:^|\s)depois\s+de\s+amanh[ãa](?=$|[\s,.;!?])/i, ' ');
    } else if (/(?:^|\s)amanh[ãa](?=$|[\s,.;!?])/i.test(t)) {
      due_date = ymd(addDays(now, 1));
      t = t.replace(/(?:^|\s)amanh[ãa](?=$|[\s,.;!?])/i, ' ');
    } else if (/(?:^|\s)hoje(?=$|[\s,.;!?])/i.test(t)) {
      due_date = ymd(now);
      disseHoje = true;
      t = t.replace(/(?:^|\s)hoje(?=$|[\s,.;!?])/i, ' ');
    } else if (/(?:^|\s)(?:na\s+)?(?:semana\s+que\s+vem|pr[óo]xima\s+semana)(?=$|[\s,.;!?])/i.test(t)) {
      const diff = ((1 - now.getDay() + 7) % 7) || 7;
      due_date = ymd(addDays(now, diff));
      t = t.replace(/(?:^|\s)(?:na\s+)?(?:semana\s+que\s+vem|pr[óo]xima\s+semana)(?=$|[\s,.;!?])/i, ' ');
    } else {
      // 4a) "12 de março" / "dia 12 de março de 2027"
      m = t.match(/(?:^|\s)(?:no\s+)?(?:dia\s+)?(\d{1,2})\s+de\s+(jan(?:eiro)?|fev(?:ereiro)?|mar(?:[çc]o)?|abr(?:il)?|mai(?:o)?|jun(?:ho)?|jul(?:ho)?|ago(?:sto)?|set(?:embro)?|out(?:ubro)?|nov(?:embro)?|dez(?:embro)?)(?:\s+de\s+(\d{2,4}))?(?=$|[\s,.;!?])/i);
      if (m) {
        const dia = Number(m[1]);
        const mes = MESES[m[2].toLowerCase()];
        let ano = m[3] ? Number(m[3]) : now.getFullYear();
        if (ano < 100) ano += 2000;
        let d = criarDataValida(ano, mes, dia);
        if (d && !m[3] && d < inicioHoje) d = criarDataValida(ano + 1, mes, dia);
        if (d) {
          due_date = ymd(d);
          t = t.replace(m[0], ' ');
        }
      }
      // 4b) "20/12" / "dia 20/12/2026"
      if (!due_date) {
        m = t.match(/(?:^|\s)(?:no\s+)?(?:dia\s+)?(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?(?=$|[\s,.;!?])/i);
        if (m) {
          const dia = Number(m[1]);
          const mes = Number(m[2]);
          let ano = m[3] ? Number(m[3]) : now.getFullYear();
          if (ano < 100) ano += 2000;
          let d = criarDataValida(ano, mes, dia);
          if (d && !m[3] && d < inicioHoje) d = criarDataValida(ano + 1, mes, dia);
          if (d) {
            due_date = ymd(d);
            t = t.replace(m[0], ' ');
          }
        }
      }
      // 4c) "dia 20"
      if (!due_date) {
        m = t.match(/(?:^|\s)(?:no\s+)?dia\s+(\d{1,2})(?=$|[\s,.;!?])/i);
        if (m) {
          const dia = Number(m[1]);
          let ano = now.getFullYear();
          let mes = now.getMonth() + 1;
          let d = criarDataValida(ano, mes, dia);
          if (!d || d < inicioHoje) {
            mes += 1;
            if (mes > 12) { mes = 1; ano += 1; }
            d = criarDataValida(ano, mes, dia);
          }
          if (d) {
            due_date = ymd(d);
            t = t.replace(m[0], ' ');
          }
        }
      }
      // 4d) Dia da semana ("sexta", "na próxima terça", "quinta que vem")
      if (!due_date) {
        m = t.match(/(?:^|\s)(?:(na|no|nesta|neste|nessa|nesse|pr[óo]xima|pr[óo]ximo)\s+)?(domingo|segunda(?:-feira)?|ter[çc]a(?:-feira)?|quarta(?:-feira)?|quinta(?:-feira)?|sexta(?:-feira)?|s[áa]bado)(?:\s+(que\s+vem|agora))?(?=$|[\s,.;!?])/i);
        if (m) {
          const target = WEEK[m[2].toLowerCase()];
          let diff = (target - now.getDay() + 7) % 7;
          if (diff === 0) diff = 7;
          due_date = ymd(addDays(now, diff));
          t = t.replace(m[0], ' ');
        }
      }
    }
  }

  // 5) Período do dia quando não houve hora explícita ("de manhã", "à tarde", "final da tarde", "à noite").
  if (!due_time) {
    m = t.match(/(?:^|\s)(?:(?:no\s+)?(final\s+da\s+tarde|fim\s+da\s+tarde)|(?:de|pela|na)\s+(manh[ãa])|(?:[àa]|de|na)\s+(tarde)|(?:[àa]|de|na)\s+(noite))(?=$|[\s,.;!?])/i);
    if (m) {
      if (m[1]) due_time = '17:00';
      else if (m[2]) due_time = '08:00';
      else if (m[3]) due_time = '14:00';
      else if (m[4]) due_time = '19:00';
      t = t.replace(m[0], ' ');
    }
  }

  // 6) Se for dia inteiro, não atribui horário; senão, se informou hora sem data, define hoje ou amanhã.
  if (all_day) {
    due_time = null;
    minutes = null;
    if (!due_date && end_date) due_date = ymd(now);
  } else if (due_time && !due_date) {
    if (disseHoje) {
      due_date = ymd(now);
    } else {
      const [hh, mm] = due_time.split(':').map(Number);
      const alvoHoje = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hh, mm, 0);
      due_date = alvoHoje.getTime() + 5 * 60000 >= now.getTime() ? ymd(now) : ymd(addDays(now, 1));
    }
  }

  const title = t
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[,.;:-]\s*/, '')
    .replace(/\s+[,.;:-]$/, '')
    .replace(/\s+(?:às|as|no|na|em|para|pra)$/i, '')
    .trim();
  return {
    title: title || (ehBloqueio ? 'Agenda reservada' : input.trim()),
    due_date,
    end_date,
    all_day,
    due_time,
    minutes,
    kind,
    ambiguo,
    motivo_ambiguidade,
  };
}
