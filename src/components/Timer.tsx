import { useEffect, useState } from 'react';
import { notify } from '../notify';
import { toast } from './Toast';
import type { Task } from '../store';
import { lerItemConta, obterUidStorageConta, removerItemConta, salvarItemConta } from '../storageConta';

type Estado = { inicio: number; dur: number; pausa: number | null; gasto: number };
const chave = (id: string) => `tempus.timer.${id}`;
const ler = (id: string): Estado | null => { try { return JSON.parse(lerItemConta(chave(id)) || 'null'); } catch { return null; } };
const gravar = (id: string, e: Estado | null) => {
  if (e) salvarItemConta(chave(id), JSON.stringify(e));
  else removerItemConta(chave(id));
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('tempus-timer'));
};
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.max(0, s) % 60).padStart(2, '0')}`;

// Timer de cada tarefa: anel que esvazia em tempo real, com pausa e aviso no fim (isolado por conta — A1).
export function TimerTarefa({ task, onFim }: { task: Task; onFim: () => void }) {
  const [e, setE] = useState<Estado | null>(() => ler(task.id));
  const [, setTick] = useState(0);
  useEffect(() => {
    const sync = () => setE(ler(task.id));
    window.addEventListener('tempus-timer', sync);
    window.addEventListener('tempus-conta-mudou', sync);
    const id = setInterval(() => setTick((t) => t + 1), 1000);
    return () => {
      window.removeEventListener('tempus-timer', sync);
      window.removeEventListener('tempus-conta-mudou', sync);
      clearInterval(id);
    };
  }, [task.id]);

  const dur = (task.minutes || 25) * 60;
  const acabou = Boolean(e) && Math.round(e!.dur - (e!.gasto + (e!.pausa ? 0 : (Date.now() - e!.inicio) / 1000))) <= 0;
  useEffect(() => {
    if (!obterUidStorageConta() || !acabou || lerItemConta(`${chave(task.id)}.fim`)) return;
    salvarItemConta(`${chave(task.id)}.fim`, '1');
    notify('Tempo! ⏰', `${task.title}: terminou o tempo. Concluir ou dar mais 5 min?`, `timer-${task.id}`);
    toast(`Tempo de "${task.title}" acabou`, { label: 'Concluir', run: () => { gravar(task.id, null); onFim(); } });
  }, [acabou]);
  if (!e) {
    return (
      <button type="button" className="timer-btn" aria-label={`Começar timer de ${task.minutes || 25} min`} title={`Timer de ${task.minutes || 25} min`}
        onClick={() => { if (!obterUidStorageConta()) return; removerItemConta(`${chave(task.id)}.fim`); const n = { inicio: Date.now(), dur, pausa: null, gasto: 0 }; gravar(task.id, n); setE(n); }}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13l11-6.5z" /></svg>
      </button>
    );
  }
  const passou = e.gasto + (e.pausa ? 0 : (Date.now() - e.inicio) / 1000);
  const falta = Math.max(0, Math.round(e.dur - passou));
  const pct = Math.min(1, passou / e.dur);
  const R = 15, C = 2 * Math.PI * R;
  const pausar = () => { const n = e.pausa ? { ...e, inicio: Date.now(), pausa: null } : { ...e, gasto: passou, pausa: Date.now() }; gravar(task.id, n); setE(n); };
  const parar = () => { removerItemConta(`${chave(task.id)}.fim`); gravar(task.id, null); setE(null); };
  const mais5 = () => { removerItemConta(`${chave(task.id)}.fim`); const n = { ...e, dur: e.dur + 300 }; gravar(task.id, n); setE(n); };
  return (
    <div className={`timer ${e.pausa ? 'pausado' : ''} ${falta === 0 ? 'fim' : ''}`} role="timer" aria-label={`Faltam ${mmss(falta)}`}>
      <button type="button" className="timer-anel" onClick={pausar} aria-label={e.pausa ? 'Continuar' : 'Pausar'} title={e.pausa ? 'Continuar' : 'Pausar'}>
        <svg width="40" height="40" viewBox="0 0 40 40" aria-hidden="true">
          <circle cx="20" cy="20" r={R} fill="none" stroke="var(--line)" strokeWidth="4" />
          <circle cx="20" cy="20" r={R} fill="none" stroke="var(--primary)" strokeWidth="4" strokeLinecap="round"
            strokeDasharray={C} strokeDashoffset={C * pct} transform="rotate(-90 20 20)" style={{ transition: 'stroke-dashoffset 1s linear' }} />
        </svg>
        <span className="timer-icone">{e.pausa ? '▶' : '❚❚'}</span>
      </button>
      <span className="timer-tempo">{falta === 0 ? 'Tempo!' : mmss(falta)}</span>
      {falta === 0 ? <button type="button" className="tag add" onClick={mais5}>+5 min</button> : null}
      <button type="button" className="timer-x" onClick={parar} aria-label="Parar timer">×</button>
    </div>
  );
}

// Dá mais tempo para um timer que está rodando (ou já acabou).
export function estenderTimer(id: string, minutos: number) {
  const e = ler(id); if (!e) return false;
  removerItemConta(`${chave(id)}.fim`);
  gravar(id, { ...e, dur: e.dur + minutos * 60 });
  return true;
}
