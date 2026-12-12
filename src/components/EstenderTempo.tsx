import { Ic } from './Ic';
import { useState } from 'react';
import { useTempus, type Task } from '../store';
import { estenderTimer } from './Timer';
import { toast } from './Toast';
import { fmtDuration } from '../dates';

const OPCOES = [5, 10, 15, 20, 30, 45, 60, 90];

// "Estender o tempo": escolhe quantos minutos a mais a tarefa (e o timer, se estiver rodando) vai ganhar.
export function EstenderTempo({ task, onClose }: { task: Task; onClose: () => void }) {
  const { updateTask } = useTempus();
  const [outro, setOutro] = useState('');
  const dar = async (min: number) => {
    if (!min || min < 1) return;
    await updateTask(task.id, { minutes: (task.minutes || 0) + min });
    const timer = estenderTimer(task.id, min);
    toast(`+${fmtDuration(min)} para "${task.title}"${timer ? ' (o timer também ganhou)' : ''}`);
    onClose();
  };
  return (
    <div className="overlay" onClick={onClose}>
      <div className="modal" role="dialog" aria-label="Estender o tempo" onClick={(e) => e.stopPropagation()}>
        <h2 className="h2"><Ic e="⏱️" /> Estender o tempo</h2>
        <p className="muted" style={{ margin: 0 }}>Tudo bem precisar de mais tempo. Quanto a mais para <b>{task.title}</b>?{task.minutes ? ` Hoje está em ${fmtDuration(task.minutes)}.` : ''}</p>
        <div className="grade-opcoes">
          {OPCOES.map((m) => <button key={m} type="button" className="btn" onClick={() => dar(m)}>+{fmtDuration(m)}</button>)}
        </div>
        <form className="row" style={{ gap: 8 }} onSubmit={(e) => { e.preventDefault(); dar(Number(outro)); }}>
          <label className="col small grow">Outro valor (minutos)<input className="input" type="number" min="1" inputMode="numeric" value={outro} onChange={(e) => setOutro(e.target.value)} placeholder="Ex.: 25" /></label>
          <button className="btn primary principal" style={{ alignSelf: 'flex-end' }} disabled={!Number(outro)}>Dar mais tempo</button>
        </form>
        <button type="button" className="btn ghost" onClick={onClose}>Cancelar</button>
      </div>
    </div>
  );
}
