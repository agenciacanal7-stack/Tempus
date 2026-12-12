import { useEffect, useState } from 'react';

const ETAPAS = [
  { texto: 'Pensou.', ms: 2200 },
  { texto: 'Falou.', ms: 2200 },
  { texto: 'Feito.', ms: 2200 },
  { texto: 'Pensou. Falou. Feito.', ms: 30000 },
];

const CHAVE = 'tempus.sloganAnimado';
export const lerSloganAnimado = () => localStorage.getItem(CHAVE) !== '0';

export function useSloganAnimado() {
  const [ativo, setAtivo] = useState(lerSloganAnimado);
  useEffect(() => {
    const on = () => setAtivo(lerSloganAnimado());
    window.addEventListener('tempus-slogan', on);
    return () => window.removeEventListener('tempus-slogan', on);
  }, []);
  const mudar = (v: boolean) => {
    localStorage.setItem(CHAVE, v ? '1' : '0');
    window.dispatchEvent(new Event('tempus-slogan'));
  };
  return { animado: ativo, mudar };
}

// Slogan em loop suave (Pensou. -> Falou. -> Feito. -> Pensou. Falou. Feito. por 30s).
export function SloganAnimado({ tamanho = 12 }: { tamanho?: number }) {
  const { animado } = useSloganAnimado();
  const [idx, setIdx] = useState(0);

  useEffect(() => {
    if (!animado) return;
    const t = setTimeout(() => setIdx((i) => (i + 1) % ETAPAS.length), ETAPAS[idx].ms);
    return () => clearTimeout(t);
  }, [animado, idx]);

  if (!animado) {
    return (
      <div className="slogan-loop" style={{ fontSize: tamanho }} aria-label="Pensou. Falou. Feito.">
        <span>Pensou. Falou. Feito.</span>
      </div>
    );
  }

  const atual = ETAPAS[idx];
  const longo = atual.ms > 5000;
  return (
    <div className="slogan-loop" style={{ fontSize: tamanho }} aria-label="Pensou. Falou. Feito.">
      <span key={idx} className={`slogan-palavra ${longo ? 'slogan-longo' : ''}`} style={{ animationDuration: `${atual.ms}ms` }}>{atual.texto}</span>
    </div>
  );
}
