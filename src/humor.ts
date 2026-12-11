import { useEffect, useState } from 'react';
import { today } from './dates';

// Humor do dia: muda o fundo da tela e o jeito de falar. Guardado por dia neste aparelho.
export type Humor = 'bem' | 'ok' | 'pesado' | 'cansado';
export const HUMORES: { id: Humor; icone: string; nome: string; frase: string }[] = [
  { id: 'bem', icone: '🌤️', nome: 'Bem', frase: 'Que bom! Vamos aproveitar essa energia, uma coisa de cada vez.' },
  { id: 'ok', icone: '🌥️', nome: 'Normal', frase: 'Dia normal. Começa pelo mais simples.' },
  { id: 'cansado', icone: '🌙', nome: 'Cansado', frase: 'Pouca energia hoje. Tarefas leves primeiro, com pausas.' },
  { id: 'pesado', icone: '🌧️', nome: 'Pesado', frase: 'Dia pesado. Tudo bem. Se quiser, ative o Dia ruim e fique só com o essencial.' },
];

export function aplicarHumor(h: Humor | null) {
  if (h) document.documentElement.dataset.humor = h; else delete document.documentElement.dataset.humor;
}
export function lerHumor(): Humor | null {
  const v = localStorage.getItem('tempus.humor.' + today());
  return (HUMORES.some((x) => x.id === v) ? v : null) as Humor | null;
}
export function useHumor() {
  const [h, setH] = useState<Humor | null>(lerHumor);
  useEffect(() => { aplicarHumor(h); }, [h]);
  const mudar = (n: Humor | null) => {
    if (n) localStorage.setItem('tempus.humor.' + today(), n); else localStorage.removeItem('tempus.humor.' + today());
    setH(n);
  };
  return { humor: h, mudar, info: HUMORES.find((x) => x.id === h) || null };
}

// Energia do momento: sugere tarefas leves ou pesadas e aprende seus melhores horários.
export type Energia = 'baixa' | 'media' | 'alta';
export const ENERGIAS: { id: Energia; nome: string }[] = [{ id: 'baixa', nome: '🪫 Baixa' }, { id: 'media', nome: '🔋 Média' }, { id: 'alta', nome: '⚡ Alta' }];
export function lerEnergia(): Energia | null {
  const v = localStorage.getItem('tempus.energia.' + today());
  return (ENERGIAS.some((x) => x.id === v) ? v : null) as Energia | null;
}
export function useEnergia() {
  const [e, setE] = useState<Energia | null>(lerEnergia);
  const mudar = (n: Energia | null) => { if (n) localStorage.setItem('tempus.energia.' + today(), n); else localStorage.removeItem('tempus.energia.' + today()); setE(n); };
  return { energia: e, mudar };
}

// Modo Maré: a quantidade de tarefas acompanha a fase (cheia = mais, vazia = só o essencial).
export type Mare = 'cheia' | 'normal' | 'vazia';
export function useMare() {
  const [m, setM] = useState<Mare>(() => (localStorage.getItem('tempus.mare') as Mare) || 'normal');
  const mudar = (n: Mare) => { localStorage.setItem('tempus.mare', n); setM(n); window.dispatchEvent(new Event('tempus-mare')); };
  useEffect(() => { const on = () => setM((localStorage.getItem('tempus.mare') as Mare) || 'normal'); window.addEventListener('tempus-mare', on); return () => window.removeEventListener('tempus-mare', on); }, []);
  const limite = (base: number) => (m === 'cheia' ? base + 2 : m === 'vazia' ? Math.min(base, 2) : base);
  return { mare: m, mudar, limite };
}
