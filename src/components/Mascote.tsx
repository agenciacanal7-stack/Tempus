import { useEffect, useState } from 'react';

// Mascotes do Tempus. Simples, calmos, sem piscar. Escolha em Ajustes › Personalizar.
export type MascoteId = 'tico' | 'brota' | 'lume' | 'polvo' | 'nenhum';
export const MASCOTES: { id: MascoteId; nome: string; desc: string }[] = [
  { id: 'tico', nome: 'Tico', desc: 'Uma ampulheta tranquila' },
  { id: 'brota', nome: 'Brota', desc: 'Uma plantinha que cresce com você' },
  { id: 'lume', nome: 'Lume', desc: 'Um vaga-lume que ilumina o caminho' },
  { id: 'polvo', nome: 'Polvo Pó', desc: 'Faz várias coisas, uma de cada vez' },
  { id: 'nenhum', nome: 'Sem mascote', desc: 'Tela mais limpa' },
];
export const lerMascote = (): MascoteId => (localStorage.getItem('tempus.mascote') as MascoteId) || 'brota';
export function useMascote() {
  const [m, setM] = useState<MascoteId>(lerMascote);
  useEffect(() => { const on = () => setM(lerMascote()); window.addEventListener('tempus-mascote', on); return () => window.removeEventListener('tempus-mascote', on); }, []);
  const mudar = (n: MascoteId) => { localStorage.setItem('tempus.mascote', n); window.dispatchEvent(new Event('tempus-mascote')); };
  return { mascote: m, mudar };
}

const olhos = (y: number) => <><circle cx="26" cy={y} r="2.4" fill="#2C3430" /><circle cx="38" cy={y} r="2.4" fill="#2C3430" /><path d={`M28 ${y + 6}q4 3 8 0`} stroke="#2C3430" strokeWidth="2" fill="none" strokeLinecap="round" /></>;

export function MascoteSVG({ id, size = 64 }: { id: MascoteId; size?: number }) {
  if (id === 'nenhum') return null;
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      {id === 'tico' && <><path d="M18 8h28M18 56h28" stroke="#9A7B5C" strokeWidth="4" strokeLinecap="round" /><path d="M20 10c0 14 24 14 24 22S20 42 20 54h24c0-12-24-14-24-22s24-8 24-22z" fill="#F4EBDD" stroke="#9A7B5C" strokeWidth="2.5" /><path d="M26 48h12l-6-6z" fill="#E3B76A" />{olhos(24)}</>}
      {id === 'brota' && <><path d="M32 30c-2-10-10-14-16-14 0 8 6 14 16 14zM32 30c2-10 10-14 16-14 0 8-6 14-16 14z" fill="#8FB49A" /><path d="M32 30v8" stroke="#6F8F7A" strokeWidth="3" /><path d="M16 40h32l-4 18H20z" fill="#D9A066" />{olhos(46)}</>}
      {id === 'lume' && <><circle cx="32" cy="44" r="12" fill="#F2C94C" opacity=".35" /><ellipse cx="32" cy="34" rx="12" ry="14" fill="#6E8FB0" /><ellipse cx="20" cy="26" rx="8" ry="5" fill="#DCE7F2" opacity=".85" /><ellipse cx="44" cy="26" rx="8" ry="5" fill="#DCE7F2" opacity=".85" /><circle cx="32" cy="46" r="7" fill="#F7DC7A" />{olhos(32)}</>}
      {id === 'polvo' && <><path d="M14 34a18 18 0 0 1 36 0v6H14z" fill="#C79BC7" />{[16, 24, 32, 40, 48].map((x) => <path key={x} d={`M${x} 40c0 8 -4 10 -2 14`} stroke="#C79BC7" strokeWidth="5" fill="none" strokeLinecap="round" />)}{olhos(30)}</>}
    </svg>
  );
}

// Uma fala curta do mascote, ao lado do desenho.
export function MascoteFala({ texto }: { texto: string }) {
  const { mascote } = useMascote();
  if (mascote === 'nenhum') return null;
  return (
    <div className="mascote-fala">
      <MascoteSVG id={mascote} size={56} />
      <div className="balao">{texto}</div>
    </div>
  );
}
