import { Titulo } from '../components/Titulo';
import { useState } from 'react';
import { useTempus, openTasks, setAsideTasks, notesOf, type Task } from '../store';
import { Dump } from '../components/Dump';
import { Help } from '../components/Help';
import { TaskRow } from '../components/TaskRow';
import { toast } from '../components/Toast';
import { ListaArrastavel } from '../components/ListaArrastavel';
import { Vazio } from '../components/Vazio';
import { listaVisual } from '../listas';
import { addDays, shortDate, today, ymd } from '../dates';

export function Tarefas() {
  const { tasks, setStatus, deleteTask, updateTask } = useTempus();
  const guardadas = setAsideTasks(tasks);
  const notas = notesOf(tasks);
  const [list, setList] = useState<string>('Todas');
  const open = openTasks(tasks);
  const lists = ['Todas', ...Array.from(new Set(open.map((t) => t.list || 'Geral')))];
  const [filtro, setFiltroState] = useState<string>(() => localStorage.getItem('tempus.filtro') || '');
  const setFiltro = (f: string) => { const n = filtro === f ? '' : f; setFiltroState(n); localStorage.setItem('tempus.filtro', n); };
  const perto = ymd(addDays(new Date(), 3));
  const FILTROS: [string, string, (t: Task) => boolean][] = [
    ['essenciais', '⭐ Essenciais', (t) => t.priority === 'essencial' || t.essential],
    ['rapidas', '⚡ Rápidas (até 15 min)', (t) => !!t.minutes && t.minutes <= 15],
    ['prazo', '⏳ Prazo perto', (t) => !!t.due_date && t.due_date <= perto],
    ['semdata', '📥 Sem data', (t) => !t.due_date],
    ['chatas', '🗝️ Chatas', (t) => (t.tags || []).includes('chata')],
    ['esperar', '🌱 Pode esperar', (t) => t.priority === 'pode_esperar'],
  ];
  const tagsTodas = Array.from(new Set(open.flatMap((t) => t.tags || []))).filter((g) => g !== 'chata').sort();
  const fil = FILTROS.find(([id]) => id === filtro)?.[2] || (filtro.startsWith('#') ? (t: Task) => (t.tags || []).includes(filtro.slice(1)) : () => true);
  const filtered = (list === 'Todas' ? open : open.filter((t) => (t.list || 'Geral') === list)).filter(fil);
  const inbox = filtered.filter((t) => !t.due_date);
  const dated = filtered.filter((t) => t.due_date).sort((a, b) => (a.due_date as string).localeCompare(b.due_date as string) || (a.due_time || '99').localeCompare(b.due_time || '99'));
  const groups: Record<string, typeof dated> = {};
  for (const t of dated) { const k = (t.due_date as string) < today() ? 'atrasadas' : (t.due_date as string); (groups[k] ||= []).push(t); }

  return (
    <>
      <Titulo id="tarefas" />
      <div className="pills" style={{ alignItems: 'center' }}>
        {lists.map((l) => <button key={l} className={`btn ${l === list ? 'primary' : ''}`} style={{ minHeight: 40, padding: '8px 14px', borderRadius: 999 }} onClick={() => setList(l)}><span aria-hidden="true">{listaVisual(l).icone}</span> {l}</button>)}
        <Help label="Como funcionam as listas?">Para pôr uma tarefa numa lista, toque nela e escreva o nome da lista. Ex.: Trabalho, Casa, Saúde.</Help>
      </div>
      <details className="filtros" open={!!filtro}>
        <summary className="small" style={{ cursor: 'pointer', fontWeight: 700 }}>🔎 Filtros{filtro ? `: ${FILTROS.find(([id]) => id === filtro)?.[1] || filtro}` : ''}</summary>
        <div className="segmentos" style={{ marginTop: 8 }}>
          {FILTROS.map(([id, nome]) => <button key={id} type="button" className={filtro === id ? 'on' : ''} onClick={() => setFiltro(id)}>{nome}</button>)}
          {tagsTodas.map((g) => <button key={g} type="button" className={filtro === '#' + g ? 'on' : ''} onClick={() => setFiltro('#' + g)}>#{g}</button>)}
        </div>
      </details>
      <section className="card col">
        <div className="row" style={{ gap: 8 }}><h2 className="h2 grow">Caixa de entrada</h2><Help label="O que é a caixa de entrada?">Tudo o que você anotou sem data cai aqui. Toque numa tarefa para dar um dia.</Help></div>
        <ListaArrastavel chave="tarefas:inbox" tarefas={inbox} entrar={(t) => updateTask(t.id, { due_date: null, due_time: null })} vazio={<Vazio desenho="folha" titulo="Caixa vazia. Que paz." texto="Quando algo vier à cabeça, anote. Para tirar a data de uma tarefa, arraste ela para cá." />} />
      </section>
      {Object.entries(groups).map(([k, ts]) => (
        <section key={k} className="card col">
          <h2 className="h2">{k === 'atrasadas' ? 'Para revisar, sem pressa' : shortDate(k)}</h2>
          <ListaArrastavel chave={`tarefas:${k}`} tarefas={ts} showDate={k === 'atrasadas'} entrar={k === 'atrasadas' ? undefined : async (t) => { await updateTask(t.id, { due_date: k }); toast(`Movida para ${shortDate(k).toLowerCase()}`, { label: 'Desfazer', run: () => updateTask(t.id, { due_date: t.due_date }) }); }} />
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
