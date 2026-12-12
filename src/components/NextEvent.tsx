import { useEffect, useState } from 'react';
import { useTempus, openTasks } from '../store';
import { fmtDuration, minutesUntil, today } from '../dates';
import { Icon } from './Icon';
import { useAlertas, contagemAtiva } from '../alertas';

// "Faltam 42 min para: ..." Ajuda a sentir o tempo passar.
export function NextEvent() {
  const { tasks, events } = useTempus();
  const alertas = useAlertas();
  const [, setT] = useState(0);
  useEffect(() => { const id = setInterval(() => setT((x) => x + 1), 30000); return () => clearInterval(id); }, []);
  const d = today();
  const items = [
    ...openTasks(tasks).filter((t) => t.due_date === d && t.due_time).map((t) => ({ title: t.title, time: (t.due_time as string).slice(0, 5) })),
    ...events.filter((e) => e.date === d && e.time).map((e) => ({ title: e.title, time: e.time as string })),
  ];
  const next = items
    .map((t) => ({ t, m: minutesUntil(d, t.time) }))
    .filter((x) => x.m >= 0)
    .sort((a, b) => a.m - b.m)[0];
  // Se uma contagem regressiva está no topo da tela, não repete aqui.
  if (!next || contagemAtiva(tasks, alertas)) return null;
  return (
    <div className="row proximo-pill" style={{ background: 'var(--card)', borderRadius: 999, padding: '10px 18px', alignSelf: 'flex-start', gap: 10 }}>
      <Icon name="clock" size={18} color="var(--primary)" />
      <span>Faltam <b>{fmtDuration(next.m)}</b> para: {next.t.title} ({next.t.time})</span>
    </div>
  );
}
