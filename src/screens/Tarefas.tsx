import { useState } from 'react';
import { useTempus, openTasks, setAsideTasks, notesOf } from '../store';
import { Dump } from '../components/Dump';
import { Help } from '../components/Help';
import { TaskRow } from '../components/TaskRow';
import { Vazio } from '../components/Vazio';
import { listaVisual } from '../listas';
import { shortDate, today } from '../dates';

export function Tarefas() {
  const { tasks, setStatus, deleteTask } = useTempus();
  const guardadas = setAsideTasks(tasks);
  const notas = notesOf(tasks);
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
      <div className="pills" style={{ alignItems: 'center' }}>
        {lists.map((l) => <button key={l} className={`btn ${l === list ? 'primary' : ''}`} style={{ minHeight: 40, padding: '8px 14px', borderRadius: 999 }} onClick={() => setList(l)}><span aria-hidden="true">{listaVisual(l).icone}</span> {l}</button>)}
        <Help label="Como funcionam as listas?">Para pôr uma tarefa numa lista, toque nela e escreva o nome da lista. Ex.: Trabalho, Casa, Saúde.</Help>
      </div>
      <section className="card col">
        <div className="row" style={{ gap: 8 }}><h2 className="h2 grow">Caixa de entrada</h2><Help label="O que é a caixa de entrada?">Tudo o que você anotou sem data cai aqui. Toque numa tarefa para dar um dia.</Help></div>
        <div>{inbox.length ? inbox.map((t) => <TaskRow key={t.id} task={t} />) : <Vazio desenho="folha" titulo="Caixa vazia. Que paz." texto="Quando algo vier à cabeça, anote ali em cima." />}</div>
      </section>
      {Object.entries(groups).map(([k, ts]) => (
        <section key={k} className="card col">
          <h2 className="h2">{k === 'atrasadas' ? 'Para revisar, sem pressa' : shortDate(k)}</h2>
          <div>{ts.map((t) => <TaskRow key={t.id} task={t} showDate={k === 'atrasadas'} />)}</div>
        </section>
      ))}
      {notas.length > 0 && (
        <section className="card col">
          <div className="row" style={{ gap: 8 }}><h2 className="h2 grow">📝 Anotações</h2><Help label="O que são anotações?">Ideias e informações que você falou ou escreveu e que não são tarefas. Ficam guardadas aqui, sem data e sem cobrança.</Help></div>
          <div>{notas.map((t) => <TaskRow key={t.id} task={t} />)}</div>
        </section>
      )}
      {guardadas.length > 0 && (
        <details className="card col guardadas">
          <summary className="h2" style={{ cursor: 'pointer' }}>Guardadas ({guardadas.length})</summary>
          <div className="muted small" style={{ margin: '6px 0 4px' }}>Tarefas que você arquivou ou decidiu não fazer. Nada se perde: dá para trazer de volta.</div>
          <div>
            {guardadas.map((t) => (
              <div key={t.id} className="task">
                <div className="grow" style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 700, opacity: 0.75 }}>{t.title}</div>
                  <div className="small muted">{t.status === 'nao_farei' ? '🙅 Não farei' : '🗂️ Arquivada'}{t.due_date ? ` · era para ${shortDate(t.due_date)}` : ''}</div>
                </div>
                <button type="button" className="btn ghost" style={{ minHeight: 40, padding: '8px 12px' }} onClick={() => setStatus(t, null)}>Voltar para a lista</button>
                <button type="button" className="btn link" onClick={() => deleteTask(t.id)} aria-label={`Apagar ${t.title}`}>Apagar</button>
              </div>
            ))}
          </div>
        </details>
      )}
    </>
  );
}
