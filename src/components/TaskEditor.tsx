import { useState } from 'react';
import { useTempus, PRIORIDADES, type Task, type Prioridade, type Subtarefa } from '../store';

export function TaskEditor({ task, onClose }: { task: Task; onClose: () => void }) {
  const { updateTask, deleteTask } = useTempus();
  const [f, setF] = useState({
    title: task.title, first_step: task.first_step || '', notes: task.notes || '', list: task.list || 'Geral',
    due_date: task.due_date || '', due_time: task.due_time?.slice(0, 5) || '', minutes: task.minutes ? String(task.minutes) : '', essential: task.essential,
  });
  const set = (k: string, v: string | boolean) => setF({ ...f, [k]: v });
  const [prioridade, setPrioridade] = useState<Prioridade>(task.priority || (task.essential ? 'essencial' : 'normal'));
  const [tipo, setTipo] = useState(task.kind || 'tarefa');
  const [tags, setTags] = useState((task.tags || []).join(', '));
  const [subs, setSubs] = useState<Subtarefa[]>(task.subtasks || []);
  const save = async () => {
    await updateTask(task.id, {
      title: f.title.trim() || task.title, first_step: f.first_step || null, notes: f.notes || null, list: f.list || 'Geral',
      due_date: f.due_date || null, due_time: f.due_time || null, minutes: f.minutes ? Number(f.minutes) : null,
      priority: prioridade, kind: tipo, tags: tags.split(',').map((x) => x.trim().replace(/^#/, '').toLowerCase()).filter(Boolean),
      subtasks: subs.filter((x) => x.t.trim()),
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
        <div className="col small" style={{ gap: 6 }}>Tipo
          <div className="segmentos">
            {([['tarefa', '✓ Tarefa'], ['compromisso', '📅 Agenda'], ['nota', '📝 Anotação']] as const).map(([id, nome]) => <button key={id} type="button" className={tipo === id ? 'on' : ''} onClick={() => setTipo(id)}>{nome}</button>)}
          </div>
        </div>
        <div className="col small" style={{ gap: 6 }}>Prioridade (Essencial fica visível no Dia ruim)
          <div className="segmentos prioridade">
            {PRIORIDADES.map((p) => <button key={p.id} type="button" className={prioridade === p.id ? 'on' : ''} style={{ ['--cor' as string]: p.cor }} onClick={() => setPrioridade(p.id)}>{p.nome}</button>)}
          </div>
        </div>
        <label className="col small">Tags (separe por vírgula)<input className="input" value={tags} onChange={(e) => setTags(e.target.value)} placeholder="trabalho, carisma" /></label>
        <div className="col small" style={{ gap: 6 }}>Subtarefas
          <ul className="subs">
            {subs.map((x, k) => (
              <li key={k}>
                <button type="button" className={`caixinha ${x.done ? 'ok' : ''}`} style={{ width: 18, height: 18, padding: 0 }} aria-label={x.done ? 'Desmarcar' : 'Marcar'} onClick={() => setSubs(subs.map((y, z) => (z === k ? { ...y, done: !y.done } : y)))} />
                <input value={x.t} onChange={(e) => setSubs(subs.map((y, z) => (z === k ? { ...y, t: e.target.value } : y)))} aria-label="Subtarefa" />
                <button type="button" aria-label="Tirar subtarefa" onClick={() => setSubs(subs.filter((_, z) => z !== k))}>×</button>
              </li>
            ))}
          </ul>
          <button type="button" className="tag add" style={{ alignSelf: 'flex-start' }} onClick={() => setSubs([...subs, { t: '', done: false }])}>+ subtarefa</button>
        </div>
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
