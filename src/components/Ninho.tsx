import { Ic, comIcone } from './Ic';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { tocarAmbiente, pararAmbiente } from '../sons';
import type { Task } from '../store';

// Modo ninho: uma tela aconchegante, com chuva ou lareira, só com o que importa agora.
export function Ninho({ tarefa, onClose }: { tarefa: Task | null; onClose: () => void }) {
  const [cena, setCena] = useState<'chuva' | 'lareira'>(() => (localStorage.getItem('tempus.ninho') as 'chuva' | 'lareira') || 'chuva');
  const [som, setSom] = useState(true);
  const [hora, setHora] = useState(() => new Date().toTimeString().slice(0, 5));
  useEffect(() => { if (som) tocarAmbiente(cena); else pararAmbiente(); localStorage.setItem('tempus.ninho', cena); }, [cena, som]);
  useEffect(() => () => pararAmbiente(), []);
  useEffect(() => { const i = setInterval(() => setHora(new Date().toTimeString().slice(0, 5)), 30000); const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); }; window.addEventListener('keydown', esc); return () => { clearInterval(i); window.removeEventListener('keydown', esc); }; }, [onClose]);
  return createPortal(
    <div className={`ninho ninho-${cena}`} role="dialog" aria-modal="true" aria-label="Modo ninho">
      {cena === 'chuva' && <div className="gotas" aria-hidden="true">{Array.from({ length: 40 }, (_, i) => <i key={i} style={{ left: `${(i * 37) % 100}%`, animationDelay: `${(i * 0.23) % 3}s`, animationDuration: `${2.2 + (i % 5) * 0.3}s` }} />)}</div>}
      {cena === 'lareira' && <div className="brilho" aria-hidden="true" />}
      <div className="ninho-centro">
        <div className="ninho-hora">{hora}</div>
        <div className="ninho-tarefa">{tarefa ? tarefa.title : 'Só estar aqui já está bom.'}</div>
        {tarefa?.first_step && <div style={{ opacity: .8 }}>Primeiro passo: {tarefa.first_step}</div>}
      </div>
      <div className="ninho-controles">
        <button className="btn ghost" onClick={() => setCena(cena === 'chuva' ? 'lareira' : 'chuva')}>{comIcone(cena === 'chuva' ? '🔥 Lareira' : '🌧️ Chuva')}</button>
        <button className="btn ghost" onClick={() => setSom(!som)}>{comIcone(som ? '🔇 Sem som' : '🔊 Com som')}</button>
        <button className="btn ghost" onClick={onClose}>✕ Sair do ninho</button>
      </div>
    </div>,
    document.body,
  );
}
