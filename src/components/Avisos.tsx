import { Children, useEffect, useRef, useState, type ReactNode } from 'react';

// Faixa de avisos: mostra só UM por vez. Cada filho decide se aparece (retorna null quando não é a hora).
export function Avisos({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [ativos, setAtivos] = useState<number[]>([]);
  const [i, setI] = useState(0);
  useEffect(() => {
    const el = ref.current; if (!el) return;
    const medir = () => {
      const lista = Array.from(el.children).map((c, k) => (c.childElementCount > 0 ? k : -1)).filter((k) => k >= 0);
      setAtivos((a) => (a.join() === lista.join() ? a : lista));
    };
    medir();
    const obs = new MutationObserver(medir);
    obs.observe(el, { childList: true, subtree: true });
    return () => obs.disconnect();
  }, []);
  const atual = ativos.length ? ativos[i % ativos.length] : -1;
  return (
    <div className="faixa-avisos" hidden={!ativos.length} aria-live="polite">
      <div ref={ref}>
        {Children.toArray(children).map((c, k) => <div key={k} className="aviso-slot" hidden={k !== atual}>{c}</div>)}
      </div>
      {ativos.length > 1 && (
        <div className="row avisos-nav">
          <span className="small muted grow">Aviso {(i % ativos.length) + 1} de {ativos.length}</span>
          <button type="button" className="btn ghost pequeno" onClick={() => setI(i + 1)}>Próximo aviso ›</button>
        </div>
      )}
    </div>
  );
}
