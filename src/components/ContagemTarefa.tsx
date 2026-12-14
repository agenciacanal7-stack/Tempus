import { useEffect, useState } from 'react';
import { useTempus } from '../store';
import { useAlertas, contagemAtiva, relogio } from '../alertas';
import { Ic } from './Ic';

// Contagem regressiva das tarefas importantes: fica no topo de todas as telas
// a partir do tempo escolhido na tarefa ("faltam 42:10 para...").
export function ContagemTarefa() {
  const { tasks, events } = useTempus();
  const alertas = useAlertas();
  const [agora, setAgora] = useState(Date.now());
  useEffect(() => { const id = setInterval(() => setAgora(Date.now()), 1000); return () => clearInterval(id); }, []);
  const c = contagemAtiva(tasks, alertas, agora, events);
  if (!c) return null;
  const min = c.falta / 60000;
  const nivel = c.falta <= 0 ? 'agora' : min <= 10 ? 'urgente' : min <= 30 ? 'perto' : 'calmo';
  const total = c.fim - c.inicio;
  const pct = Math.min(100, Math.max(0, ((agora - c.inicio) / total) * 100));
  const hora = (c.task.due_time || '').slice(0, 5);
  return (
    <div className={`contagem-tarefa ${nivel}`} role="timer" aria-live="off" aria-label={c.falta > 0 ? `Faltam ${relogio(c.falta)} para ${c.task.title}` : `Está na hora: ${c.task.title}`}>
      <Ic e="⏱️" />
      <div className="grow col" style={{ gap: 4, minWidth: 0 }}>
        <span className="contagem-texto">
          {c.falta > 0 ? <>Faltam <b className="contagem-relogio">{relogio(c.falta)}</b> para</> : <b>Está na hora:</b>} <span className="contagem-titulo">{c.task.title}</span>{hora && <span className="muted"> ({hora})</span>}
        </span>
        <span className="contagem-barra"><span style={{ width: `${pct}%` }} /></span>
      </div>
    </div>
  );
}
