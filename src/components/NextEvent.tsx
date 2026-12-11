import { useEffect, useState } from 'react';
import { useTempus, openTasks } from '../store';
import { fmtDuration, minutesUntil, today } from '../dates';
import { Icon } from './Icon';

// "Faltam 42 min para: ..." Ajuda a sentir o tempo passar.
export function NextEvent() {
  const { tasks } = useTempus();
  const [, setT] = useState(0);
  useEffect(() => { const id = setInterval(() => setT((x) => x + 1), 30000); return () => clearInterval(id); }, []);
  const d = today();
  const next = openTasks(tasks)
    .filter((t) => t.due_date === d && t.due_time)
    .map((t) => ({ t, m: minutesUntil(d, t.due_time as string) }))
    .filter((x) => x.m >= 0)
    .sort((a, b) => a.m - b.m)[0];
  if (!next) return null;
  return (
    <div className="row" style={{ background: 'var(--card)', borderRadius: 999, padding: '10px 18px', alignSelf: 'flex-start', gap: 10 }}>
      <Icon name="clock" size={18} color="var(--primary)" />
      <span>Faltam <b>{fmtDuration(next.m)}</b> para: {next.t.title} ({next.t.due_time?.slice(0, 5)})</span>
    </div>
  );
}
