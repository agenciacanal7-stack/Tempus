import { addDays, ymd } from './dates';
const WEEK = {
    domingo: 0, segunda: 1, 'segunda-feira': 1, terca: 2, 'terça': 2, 'terça-feira': 2, quarta: 3, 'quarta-feira': 3,
    quinta: 4, 'quinta-feira': 4, sexta: 5, 'sexta-feira': 5, sabado: 6, 'sábado': 6,
};
export function parseTask(input) {
    let t = ` ${input.trim()} `;
    let due_date = null;
    let due_time = null;
    let minutes = null;
    const now = new Date();
    let m = t.match(/\s(\d{1,3})\s?(min|minutos?)\b/i);
    if (m) {
        minutes = Number(m[1]);
        t = t.replace(m[0], ' ');
    }
    m = t.match(/\s(?:às|as|a partir das)?\s?(\d{1,2})(?:h|:)(\d{2})?\b(?:h)?/i);
    if (m) {
        const h = Number(m[1]);
        if (h < 24) {
            due_time = `${String(h).padStart(2, '0')}:${m[2] || '00'}`;
            t = t.replace(m[0], ' ');
        }
    }
    if (/\sdepois de amanh[ãa](?=\s)/i.test(t)) {
        due_date = ymd(addDays(now, 2));
        t = t.replace(/\sdepois de amanh[ãa](?=\s)/i, ' ');
    }
    else if (/\samanh[ãa](?=\s)/i.test(t)) {
        due_date = ymd(addDays(now, 1));
        t = t.replace(/\samanh[ãa](?=\s)/i, ' ');
    }
    else if (/\shoje\b/i.test(t)) {
        due_date = ymd(now);
        t = t.replace(/\shoje\b/i, ' ');
    }
    else {
        m = t.match(/\s(?:dia\s)?(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/);
        if (m) {
            let y = m[3] ? Number(m[3]) : now.getFullYear();
            if (y < 100)
                y += 2000;
            const d = new Date(y, Number(m[2]) - 1, Number(m[1]));
            if (!m[3] && d < new Date(now.getFullYear(), now.getMonth(), now.getDate()))
                d.setFullYear(y + 1);
            due_date = ymd(d);
            t = t.replace(m[0], ' ');
        }
        else {
            m = t.match(/\s(?:na|no|nesta|neste|próxima|proxima|próximo|proximo)?\s?(domingo|segunda(?:-feira)?|ter[çc]a(?:-feira)?|quarta(?:-feira)?|quinta(?:-feira)?|sexta(?:-feira)?|s[áa]bado)\b/i);
            if (m) {
                const target = WEEK[m[1].toLowerCase()];
                let diff = (target - now.getDay() + 7) % 7;
                if (diff === 0)
                    diff = 7;
                due_date = ymd(addDays(now, diff));
                t = t.replace(m[0], ' ');
            }
        }
    }
    if (due_time && !due_date)
        due_date = ymd(now);
    const title = t.replace(/\s+/g, ' ').trim().replace(/^[,.;-]\s*/, '');
    return { title: title || input.trim(), due_date, due_time, minutes };
}
