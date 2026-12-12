import { useEffect, useState } from 'react';

const PALAVRAS = ['Pensou.', 'Falou.', 'Feito.'];

// Slogan em loop suave (uma palavra por vez), respeitando "menos movimento".
export function SloganAnimado({ tamanho = 12 }: { tamanho?: number }) {
  const [idx, setIdx] = useState(0);

  useEffect(() => {
    const id = setInterval(() => setIdx((i) => (i + 1) % PALAVRAS.length), 2400);
    return () => clearInterval(id);
  }, []);

  return (
    <div className="slogan-loop" style={{ fontSize: tamanho }} aria-label="Pensou. Falou. Feito.">
      <span key={idx} className="slogan-palavra">{PALAVRAS[idx]}</span>
      <span className="slogan-estatico">Pensou. Falou. Feito.</span>
    </div>
  );
}
