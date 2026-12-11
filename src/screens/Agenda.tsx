import { useTempus, openTasks } from '../store';
import { TaskRow } from '../components/TaskRow';
import { addDays, shortDate, ymd } from '../dates';

export function Agenda() {
  const { tasks } = useTempus();
  const open = openTasks(tasks);
  const days = Array.from({ length: 7 }, (_, i) => ymd(addDays(new Date(), i)));
  return (
    <>
      <div>
        <h1 className="title">Agenda</h1>
        <div className="muted">Os próximos 7 dias. O Google Agenda entra aqui na versão 2.</div>
      </div>
      <div className="grid3">
        {days.map((d) => {
          const ts = open.filter((t) => t.due_date === d).sort((a, b) => (a.due_time || '99').localeCompare(b.due_time || '99'));
          return (
            <section key={d} className="card col" style={{ gap: 4 }}>
              <h2 className="h2">{shortDate(d)}</h2>
              {ts.length ? ts.map((t) => <TaskRow key={t.id} task={t} />) : <div className="muted small">Livre</div>}
            </section>
          );
        })}
      </div>
    </>
  );
}
