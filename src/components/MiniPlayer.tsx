import { useEffect } from 'react';
import { Reacoes, sincronizarReacoes, reacaoDe } from './FimDoDia';
import { useAudio, pararVoz, pausarVoz, pularVoz, audioAtual } from '../ia';

// Mini player no canto: o áudio da IA continua tocando enquanto você usa o app.
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

export function MiniPlayer() {
  const a = useAudio();
  useEffect(() => { sincronizarReacoes().catch(() => {}); }, []);
  const frase = a ? `Áudio: ${a.titulo}. ${a.texto.slice(0, 60)}` : '';
  // Se já reagiu enquanto tocava, fecha sozinho um pouco depois de acabar. Se não, espera a reação.
  useEffect(() => {
    if (a?.estado !== 'fim' || !reacaoDe(frase)) return;
    const t = setTimeout(() => { if (audioAtual()?.estado === 'fim') pararVoz(); }, 5000);
    return () => clearTimeout(t);
  }, [a?.estado, frase]);
  if (!a) return null;
  const natural = a.tipo === 'natural' && a.estado !== 'preparando';
  return (
    <div className="mini-player" role="region" aria-label="Áudio tocando">
      <div className="mini-player-topo">
        <span className={`mini-onda ${a.estado === 'tocando' ? 'on' : ''}`} aria-hidden="true"><i /><i /><i /><i /></span>
        <div className="grow" style={{ minWidth: 0 }}>
          <div className="mini-titulo">{a.titulo}</div>
          <div className="small muted">{a.estado === 'preparando' ? 'Preparando a voz' : a.estado === 'fim' ? 'Terminou. Como isso te tocou?' : a.estado === 'pausado' ? 'Pausado' : natural && a.duracao ? `${mmss(a.tempo)} de ${mmss(a.duracao)}` : 'Tocando'}</div>
        </div>
        <button className="mini-btn" onClick={pararVoz} aria-label="Parar e fechar">{a.estado === 'fim' ? '✕' : '■'}</button>
      </div>
      {natural && a.duracao > 0 && (
        <input className="mini-barra" type="range" min={0} max={a.duracao} step={0.1} value={a.tempo} onChange={(e) => pularVoz(Number(e.target.value), true)} aria-label="Posição do áudio" />
      )}
      {a.estado !== 'preparando' && (
        <div className="mini-controles">
          {natural && <button className="mini-btn" onClick={() => pularVoz(-10)} aria-label="Voltar 10 segundos">↺ 10</button>}
          <button className="mini-btn grande" onClick={pausarVoz} aria-label={a.estado === 'fim' ? 'Ouvir de novo' : a.estado === 'pausado' ? 'Continuar' : 'Pausar'}>{a.estado === 'fim' ? '↺ De novo' : a.estado === 'pausado' ? '▶' : '❚❚'}</button>
          {natural && <button className="mini-btn" onClick={() => pularVoz(10)} aria-label="Avançar 10 segundos">10 ↻</button>}
        </div>
      )}
      <Reacoes frase={frase} pequeno onReagir={() => { if (a.estado === 'fim') setTimeout(() => { if (audioAtual()?.estado === 'fim') pararVoz(); }, 4000); }} />
    </div>
  );
}
