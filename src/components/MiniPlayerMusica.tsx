import { useEffect, useState } from 'react';
import { controles, useMusica } from '../musica';
import { Ic } from './Ic';

// Mini player discreto só de música (sem vídeo): aparece fora da tela de Foco quando uma fita está tocando.
export function MiniPlayerMusica() {
  const m = useMusica();
  const [emFoco, setEmFoco] = useState(() => window.location.hash.startsWith('#foco'));

  useEffect(() => {
    const on = () => setEmFoco(window.location.hash.startsWith('#foco'));
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);

  if (!m.ativo || emFoco) return null;

  return (
    <div className="musica-mini" role="region" aria-label="Música em reprodução">
      <button type="button" className="musica-mini-info" onClick={() => { window.location.hash = 'foco'; }} title="Abrir toca-fitas">
        <Ic e="🎵" size={16} />
        <span className="musica-mini-titulo">{m.titulo || 'Tocando fita…'}</span>
      </button>
      <div className="musica-mini-controles">
        <button type="button" aria-label="Música anterior" onClick={controles.anterior}>⏮</button>
        <button type="button" className="musica-mini-play" aria-label={m.tocando ? 'Pausar' : 'Tocar'} onClick={m.tocando ? controles.pausa : controles.play}>
          {m.tocando ? '❚❚' : '▶'}
        </button>
        <button type="button" aria-label="Próxima música" onClick={controles.proxima}>⏭</button>
        <button type="button" aria-label="Parar música" onClick={controles.parar}>■</button>
      </div>
    </div>
  );
}
