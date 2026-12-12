import { Ic, comIcone } from './Ic';
import { useEffect, useState } from 'react';
import { useTempus, type Task } from '../store';
import { TimerTarefa } from './Timer';
import { toast } from './Toast';
import { ContinuarDepois } from './ContinuarDepois';

// Tela cheia com uma tarefa só: o título, o primeiro passo e três botões grandes.
export function UmaPorVez({ fila, onFechar, piloto = false }: { fila: Task[]; onFechar: () => void; piloto?: boolean }) {
  const [bora, setBora] = useState(!piloto);
  const { completeTask, reopenTask } = useTempus();
  const [pular, setPular] = useState<string[]>([]);
  const [cont, setCont] = useState(false);
  const t = fila.find((x) => !pular.includes(x.id)) || null;
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onFechar(); };
    window.addEventListener('keydown', esc);
    document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', esc); document.body.style.overflow = ''; };
  }, [onFechar]);
  return (
    <div className="uma-vez" role="dialog" aria-modal="true" aria-label="Uma tarefa por vez">
      <button className="btn ghost uma-vez-sair" onClick={onFechar}>✕ Sair</button>
      {piloto && !bora && t ? (
        <div className="uma-vez-centro">
          <div className="label">Piloto automático</div>
          <p className="muted" style={{ fontSize: 18 }}>Eu escolho a próxima. Você só aperta.</p>
          <button className="btn big primary" style={{ fontSize: 28, padding: '22px 56px', borderRadius: 999 }} onClick={() => setBora(true)}>Bora</button>
        </div>
      ) : t ? (
        <div className="uma-vez-centro">
          <div className="label">Só isso agora</div>
          <h1>{t.title}</h1>
          {t.first_step && <p className="muted">Primeiro passo: {t.first_step}</p>}
          {(t.subtasks || []).length > 0 && <p className="muted">{(t.subtasks || []).filter((s) => !s.done).length} passinhos dentro dela</p>}
          <TimerTarefa task={t} onFim={() => toast('O tempo acabou. Como foi?')} />
          <div className="row" style={{ justifyContent: 'center', gap: 12 }}>
            <button className="btn big primary" onClick={async () => { const p = await completeTask(t); toast(`Feito! +${p} XP`, { label: 'Desfazer', run: () => reopenTask(t) }); if (piloto) setBora(false); }}>✓ Feito</button>
            <button className="btn big" onClick={() => setCont(true)}>◐ Continuar depois</button>
            <button className="btn big ghost" onClick={() => { setPular([...pular, t.id]); if (piloto) setBora(false); }}>↷ Depois</button>
          </div>
          <div>
            {cont && <ContinuarDepois task={t} onClose={() => setCont(false)} onFeito={() => { setPular((p) => [...p, t.id]); if (piloto) setBora(false); }} />}
          </div>
        </div>
      ) : (
        <div className="uma-vez-centro">
          <h1>Tudo feito por agora. <Ic e="🌿" /></h1>
          <p className="muted">Respira. Você merece uma pausa.</p>
          <button className="btn big primary" onClick={onFechar}>Voltar</button>
        </div>
      )}
    </div>
  );
}
