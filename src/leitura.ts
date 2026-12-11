import { useEffect, useState } from 'react';
import '@fontsource/lexend/400.css';
import '@fontsource/lexend/700.css';
import '@fontsource/atkinson-hyperlegible/400.css';
import '@fontsource/atkinson-hyperlegible/700.css';
import '@fontsource/opendyslexic/400.css';
import '@fontsource/opendyslexic/700.css';

// Preferências de leitura deste aparelho: fonte, tamanho, espaçamento, densidade, movimento.
export type Leitura = {
  fonte: 'padrao' | 'lexend' | 'atkinson' | 'opendyslexic';
  tamanho: 'p' | 'm' | 'g' | 'gg';
  espaco: 'normal' | 'amplo';
  densidade: 'arejado' | 'normal' | 'compacto';
  movimento: 'normal' | 'reduzido';
  regua: boolean;
  contagem: boolean;
  botoes: 'suave' | 'redondo' | 'quadrado';
  tamanhoBotao: 'normal' | 'grande';
};

export const LEITURA_PADRAO: Leitura = { fonte: 'padrao', tamanho: 'm', espaco: 'normal', densidade: 'normal', movimento: 'normal', regua: false, contagem: false, botoes: 'suave', tamanhoBotao: 'normal' };

export const FONTES: { id: Leitura['fonte']; nome: string; desc: string; css: string }[] = [
  { id: 'padrao', nome: 'Nunito', desc: 'Arredondada, a padrão do Tempus', css: 'Nunito, system-ui, sans-serif' },
  { id: 'lexend', nome: 'Lexend', desc: 'Feita para ler com menos esforço', css: 'Lexend, system-ui, sans-serif' },
  { id: 'atkinson', nome: 'Atkinson', desc: 'Letras bem diferentes entre si', css: '"Atkinson Hyperlegible", system-ui, sans-serif' },
  { id: 'opendyslexic', nome: 'OpenDyslexic', desc: 'Pensada para dislexia', css: 'OpenDyslexic, system-ui, sans-serif' },
];

const TAMANHO = { p: '15px', m: '16px', g: '18px', gg: '20px' };

export function lerLeitura(): Leitura {
  try { return { ...LEITURA_PADRAO, ...JSON.parse(localStorage.getItem('tempus.leitura') || '{}') }; } catch { return LEITURA_PADRAO; }
}

export function aplicarLeitura(l: Leitura) {
  const r = document.documentElement;
  r.style.setProperty('--fonte', FONTES.find((f) => f.id === l.fonte)?.css || FONTES[0].css);
  r.style.fontSize = TAMANHO[l.tamanho];
  r.dataset.espaco = l.espaco;
  r.dataset.densidade = l.densidade;
  r.dataset.movimento = l.movimento;
  r.dataset.regua = l.regua ? 'sim' : 'nao';
  r.dataset.botoes = l.botoes;
  r.dataset.tamanho = l.tamanhoBotao;
}

export function useLeitura() {
  const [l, setL] = useState<Leitura>(lerLeitura);
  useEffect(() => {
    const on = () => setL(lerLeitura());
    window.addEventListener('tempus-leitura', on);
    return () => window.removeEventListener('tempus-leitura', on);
  }, []);
  const mudar = (p: Partial<Leitura>) => {
    const n = { ...lerLeitura(), ...p };
    localStorage.setItem('tempus.leitura', JSON.stringify(n));
    aplicarLeitura(n);
    window.dispatchEvent(new Event('tempus-leitura'));
  };
  return { leitura: l, mudar };
}
