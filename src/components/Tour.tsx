import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTempus } from '../store';
import { MascoteSVG, useMascote } from './Mascote';

const PASSOS = [
  { tela: 'agora', titulo: 'Agora', texto: 'Aqui fica só a próxima coisa. Se travar, o botão "Preciso de ajuda" mostra caminhos.' },
  { tela: 'hoje', titulo: 'Hoje', texto: 'O plano do dia em 3 partes, sempre na mesma ordem: Próximo, Lista e Agenda.' },
  { tela: 'tarefas', titulo: 'Tarefas', texto: 'Tudo o que você anotou, em listas. Toque numa tarefa para editar.' },
  { tela: 'ia', titulo: 'Assistente', texto: 'A IA planeja, destrava e conversa com você. Ela só sugere: quem decide é você.' },
  { tela: 'agora', titulo: 'Anotar e buscar', texto: 'O botão "+ Anotar" e o microfone ficam sempre no canto. Para achar qualquer coisa, use a lupa ou ⌘K.' },
];
export const abrirTour = () => { localStorage.removeItem('tempus.tour'); window.dispatchEvent(new Event('tempus-tour')); };

// Tour de 30 segundos na primeira vez: mostra as telas principais, uma por vez.
export function Tour({ go }: { go: (s: string) => void }) {
  const { session } = useTempus();
  const { mascote } = useMascote();
  const [i, setI] = useState<number | null>(() => (localStorage.getItem('tempus.tour') === '1' ? null : 0));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { const on = () => { setI(0); go('agora'); }; window.addEventListener('tempus-tour', on); return () => window.removeEventListener('tempus-tour', on); }, []);
  if (i === null || !session) return null;
  const p = PASSOS[i];
  const fim = () => { localStorage.setItem('tempus.tour', '1'); setI(null); go('agora'); };
  const ir = (n: number) => { if (n >= PASSOS.length) return fim(); setI(n); go(PASSOS[n].tela); };
  return createPortal(
    <div className="tour" role="dialog" aria-label="Conhecendo o Tempus">
      <div className="row" style={{ gap: 10, alignItems: 'flex-start' }}>
        {mascote !== 'nenhum' && <MascoteSVG id={mascote} size={52} />}
        <div className="grow col" style={{ gap: 6 }}>
          <div className="small muted">{i + 1} de {PASSOS.length}</div>
          <b style={{ fontSize: 19 }}>{p.titulo}</b>
          <div>{p.texto}</div>
        </div>
      </div>
      <div className="row" style={{ gap: 8, justifyContent: 'flex-end' }}>
        <button className="btn link" onClick={fim}>Pular</button>
        {i > 0 && <button className="btn ghost" onClick={() => ir(i - 1)}>Voltar</button>}
        <button className="btn primary" onClick={() => ir(i + 1)}>{i + 1 === PASSOS.length ? 'Começar' : 'Próximo'}</button>
      </div>
    </div>,
    document.body,
  );
}
