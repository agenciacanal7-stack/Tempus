import { useTempus, openTasks } from '../store';
import { TaskRow } from '../components/TaskRow';
import { addDays, shortDate, ymd } from '../dates';

export function Agenda() {
  const { tasks, events, google } = useTempus();
  const open = openTasks(tasks);
  const days = Array.from({ length: 7 }, (_, i) => ymd(addDays(new Date(), i)));
  return (
    <>
      <div>
        <h1 className="title">Agenda</h1>
        <div className="muted">Os próximos 7 dias. {google.connected ? 'Com os eventos do seu Google Agenda.' : 'Conecte o Google Agenda em Ajustes para ver seus eventos aqui.'}</div>
      </div>
      <div className="grid3">
        {days.map((d) => {
          const ts = open.filter((t) => t.due_date === d).sort((a, b) => (a.due_time || '99').localeCompare(b.due_time || '99'));
          return (
            <section key={d} className="card col" style={{ gap: 4 }}>
              <h2 className="h2">{shortDate(d)}</h2>
              {events.filter((e) => e.date === d).map((e) => (
                <div key={e.id} className="row small" style={{ gap: 8, padding: '6px 0' }}>
                  <span className="muted" style={{ width: 52, fontWeight: 700 }}>{e.time || 'Dia'}</span>
                  <span className="grow">{e.title}</span>
                </div>
              ))}
              {ts.map((t) => <TaskRow key={t.id} task={t} />)}
              {!ts.length && !events.some((e) => e.date === d) && <div className="muted small">Livre</div>}
            </section>
          );
        })}
      </div>
    </>
  );
}
