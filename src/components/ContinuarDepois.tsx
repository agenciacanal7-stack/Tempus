import { useState } from 'react';
import { createPortal } from 'react-dom';
import { useTempus, type Task } from '../store';
import { mexerCompartilhado, useItensCompartilhado } from '../itens';
import { itemAtualizar, itemInserir } from '../offline';
import { addDays, today, tomorrow, ymd } from '../dates';
import { toast } from './Toast';

// "Continuar depois": a tarefa não acabou, mas andou. Guarda até onde foi e quando volta.
export type Progresso = { task_id: string; pct: number; partes: { quando: string; nota: string; pct: number }[] };
export function useProgresso(id: string) {
  return useItensCompartilhado<Progresso>('progresso').find((x) => x.dados.task_id === id) || null;
}

export function ContinuarDepois({ task, onClose, onFeito }: { task: Task; onClose: () => void; onFeito?: () => void }) {
  const { updateTask, addXp } = useTempus();
  const prog = useProgresso(task.id);
  const antes = prog?.dados.pct || 0;
  const [pct, setPct] = useState(Math.min(90, Math.max(antes + 25, 25)));
  const [nota, setNota] = useState('');
  const [quando, setQuando] = useState<'hoje' | 'amanha' | 'semana' | 'dia'>('amanha');
  const [dia, setDia] = useState(ymd(addDays(new Date(), 2)));
  const [subs, setSubs] = useState((task.subtasks || []).map((s) => s.done));
  const salvar = async () => {
    const data = quando === 'hoje' ? today() : quando === 'amanha' ? tomorrow() : quando === 'semana' ? ymd(addDays(new Date(), 7 - new Date().getDay() + 1)) : dia;
    const parte = { quando: new Date().toISOString(), nota: nota.trim(), pct };
    const dados: Progresso = { task_id: task.id, pct, partes: [...(prog?.dados.partes || []), parte] };
    if (prog) {
      mexerCompartilhado<Progresso>('progresso', (xs) => xs.map((x) => (x.id === prog.id ? { ...x, dados } : x)));
      await itemAtualizar(null, 'progresso', prog.id, dados);
    } else {
      const criado = await itemInserir<Progresso>(null, 'progresso', dados);
      mexerCompartilhado<Progresso>('progresso', (xs) => [...xs.filter((x) => x.id !== criado.id), criado]);
    }
    const resto = task.minutes ? Math.max(5, Math.round((task.minutes * (100 - pct)) / Math.max(1, 100 - antes) / 5) * 5) : null;
    await updateTask(task.id, {
      due_date: data, due_time: quando === 'hoje' ? task.due_time : null, minutes: resto ?? task.minutes,
      first_step: nota.trim() ? `Continuar de: ${nota.trim()}` : task.first_step,
      subtasks: (task.subtasks || []).map((s, i) => ({ ...s, done: subs[i] })),
    });
    await addXp(5, 'Avançou uma parte');
    toast(`◐ ${pct}% feito. Continua ${quando === 'hoje' ? 'mais tarde' : quando === 'amanha' ? 'amanhã' : 'depois'}. +5 XP`);
    onFeito?.();
    onClose();
  };
  return createPortal(
    <div className="overlay" onClick={onClose}>
      <div className="modal" role="dialog" aria-label="Continuar depois" onClick={(e) => e.stopPropagation()}>
        <h2 className="h2">◐ Continuar depois</h2>
        <div className="muted">Não acabou, mas andou. Isso conta! <b>{task.title}</b></div>
        <b className="small">Quanto já foi feito?</b>
        <div className="segmentos">{[25, 50, 75, 90].map((p) => <button key={p} type="button" className={pct === p ? 'on' : ''} disabled={p <= antes} onClick={() => setPct(p)}>{p === 90 ? 'Quase tudo' : `${p}%`}</button>)}</div>
        {(task.subtasks || []).length > 0 && (
          <ul className="task-subs">{(task.subtasks || []).map((s, i) => <li key={i} className={subs[i] ? 'feito' : ''}><button type="button" onClick={() => setSubs(subs.map((x, k) => (k === i ? !x : x)))}><span className={`caixinha ${subs[i] ? 'ok' : ''}`} /><span>{s.t}</span></button></li>)}</ul>
        )}
        <label className="col small">Onde você parou? (para lembrar na volta)<input className="input" value={nota} onChange={(e) => setNota(e.target.value)} placeholder="Ex.: falta revisar a parte 2" /></label>
        <b className="small">Quando continuar?</b>
        <div className="segmentos">{([['hoje', 'Mais tarde hoje'], ['amanha', 'Amanhã'], ['semana', 'Na semana que vem'], ['dia', 'Escolher dia']] as const).map(([q, n]) => <button key={q} type="button" className={quando === q ? 'on' : ''} onClick={() => setQuando(q)}>{n}</button>)}</div>
        {quando === 'dia' && <input className="input" type="date" value={dia} onChange={(e) => setDia(e.target.value)} />}
        <div className="row" style={{ gap: 8 }}>
          <button className="btn primary principal" onClick={salvar}>Guardar o progresso</button>
          <button className="btn ghost" onClick={onClose}>Cancelar</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
