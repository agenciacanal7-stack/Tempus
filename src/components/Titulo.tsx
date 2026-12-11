import type { ReactNode } from 'react';
import { tela, GRUPO_INFO } from '../navegacao';
import { Icon } from './Icon';

// Cabeçalho de cada tela: ícone na cor do assunto, nome e uma frase dizendo para que serve.
export function Titulo({ id, extra, acoes }: { id: string; extra?: ReactNode; acoes?: ReactNode }) {
  const t = tela(id);
  if (!t) return null;
  const g = GRUPO_INFO[t.grupo];
  return (
    <header className="titulo-tela">
      <span className="titulo-icone" style={{ background: g.cor }}><Icon name={id} size={22} color="#fff" /></span>
      <div className="grow" style={{ minWidth: 0 }}>
        <h1 className="title">{t.name}</h1>
        <div className="muted">{extra ?? t.frase}</div>
      </div>
      {acoes}
    </header>
  );
}
