import { useEffect, useRef, useState } from 'react';
import { useTempus, type Task } from '../store';
import { TaskEditor } from './TaskEditor';
import { toast } from './Toast';
import { fmtDuration, shortDate } from '../dates';

export function TaskRow({ task, showDate = false }: { task: Task; showDate?: boolean }) {
  const { completeTask, reopenTask } = useTempus();
  const [edit, setEdit] = useState(false);
  const done = Boolean(task.done_at);
  const meta = [
    showDate && task.due_date ? shortDate(task.due_date) : null,
    task.due_time ? task.due_time.slice(0, 5) : null,
    task.minutes ? fmtDuration(task.minutes) : null,
    task.list && task.list !== 'Geral' ? task.list : null,
    task.essential ? 'Essencial' : null,
    task.repeat ? '↻' : null,
    task.source === 'ia' ? '✦ pela IA' : null,
  ].filter(Boolean).join(' · ');
  return (
    <div className="task">
      <button
        type="button"
        className={`check ${done ? 'done' : ''}`}
        aria-label={done ? 'Desmarcar' : 'Marcar como feita'}
        onClick={async () => {
          if (done) return reopenTask(task);
          const pts = await completeTask(task);
          toast(`Boa! +${pts} XP`);
        }}
      />
      <button type="button" onClick={() => setEdit(true)} style={{ all: 'unset', cursor: 'pointer', flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 17, fontWeight: 700, textDecoration: done ? 'line-through' : 'none', opacity: done ? 0.6 : 1 }}>{task.title}</div>
        {meta && <div className="small muted">{meta}</div>}
      </button>
      <MenuTarefa task={task} onEdit={() => setEdit(true)} />
      {edit && <TaskEditor task={task} onClose={() => setEdit(false)} />}
    </div>
  );
}

// Menu "⋯" de cada tarefa: Editar, Arquivar, Não farei, Apagar.
export function MenuTarefa({ task, onEdit }: { task: Task; onEdit: () => void }) {
  const { setStatus, deleteTask, addTask } = useTempus();
  const [aberto, setAberto] = useState(false);
  const [confirmar, setConfirmar] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!aberto) { setConfirmar(false); return; }
    const fora = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) setAberto(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setAberto(false); };
    document.addEventListener('pointerdown', fora); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', fora); document.removeEventListener('keydown', esc); };
  }, [aberto]);

  const guardar = async (status: 'arquivada' | 'nao_farei') => {
    setAberto(false);
    await setStatus(task, status);
    toast(status === 'arquivada' ? 'Arquivada. Está em Tarefas › Guardadas.' : 'Tudo bem não fazer. Tirei da lista.', { label: 'Desfazer', run: () => setStatus(task, null) });
  };
  const apagar = async () => {
    if (!confirmar) { setConfirmar(true); return; }
    setAberto(false);
    await deleteTask(task.id);
    const { id: _id, created_at: _c, gcal_event_id: _g, ...resto } = task;
    toast('Tarefa apagada.', { label: 'Desfazer', run: () => { addTask(task.title, { ...resto, gcal_event_id: null }); } });
  };

  return (
    <div className="menu-tarefa" ref={ref}>
      <button type="button" className="mais" aria-label="Mais opções" aria-expanded={aberto} onClick={() => setAberto(!aberto)}>⋯</button>
      {aberto && (
        <div className="menu" role="menu">
          <button type="button" role="menuitem" onClick={() => { setAberto(false); onEdit(); }}>✏️ Editar</button>
          <button type="button" role="menuitem" onClick={() => guardar('arquivada')}>🗂️ Arquivar</button>
          <button type="button" role="menuitem" onClick={() => guardar('nao_farei')}>🙅 Não farei</button>
          <button type="button" role="menuitem" className={confirmar ? 'perigo' : ''} onClick={apagar}>🗑️ {confirmar ? 'Toque de novo para apagar' : 'Apagar'}</button>
        </div>
      )}
    </div>
  );
}
