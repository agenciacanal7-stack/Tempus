import { useEffect, useState } from 'react';
import { useTempus, openTasks } from '../store';
import { fmtDuration, minutesUntil, shortDate, today, tomorrow } from '../dates';
import { Icon } from './Icon';
import { useAlertas, contagemAtiva } from '../alertas';

// "Faltam 42 min para: ..." Analisa todas as tarefas e eventos da agenda.
export function NextEvent() {
  const { tasks, events } = useTempus();
  const alertas = useAlertas();
  const [, setT] = useState(0);
  useEffect(() => { const id = setInterval(() => setT((x) => x + 1), 30000); return () => clearInterval(id); }, []);
  const d = today();
  const abertas = openTasks(tasks);
  const items = [
    ...abertas.filter((t) => t.due_date && t.due_time).map((t) => ({ title: t.title, date: t.due_date as string, time: (t.due_time as string).slice(0, 5) })),
    ...events.filter((e) => e.date && e.time).map((e) => ({ title: e.title, date: e.date, time: (e.time as string).slice(0, 5) })),
  ];
  const next = items
    .map((t) => ({ t, m: minutesUntil(t.date, t.time) }))
    .filter((x) => x.m >= 0 && x.m <= 7 * 1440)
    .sort((a, b) => a.m - b.m)[0];
  // Se uma contagem regressiva está no topo da tela, não repete aqui.
  if (contagemAtiva(tasks, alertas, Date.now(), events)) return null;
  if (!next) {
    const semHoraHoje = abertas.find((t) => t.due_date === d && !t.due_time);
    if (!semHoraHoje) return null;
    return (
      <div className="row proximo-pill" style={{ background: 'var(--card)', borderRadius: 999, padding: '10px 18px', alignSelf: 'flex-start', gap: 10 }}>
        <Icon name="clock" size={18} color="var(--primary)" />
        <span>Hoje na lista: <b>{semHoraHoje.title}</b></span>
      </div>
    );
  }
  const diaTxt = next.t.date === d ? '' : next.t.date === tomorrow() ? 'Amanhã, ' : `${shortDate(next.t.date)}, `;
  return (
    <div className="row proximo-pill" style={{ background: 'var(--card)', borderRadius: 999, padding: '10px 18px', alignSelf: 'flex-start', gap: 10 }}>
      <Icon name="clock" size={18} color="var(--primary)" />
      <span>Faltam <b>{fmtDuration(next.m)}</b> para: {next.t.title} ({diaTxt}{next.t.time})</span>
    </div>
  );
}
