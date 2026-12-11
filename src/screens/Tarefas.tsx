import { useState } from 'react';
import { useTempus, openTasks } from '../store';
import { Dump } from '../components/Dump';
import { Help } from '../components/Help';
import { TaskRow } from '../components/TaskRow';
import { shortDate, today } from '../dates';

export function Tarefas() {
  const { tasks } = useTempus();
  const [list, setList] = useState<string>('Todas');
  const open = openTasks(tasks);
  const lists = ['Todas', ...Array.from(new Set(open.map((t) => t.list || 'Geral')))];
  const filtered = list === 'Todas' ? open : open.filter((t) => (t.list || 'Geral') === list);
  const inbox = filtered.filter((t) => !t.due_date);
  const dated = filtered.filter((t) => t.due_date).sort((a, b) => (a.due_date as string).localeCompare(b.due_date as string) || (a.due_time || '99').localeCompare(b.due_time || '99'));
  const groups: Record<string, typeof dated> = {};
  for (const t of dated) { const k = (t.due_date as string) < today() ? 'atrasadas' : (t.due_date as string); (groups[k] ||= []).push(t); }

  return (
    <>
      <h1 className="title">Tarefas</h1>
      <Dump />
      <div className="row" style={{ gap: 8 }}>
        {lists.map((l) => <button key={l} className={`btn ${l === list ? 'primary' : ''}`} style={{ minHeight: 40, padding: '8px 14px', borderRadius: 999 }} onClick={() => setList(l)}>{l}</button>)}
        <Help label="Como funcionam as listas?">Para pôr uma tarefa numa lista, toque nela e escreva o nome da lista. Ex.: Trabalho, Casa, Saúde.</Help>
      </div>
      <section className="card col">
        <div className="row" style={{ gap: 8 }}><h2 className="h2 grow">Caixa de entrada</h2><Help label="O que é a caixa de entrada?">Tudo o que você anotou sem data cai aqui. Toque numa tarefa para dar um dia.</Help></div>
        <div>{inbox.length ? inbox.map((t) => <TaskRow key={t.id} task={t} />) : <div className="muted">Vazia. Que paz.</div>}</div>
      </section>
      {Object.entries(groups).map(([k, ts]) => (
        <section key={k} className="card col">
          <h2 className="h2">{k === 'atrasadas' ? 'De outros dias' : shortDate(k)}</h2>
          <div>{ts.map((t) => <TaskRow key={t.id} task={t} showDate={k === 'atrasadas'} />)}</div>
        </section>
      ))}
    </>
  );
}
