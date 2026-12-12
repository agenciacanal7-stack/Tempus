import { Ic } from './Ic';
import { useEffect, useRef, useState } from 'react';

const HORAS = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0'));
const MINUTOS = Array.from({ length: 12 }, (_, i) => String(i * 5).padStart(2, '0'));

// Escolher hora sem digitar: toca na hora, depois no minuto. Sempre 24 h.
export function HoraPicker({ value, onChange, vazio = 'Sem hora', limpar = true, rotulo = 'Hora' }: { value: string; onChange: (v: string) => void; vazio?: string; limpar?: boolean; rotulo?: string }) {
  const [aberto, setAberto] = useState(false);
  const [h, m] = value ? value.slice(0, 5).split(':') : ['', ''];
  const [hora, setHora] = useState(h);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { if (aberto) setHora(h); }, [aberto]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!aberto) return;
    const fora = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) setAberto(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); setAberto(false); } };
    document.addEventListener('pointerdown', fora); document.addEventListener('keydown', esc, true);
    return () => { document.removeEventListener('pointerdown', fora); document.removeEventListener('keydown', esc, true); };
  }, [aberto]);
  const minutos = m && !MINUTOS.includes(m) ? [...MINUTOS, m].sort() : MINUTOS;
  return (
    <div className="hora-picker" ref={ref}>
      <button type="button" className={`input hora-botao ${value ? '' : 'vazio'}`} aria-label={`${rotulo}: ${value ? value.slice(0, 5) : vazio}`} aria-expanded={aberto} onClick={() => setAberto(!aberto)}>
        <Ic e="🕒" /> {value ? value.slice(0, 5) : vazio}
      </button>
      {aberto && (
        <div className="hora-pop" role="dialog" aria-label={`Escolher ${rotulo.toLowerCase()}`}>
          <div className="small muted">1. Hora</div>
          <div className="hora-grade">
            {HORAS.map((x) => <button key={x} type="button" className={hora === x ? 'on' : ''} onClick={() => { setHora(x); if (m) onChange(`${x}:${m}`); else onChange(`${x}:00`); }}>{x}</button>)}
          </div>
          <div className="small muted">2. Minuto</div>
          <div className="hora-grade minutos">
            {minutos.map((x) => <button key={x} type="button" disabled={!hora} className={m === x && hora === h ? 'on' : ''} onClick={() => { onChange(`${hora}:${x}`); setAberto(false); }}>:{x}</button>)}
          </div>
          <div className="row" style={{ gap: 8 }}>
            {limpar && value && <button type="button" className="btn link" onClick={() => { onChange(''); setAberto(false); }}>Tirar a hora</button>}
            <div className="grow" />
            <button type="button" className="btn ghost pequeno" onClick={() => setAberto(false)}>Pronto</button>
          </div>
        </div>
      )}
    </div>
  );
}

// Vários horários (remédios, refeições): cada um vira um chip com o seletor.
export function HorariosPicker({ value, onChange, novo = '12:00' }: { value: string[]; onChange: (v: string[]) => void; novo?: string }) {
  const ord = (xs: string[]) => [...new Set(xs.filter(Boolean))].sort();
  return (
    <div className="row horarios" style={{ gap: 6 }}>
      {value.map((h, i) => (
        <span key={`${h}-${i}`} className="horario-chip">
          <HoraPicker value={h} limpar={false} onChange={(v) => onChange(ord(value.map((x, k) => (k === i ? v : x))))} />
          <button type="button" className="horario-tirar" aria-label={`Tirar ${h}`} onClick={() => onChange(value.filter((_, k) => k !== i))}>×</button>
        </span>
      ))}
      <button type="button" className="tag add" onClick={() => onChange(ord([...value, novo]))}>+ horário</button>
    </div>
  );
}
