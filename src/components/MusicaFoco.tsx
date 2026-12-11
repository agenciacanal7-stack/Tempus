import { useEffect, useState } from 'react';
import { controles, gravarMusica, lerLink, lerMusica, tocar, useMusica, type Playlist } from '../musica';
import { Help } from './Help';
import { toast } from './Toast';

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

// Música no foco: cola o link de uma playlist do YouTube Music (ou YouTube) e toca aqui dentro.
export function MusicaFoco() {
  const m = useMusica();
  const [lista, setLista] = useState(lerMusica().playlists);
  const [link, setLink] = useState('');
  const [nome, setNome] = useState('');
  const [arrastando, setArrastando] = useState<number | null>(null);
  const [aleatorio, setAleatorio] = useState(false);
  useEffect(() => { const on = () => setLista(lerMusica().playlists); window.addEventListener('tempus-musica', on); return () => window.removeEventListener('tempus-musica', on); }, []);
  const adicionar = () => {
    const p = lerLink(link);
    if (!p) { toast('Esse link não parece do YouTube ou YouTube Music.'); return; }
    const nova: Playlist = { ...p, nome: nome.trim() || `Playlist ${lista.length + 1}` };
    gravarMusica({ playlists: [...lista, nova] }); setLink(''); setNome('');
    tocar(nova);
  };
  return (
    <section className="card col musica" aria-label="Música do foco">
      <div className="row" style={{ gap: 8 }}>
        <h2 className="h2 grow">🎵 Música</h2>
        <Help label="Como colocar minha playlist?">No YouTube Music, abra a playlist, toque em Compartilhar e em Copiar link. Cole aqui. Também vale link do YouTube. A música continua tocando se você trocar de tela.</Help>
      </div>

      {m.ativo && (
        <div className="col" style={{ gap: 10 }}>
          <div className="col" style={{ gap: 0 }}>
            <strong className="musica-titulo">{m.titulo || 'Carregando…'}</strong>
            {m.autor && <span className="small muted">{m.autor}</span>}
          </div>
          <div className="row musica-barra" style={{ gap: 8, flexWrap: 'nowrap' }}>
            <span className="small muted">{mmss(arrastando ?? m.tempo)}</span>
            <input type="range" className="grow" min={0} max={Math.max(1, Math.floor(m.duracao))} value={Math.floor(arrastando ?? m.tempo)} aria-label="Posição da música"
              onChange={(e) => setArrastando(Number(e.target.value))} onPointerUp={() => { if (arrastando != null) controles.ir(arrastando); setArrastando(null); }} onKeyUp={() => { if (arrastando != null) controles.ir(arrastando); setArrastando(null); }} />
            <span className="small muted">{mmss(m.duracao)}</span>
          </div>
          <div className="row musica-controles" style={{ gap: 8, justifyContent: 'center' }}>
            <button type="button" className={`btn ghost ${aleatorio ? 'on' : ''}`} aria-pressed={aleatorio} aria-label="Ordem aleatória" onClick={() => { controles.aleatorio(!aleatorio); setAleatorio(!aleatorio); }}>🔀</button>
            <button type="button" className="btn ghost" aria-label="Música anterior" onClick={controles.anterior}>⏮</button>
            <button type="button" className="btn primary" aria-label={m.tocando ? 'Pausar música' : 'Tocar música'} onClick={m.tocando ? controles.pausa : controles.play}>{m.tocando ? '❚❚ Pausar' : '▶ Tocar'}</button>
            <button type="button" className="btn ghost" aria-label="Próxima música" onClick={controles.proxima}>⏭</button>
            <button type="button" className="btn ghost" aria-label="Parar e fechar" onClick={controles.parar}>⏹</button>
          </div>
          <label className="row small" style={{ gap: 8, flexWrap: 'nowrap' }}>🔈<input type="range" className="grow" min={0} max={100} value={m.volume} onChange={(e) => controles.volume(Number(e.target.value))} aria-label="Volume" />🔊</label>
          {m.erro && <div className="small warn">{m.erro}</div>}
        </div>
      )}

      {lista.length > 0 && (
        <div className="col" style={{ gap: 6 }}>
          <span className="small muted">Suas playlists</span>
          {lista.map((p, i) => (
            <div key={i} className="row" style={{ gap: 6, flexWrap: 'nowrap' }}>
              <button type="button" className="btn grow" style={{ justifyContent: 'flex-start' }} onClick={() => tocar(p)}>▶ {p.nome}</button>
              <button type="button" className="btn link" aria-label={`Tirar ${p.nome}`} onClick={() => gravarMusica({ playlists: lista.filter((_, k) => k !== i) })}>Tirar</button>
            </div>
          ))}
        </div>
      )}

      <form className="col" style={{ gap: 6 }} onSubmit={(e) => { e.preventDefault(); adicionar(); }}>
        <span className="small muted">Adicionar playlist</span>
        <input className="input" value={link} onChange={(e) => setLink(e.target.value)} placeholder="Cole o link do YouTube Music" inputMode="url" />
        <div className="row" style={{ gap: 6 }}>
          <input className="input grow" value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Nome (ex.: Lo-fi pra focar)" />
          <button className="btn" disabled={!link.trim()}>Adicionar e tocar</button>
        </div>
        <a className="small" href="https://music.youtube.com/library/playlists" target="_blank" rel="noreferrer">Abrir o YouTube Music para copiar o link ›</a>
      </form>
    </section>
  );
}
