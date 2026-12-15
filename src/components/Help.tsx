import { useEffect, useRef, useState, type ReactNode } from 'react';

// O "?" que abre uma explicação curta: no computador basta passar o mouse; no celular, toque para abrir.
export function Help({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLSpanElement>(null);
  const temMouse = () => typeof window !== 'undefined' && window.matchMedia?.('(hover: hover)').matches;

  useEffect(() => {
    if (!open) return;
    const fora = (e: PointerEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', fora);
    return () => document.removeEventListener('pointerdown', fora);
  }, [open]);

  return (
    <span
      ref={wrapRef}
      className="help-wrap"
      onMouseEnter={() => { if (temMouse()) setOpen(true); }}
      onMouseLeave={() => { if (temMouse()) setOpen(false); }}
    >
      <button
        type="button"
        className="help"
        aria-label={label}
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        ?
      </button>
      {open && <div role="note" className="helpbox help-pop">{children}</div>}
    </span>
  );
}

// O "⋯" que abre opções extras, para a tela ficar limpa.
export function Opcoes({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="help" aria-label={label} aria-expanded={open} onClick={() => setOpen(!open)}>⋯</button>
      {open && <div role="note" className="helpbox" style={{ flexBasis: '100%' }}>{children}</div>}
    </>
  );
}
