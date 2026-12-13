import { useEffect, useState } from 'react';
import { lerLeitura } from '../leitura';

// Introdução suave ao abrir o Dito: "Dito e feito." -> logo + "Pensou. Falou. Feito." -> entra no app.
export function IntroDito() {
  const [fase, setFase] = useState<'frase' | 'logo' | 'saindo' | 'fim'>(() => {
    if (typeof window === 'undefined') return 'fim';
    if (lerLeitura().movimento === 'reduzido') return 'fim';
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return 'fim';
    return 'frase';
  });
  const [palavras, setPalavras] = useState(0);

  useEffect(() => {
    if (fase === 'fim') return;
    const t1 = setTimeout(() => setFase('logo'), 1250);
    const t2 = setTimeout(() => setPalavras(1), 1550);
    const t3 = setTimeout(() => setPalavras(2), 2050);
    const t4 = setTimeout(() => setPalavras(3), 2550);
    const t5 = setTimeout(() => setFase('saindo'), 3350);
    const t6 = setTimeout(() => setFase('fim'), 3800);
    return () => { clearTimeout(t1); clearTimeout(t2); clearTimeout(t3); clearTimeout(t4); clearTimeout(t5); clearTimeout(t6); };
  }, []);

  if (fase === 'fim') return null;

  return (
    <div className={`intro-dito ${fase === 'saindo' ? 'saindo' : ''}`} role="presentation" aria-hidden="true">
      {fase === 'frase' && (
        <div className="intro-frase">Dito e feito.</div>
      )}
      {fase !== 'frase' && (
        <div className="intro-marca">
          <img className="logo-claro intro-logo" src="/logo-claro.png" alt="Dito" />
          <img className="logo-escuro intro-logo" src="/logo-escuro.png" alt="Dito" />
          <div className="intro-palavras">
            <span className={palavras >= 1 ? 'on' : ''}>Pensou.</span>
            <span className={palavras >= 2 ? 'on' : ''}>Falou.</span>
            <span className={palavras >= 3 ? 'on' : ''}>Feito.</span>
          </div>
        </div>
      )}
      <button type="button" className="intro-pular" onClick={() => setFase('fim')}>Pular</button>
    </div>
  );
}
