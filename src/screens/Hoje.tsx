import { useTempus, todayTasks, lateTasks, doneToday, openTasks } from '../store';
import { Dump } from '../components/Dump';
import { Help } from '../components/Help';
import { TaskRow } from '../components/TaskRow';
import { Cuidados } from '../components/Cuidados';
import { toast } from '../components/Toast';
import { longDate, today, tomorrow } from '../dates';

export function Hoje() {
  const { tasks, settings, badDay, postpone, events, google } = useTempus();
  const list = todayTasks(tasks, badDay).filter((t) => !(t.tags || []).includes('cuidado'));
  const late = lateTasks(tasks);
  const done = doneToday(tasks);
  const limit = settings.daily_limit;
  const total = list.length + done.filter((t) => t.planned).length;
  const timed = [
    ...openTasks(tasks).filter((t) => t.due_date === today() && t.due_time).map((t) => ({ id: t.id, title: t.title, time: (t.due_time as string).slice(0, 5), google: false })),
    ...events.filter((e) => e.date === today()).map((e) => ({ id: e.id, title: e.title, time: e.time || 'Dia todo', google: true })),
  ].sort((a, b) => a.time.localeCompare(b.time));

  const moveExtra = async () => {
    const extra = list.filter((t) => !t.essential).slice(Math.max(0, limit - (total - list.length)));
    for (const t of extra) await postpone(t, tomorrow());
    toast(`${extra.length} ${extra.length === 1 ? 'tarefa foi' : 'tarefas foram'} para amanhã`);
  };

  return (
    <>
      <div>
        <h1 className="title">Hoje</h1>
        <div className="muted">{longDate()}</div>
      </div>
      <Dump />

      {late.length > 0 && !badDay && (
        <div className="row soft" style={{ borderRadius: 18, padding: '12px 18px' }}>
          <span className="grow" style={{ minWidth: 220 }}>{late.length === 1 ? '1 tarefa ficou para trás.' : `${late.length} tarefas ficaram para trás.`} Vamos remarcar?</span>
          <button className="btn" style={{ background: 'var(--card)' }} onClick={async () => { for (const t of late) await postpone(t, today()); toast('Trouxe para hoje'); }}>Hoje</button>
          <button className="btn" style={{ background: 'var(--card)' }} onClick={async () => { for (const t of late) await postpone(t, tomorrow()); toast('Remarcado para amanhã'); }}>Amanhã</button>
        </div>
      )}

      <div className="row" style={{ alignItems: 'flex-start', gap: 20 }}>
        <section className="card col" style={{ flex: '3 1 380px', minWidth: 0 }} aria-label="Tarefas de hoje">
          <div className="row" style={{ gap: 8 }}>
            <h2 className="h2 grow">{badDay ? 'Só o essencial' : `${list.length} para hoje`}</h2>
            <span className="small muted">Limite: {limit}</span>
            <Help label="O que é o limite do dia?">Dia cheio cansa. Quando passar do limite, o Tempus avisa e ajuda a mover o resto para amanhã. Você muda o limite em Ajustes.</Help>
          </div>
          <div className="bar"><div style={{ width: `${Math.min(100, (total / limit) * 100)}%`, background: total > limit ? 'var(--accent)' : 'var(--primary)' }} /></div>
          {total > limit && !badDay && (
            <div className="row soft" style={{ borderRadius: 14, padding: '10px 14px' }}>
              <span className="grow">Hoje passou do limite. Quer aliviar?</span>
              <button className="btn" style={{ background: 'var(--card)' }} onClick={moveExtra}>Mover o resto para amanhã</button>
            </div>
          )}
          <div>{list.length ? list.map((t) => <TaskRow key={t.id} task={t} />) : <div className="muted" style={{ padding: '8px 0' }}>Nada para hoje. Anote acima ou aproveite.</div>}</div>
        </section>

        <div className="col" style={{ flex: '2 1 280px', minWidth: 0, gap: 20 }}>
        <section className="card col" aria-label="Horários de hoje">
          <h2 className="h2">Horários</h2>
          <div className="small">{google.connected ? (google.error ? <span className="warn">Google Agenda com problema. Veja em Ajustes.</span> : <span className="ok">● Google Agenda conectado</span>) : <span className="muted">Conecte o Google Agenda em Ajustes.</span>}</div>
          {timed.length ? timed.map((t) => (
            <div key={t.id} className="row" style={{ gap: 12, flexWrap: 'nowrap' }}>
              <span className="small muted" style={{ width: 56, fontWeight: 700 }}>{t.time}</span>
              <div className={t.google ? 'grow' : 'soft grow'} style={{ borderRadius: 12, padding: '10px 12px', border: t.google ? '1px solid var(--line)' : 0 }}>{t.title}{t.google ? <span className="small muted"> · Google</span> : null}</div>
            </div>
          )) : <div className="muted">Nada com horário hoje.</div>}
        </section>
        <Cuidados />
        </div>
      </div>

      <section className="card row" aria-label="Feito hoje">
        <h2 className="h2" style={{ marginRight: 6 }}>Feito hoje</h2>
        {done.length ? done.map((t) => <span key={t.id} className="chip" style={{ fontWeight: 600 }}>{t.title}</span>) : <span className="muted">Ainda nada. Tudo bem.</span>}
      </section>
    </>
  );
}
