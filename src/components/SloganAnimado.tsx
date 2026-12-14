import { useEffect, useState } from 'react';
import { useTx } from '../i18n';

const TEMPOS = [2200, 2200, 2200, 30000];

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
  const { tx } = useTx();
  const { animado } = useSloganAnimado();
  const [idx, setIdx] = useState(0);
  const completo = tx.sloganPalavras.join(' ');
  const etapas = [
    { texto: tx.sloganPalavras[0], ms: TEMPOS[0] },
    { texto: tx.sloganPalavras[1], ms: TEMPOS[1] },
    { texto: tx.sloganPalavras[2], ms: TEMPOS[2] },
    { texto: completo, ms: TEMPOS[3] },
  ];

  useEffect(() => {
    if (!animado) return;
    const t = setTimeout(() => setIdx((i) => (i + 1) % etapas.length), etapas[idx].ms);
    return () => clearTimeout(t);
  }, [animado, idx]);

  if (!animado) {
    return (
      <div className="slogan-loop" style={{ fontSize: tamanho }} aria-label={completo}>
        <span>{completo}</span>
      </div>
    );
  }

  const atual = etapas[idx];
  const longo = atual.ms > 5000;
  return (
    <div className="slogan-loop" style={{ fontSize: tamanho }} aria-label={completo}>
      <span key={`${idx}-${completo}`} className={`slogan-palavra ${longo ? 'slogan-longo' : ''}`} style={{ animationDuration: `${atual.ms}ms` }}>{atual.texto}</span>
    </div>
  );
}
