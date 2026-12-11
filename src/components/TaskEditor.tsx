import { useState } from 'react';
import { useTempus, type Task } from '../store';

export function TaskEditor({ task, onClose }: { task: Task; onClose: () => void }) {
  const { updateTask, deleteTask } = useTempus();
  const [f, setF] = useState({
    title: task.title, first_step: task.first_step || '', notes: task.notes || '', list: task.list || 'Geral',
    due_date: task.due_date || '', due_time: task.due_time?.slice(0, 5) || '', minutes: task.minutes ? String(task.minutes) : '', essential: task.essential,
  });
  const set = (k: string, v: string | boolean) => setF({ ...f, [k]: v });
  const save = async () => {
    await updateTask(task.id, {
      title: f.title.trim() || task.title, first_step: f.first_step || null, notes: f.notes || null, list: f.list || 'Geral',
      due_date: f.due_date || null, due_time: f.due_time || null, minutes: f.minutes ? Number(f.minutes) : null, essential: f.essential,
    });
    onClose();
  };
  return (
    <div className="overlay" onClick={onClose}>
      <div className="modal" role="dialog" aria-label="Editar tarefa" onClick={(e) => e.stopPropagation()}>
        <h2 className="h2">Editar tarefa</h2>
        <label className="col small">O que é<input className="input" value={f.title} onChange={(e) => set('title', e.target.value)} /></label>
        <label className="col small">Primeiro passo (bem pequeno)<input className="input" value={f.first_step} onChange={(e) => set('first_step', e.target.value)} placeholder="Ex.: abrir o arquivo" /></label>
        <div className="row">
          <label className="col small grow">Dia<input className="input" type="date" value={f.due_date} onChange={(e) => set('due_date', e.target.value)} /></label>
          <label className="col small grow">Hora<input className="input" type="time" value={f.due_time} onChange={(e) => set('due_time', e.target.value)} /></label>
        </div>
        <div className="row">
          <label className="col small grow">Minutos<input className="input" type="number" min="1" value={f.minutes} onChange={(e) => set('minutes', e.target.value)} /></label>
          <label className="col small grow">Lista<input className="input" value={f.list} onChange={(e) => set('list', e.target.value)} /></label>
        </div>
        <label className="row small"><input type="checkbox" checked={f.essential} onChange={(e) => set('essential', e.target.checked)} style={{ width: 22, height: 22 }} />Essencial (fica visível no Dia ruim)</label>
        <label className="col small">Notas<textarea className="input" rows={3} value={f.notes} onChange={(e) => set('notes', e.target.value)} /></label>
        <div className="row">
          <button className="btn primary" onClick={save}>Salvar</button>
          <button className="btn ghost" onClick={onClose}>Cancelar</button>
          <div className="grow" />
          <button className="btn link" onClick={async () => { await deleteTask(task.id); onClose(); }}>Apagar</button>
        </div>
      </div>
    </div>
  );
}
