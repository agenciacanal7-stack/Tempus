import { useState } from 'react';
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
      {edit && <TaskEditor task={task} onClose={() => setEdit(false)} />}
    </div>
  );
}
