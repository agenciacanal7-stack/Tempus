import type { ReactElement } from "react";
// Tela vazia acolhedora: uma ilustração simples e uma frase gentil.
const DESENHOS: Record<string, ReactElement> = {
  folha: <path d="M20 44c0-14 10-24 26-26-1 16-11 26-26 26zM20 44l12-12" />,
  sol: <><circle cx="32" cy="32" r="9" /><path d="M32 12v5M32 47v5M12 32h5M47 32h5M18 18l3.5 3.5M42.5 42.5L46 46M18 46l3.5-3.5M42.5 21.5L46 18" /></>,
  lua: <path d="M40 14a18 18 0 1 0 10 28A15 15 0 0 1 40 14z" />,
  xicara: <><path d="M16 26h26v8a13 13 0 0 1-26 0z" /><path d="M42 29h4a5 5 0 0 1 0 10h-5M24 14c0 3 3 3 3 6M32 14c0 3 3 3 3 6" /></>,
};

export function Vazio({ desenho = 'folha', titulo, texto }: { desenho?: keyof typeof DESENHOS | string; titulo: string; texto?: string }) {
  return (
    <div className="vazio">
      <svg width="64" height="64" viewBox="0 0 64 64" fill="none" stroke="var(--primary)" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{DESENHOS[desenho] || DESENHOS.folha}</svg>
      <div className="vazio-titulo">{titulo}</div>
      {texto && <div className="small muted">{texto}</div>}
    </div>
  );
}
