import { useState } from 'react';
import { useTempus, openTasks, type Task } from '../store';
import { TaskRow } from '../components/TaskRow';
import { TaskEditor } from '../components/TaskEditor';
import { toast } from '../components/Toast';
import { listaVisual } from '../listas';
import { addDays, shortDate, today, ymd } from '../dates';

const DIAS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

export function Agenda() {
  const { tasks, events, google, updateTask } = useTempus();
  const open = openTasks(tasks);
  const [vista, setVistaState] = useState<string>(() => localStorage.getItem('tempus.agenda') || 'lista');
  const setVista = (v: string) => { setVistaState(v); localStorage.setItem('tempus.agenda', v); };
  const [base, setBase] = useState(() => new Date());
  const [editar, setEditar] = useState<Task | null>(null);
  const [sobre, setSobre] = useState('');
  const d0 = today();

  const mover = async (id: string, dia: string) => {
    const t = tasks.find((x) => x.id === id);
    if (!t || t.due_date === dia) return;
    await updateTask(id, { due_date: dia });
    toast(`Movida para ${shortDate(dia).toLowerCase()}`, { label: 'Desfazer', run: () => updateTask(id, { due_date: t.due_date }) });
  };
  const alvo = (dia: string) => ({
    onDragOver: (e: React.DragEvent) => { e.preventDefault(); setSobre(dia); },
    onDragLeave: () => setSobre(''),
    onDrop: (e: React.DragEvent) => { e.preventDefault(); setSobre(''); const id = e.dataTransfer.getData('text/tempus'); if (id) mover(id, dia); },
  });
  const Chip = ({ t }: { t: Task }) => (
    <button type="button" className="chip-tarefa" draggable onDragStart={(e) => e.dataTransfer.setData('text/tempus', t.id)} onClick={() => setEditar(t)} style={{ borderLeftColor: listaVisual(t.list).cor }} title="Arraste para outro dia ou toque para editar">
      {t.due_time ? <b>{t.due_time.slice(0, 5)} </b> : null}{t.title}
    </button>
  );
  const doDia = (d: string) => open.filter((t) => t.due_date === d).sort((a, b) => (a.due_time || '99').localeCompare(b.due_time || '99'));
  const evDia = (d: string) => events.filter((e) => e.date === d);

  // Semana começando no domingo da data base; mês com semanas completas.
  const inicioSemana = addDays(base, -base.getDay());
  const semana = Array.from({ length: 7 }, (_, i) => ymd(addDays(inicioSemana, i)));
  const primeiro = new Date(base.getFullYear(), base.getMonth(), 1);
  const inicioMes = addDays(primeiro, -primeiro.getDay());
  const mes = Array.from({ length: 42 }, (_, i) => addDays(inicioMes, i));
  const nomeMes = base.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
  const passo = (n: number) => { const d = new Date(base); if (vista === 'mes') d.setMonth(d.getMonth() + n); else d.setDate(d.getDate() + 7 * n); setBase(d); };

  return (
    <>
      <div>
        <h1 className="title">Agenda</h1>
        <div className="muted">{google.connected ? 'Com os eventos do seu Google Agenda.' : 'Conecte o Google Agenda em Ajustes para ver seus eventos aqui.'} {vista !== 'lista' && 'Arraste uma tarefa para mudar o dia.'}</div>
      </div>
      <div className="row" style={{ gap: 8 }}>
        <div className="segmentos">{[['lista', 'Próximos dias'], ['semana', 'Semana'], ['mes', 'Mês']].map(([v, n]) => <button key={v} type="button" className={vista === v ? 'on' : ''} onClick={() => setVista(v)}>{n}</button>)}</div>
        {vista !== 'lista' && (
          <div className="row" style={{ gap: 4, marginLeft: 'auto' }}>
            <button className="btn ghost" onClick={() => passo(-1)} aria-label="Anterior">‹</button>
            <button className="btn ghost" onClick={() => setBase(new Date())}>Hoje</button>
            <button className="btn ghost" onClick={() => passo(1)} aria-label="Próximo">›</button>
            <b style={{ textTransform: 'capitalize', minWidth: 140, textAlign: 'center' }}>{vista === 'mes' ? nomeMes : `${shortDate(semana[0])} – ${shortDate(semana[6])}`}</b>
          </div>
        )}
      </div>

      {vista === 'lista' && (
        <div className="grid3">
          {Array.from({ length: 7 }, (_, i) => ymd(addDays(new Date(), i))).map((d) => {
            const ts = doDia(d);
            return (
              <section key={d} className="card col" style={{ gap: 4 }}>
                <h2 className="h2">{shortDate(d)}</h2>
                {evDia(d).map((e) => (
                  <div key={e.id} className="row small" style={{ gap: 8, padding: '6px 0' }}>
                    <span className="muted" style={{ width: 52, fontWeight: 700 }}>{e.time || 'Dia'}</span>
                    <span className="grow">{e.title}</span>
                  </div>
                ))}
                {ts.map((t) => <TaskRow key={t.id} task={t} />)}
                {!ts.length && !evDia(d).length && <div className="muted small">Livre</div>}
              </section>
            );
          })}
        </div>
      )}

      {vista === 'semana' && (
        <div className="semana">
          {semana.map((d, i) => (
            <section key={d} className={`semana-dia ${d === d0 ? 'hoje' : ''} ${sobre === d ? 'sobre' : ''}`} {...alvo(d)}>
              <div className="semana-topo"><span className="small muted">{DIAS[i]}</span><b>{Number(d.slice(8))}</b></div>
              {evDia(d).map((e) => <div key={e.id} className="chip-evento">{e.time ? <b>{e.time} </b> : null}{e.title}</div>)}
              {doDia(d).map((t) => <Chip key={t.id} t={t} />)}
            </section>
          ))}
        </div>
      )}

      {vista === 'mes' && (
        <div className="mes">
          {DIAS.map((n) => <div key={n} className="mes-cab small muted">{n}</div>)}
          {mes.map((dt) => {
            const d = ymd(dt);
            const fora = dt.getMonth() !== base.getMonth();
            const ts = doDia(d);
            const ev = evDia(d);
            return (
              <div key={d} className={`mes-dia ${fora ? 'fora' : ''} ${d === d0 ? 'hoje' : ''} ${sobre === d ? 'sobre' : ''}`} {...alvo(d)}>
                <span className="mes-num">{dt.getDate()}</span>
                {ev.slice(0, 2).map((e) => <div key={e.id} className="chip-evento">{e.title}</div>)}
                {ts.slice(0, 3).map((t) => <Chip key={t.id} t={t} />)}
                {ts.length + ev.length > 5 && <span className="small muted">+{ts.length + ev.length - 5}</span>}
              </div>
            );
          })}
        </div>
      )}
      {editar && <TaskEditor task={editar} onClose={() => setEditar(null)} />}
    </>
  );
}
