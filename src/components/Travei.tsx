import { useState } from 'react';
import { useTempus, type Task } from '../store';
import { toast } from './Toast';

const IDEIAS = [
  'Abrir o arquivo ou o site',
  'Escrever só o título',
  'Separar o material na mesa',
  'Escrever 3 tópicos soltos',
  'Mandar mensagem pedindo uma informação',
  'Fazer só por 2 minutos e parar',
];

// Empacou? Escolhe um passo de 2 minutos.
export function Travei({ task, onClose, onStart }: { task: Task | null; onClose: () => void; onStart: () => void }) {
  const { updateTask, addXp } = useTempus();
  const [custom, setCustom] = useState('');
  const pick = async (step: string) => {
    if (task) await updateTask(task.id, { first_step: step });
    await addXp(3, 'Destravei');
    toast('Só 2 minutos. Você consegue.');
    onClose();
    onStart();
  };
  return (
    <div className="overlay" onClick={onClose}>
      <div className="modal" role="dialog" aria-label="Travei" onClick={(e) => e.stopPropagation()}>
        <h2 className="h2">Tudo bem travar.</h2>
        <div className="muted">Escolha um passo bem pequeno. Só 2 minutos.</div>
        <div className="col" style={{ gap: 8 }}>
          {IDEIAS.map((i) => <button key={i} className="btn" style={{ textAlign: 'left' }} onClick={() => pick(i)}>{i}</button>)}
        </div>
        <form className="row" onSubmit={(e) => { e.preventDefault(); if (custom.trim()) pick(custom.trim()); }}>
          <input className="input grow" placeholder="Ou escreva o seu passo" value={custom} onChange={(e) => setCustom(e.target.value)} />
          <button className="btn primary">Ir</button>
        </form>
        <button className="btn link" onClick={onClose}>Fechar</button>
      </div>
    </div>
  );
}
