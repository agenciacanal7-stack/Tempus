import { useEffect, useState } from 'react';
import { lerLeitura } from '../leitura';
import { useTx } from '../i18n';

// Introdução suave ao abrir o Dito: frase inicial -> logo Dito + slogan -> entra no app.
export function IntroDito() {
  const { tx } = useTx();
  const [fase, setFase] = useState<'frase' | 'logo' | 'saindo' | 'fim'>(() => {
    if (typeof window === 'undefined') return 'fim';
    if (lerLeitura().movimento === 'reduzido') return 'fim';
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return 'fim';
    return 'frase';
  });
  const [palavras, setPalavras] = useState(0);

  useEffect(() => {
    if (fase === 'fim') return;
    const t1 = setTimeout(() => setFase('logo'), 1300);
    const t2 = setTimeout(() => setPalavras(1), 1900);
    const t3 = setTimeout(() => setPalavras(2), 2700);
    const t4 = setTimeout(() => setPalavras(3), 3500);
    const t5 = setTimeout(() => setFase('saindo'), 5400);
    const t6 = setTimeout(() => setFase('fim'), 6550);
    return () => { clearTimeout(t1); clearTimeout(t2); clearTimeout(t3); clearTimeout(t4); clearTimeout(t5); clearTimeout(t6); };
  }, []);

  if (fase === 'fim') return null;

  return (
    <div className={`intro-dito ${fase === 'saindo' ? 'saindo' : ''}`} role="presentation" aria-hidden="true">
      {fase === 'frase' && (
        <div className="intro-frase">{tx.introFrase}</div>
      )}
      {fase !== 'frase' && (
        <div className="intro-marca">
          <img className="logo-claro intro-logo" src="/logo-claro.png" alt="Dito" />
          <img className="logo-escuro intro-logo" src="/logo-escuro.png" alt="Dito" />
          <div className="intro-palavras">
            <span className={palavras >= 1 ? 'on' : ''}>{tx.sloganPalavras[0]}</span>
            <span className={palavras >= 2 ? 'on' : ''}>{tx.sloganPalavras[1]}</span>
            <span className={palavras >= 3 ? 'on' : ''}>{tx.sloganPalavras[2]}</span>
          </div>
        </div>
      )}
      <button type="button" className="intro-pular" onClick={() => setFase('fim')}>{tx.pular}</button>
    </div>
  );
}
