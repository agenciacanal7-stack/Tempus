import { useEffect, useState } from 'react';
import { controles, gravarMusica, lerMusica, tocar, useMusica, type Playlist } from '../musica';
import { useItens } from '../itens';
import { token } from '../ia';
import { Help } from './Help';
import { toast } from './Toast';

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
export type Musica = { link: string; list: string | null; v: string | null; nome: string; genero: string; usos: string[]; emoji: string; descricao: string; capa: string; autor: string; titulo: string };

const relidos = new Set<string>();
async function lerComIA(links: string[]): Promise<Musica[]> {
  const r = await fetch('/api/musica', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await token()}` }, body: JSON.stringify({ links }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.erro || `erro ${r.status}`);
  return j.itens as Musica[];
}

// Música no foco: biblioteca que a IA organiza (nome, capa, estilo e para que serve) + player.
export function MusicaFoco() {
  const m = useMusica();
  const lib = useItens<Musica>('musica');
  const [links, setLinks] = useState('');
  const [lendo, setLendo] = useState(false);
  const [filtro, setFiltro] = useState('');
  const [arrastando, setArrastando] = useState<number | null>(null);
  const [aleatorio, setAleatorio] = useState(false);
  const [addAberto, setAddAberto] = useState(false);

  const adicionar = async (lista: string[]) => {
    const novos = lista.map((x) => x.trim()).filter((x) => /youtu/.test(x) && !lib.itens.some((i) => i.dados.link === x));
    if (!novos.length) { toast('Cole um link do YouTube Music ou do YouTube.'); return []; }
    setLendo(true);
    try {
      const itens = await lerComIA(novos);
      for (const it of itens) await lib.criar(it);
      toast(itens.length === 1 ? `✦ Guardei "${itens[0].nome}" (${itens[0].genero})` : `✦ Guardei ${itens.length} na biblioteca`);
      return itens;
    } catch (e) { toast(`Não consegui ler agora: ${(e as Error).message}`); return []; } finally { setLendo(false); }
  };
  // Playlists antigas (guardadas só neste aparelho) vão para a biblioteca uma vez.
  useEffect(() => {
    if (!lib.pronto) return;
    const antigas = lerMusica().playlists;
    if (!antigas.length) return;
    gravarMusica({ playlists: [] });
    const ls = antigas.map((p: Playlist) => (p.list ? `https://www.youtube.com/playlist?list=${p.list}` : `https://www.youtube.com/watch?v=${p.v}`));
    adicionar(ls);
  }, [lib.pronto]); // eslint-disable-line react-hooks/exhaustive-deps

  // Itens que a IA não conseguiu ler direito ganham uma segunda leitura (uma vez por sessão).
  useEffect(() => {
    const sem = lib.itens.filter((i) => (!i.dados.titulo || (i.dados.capa || '').includes('&amp;')) && !relidos.has(i.id));
    if (!sem.length) return;
    sem.forEach((i) => relidos.add(i.id));
    lerComIA(sem.map((i) => i.dados.link)).then((xs) => {
      xs.forEach((x) => { const i = sem.find((y) => y.dados.link === x.link); if (i && x.titulo) lib.salvar(i.id, x); });
    }).catch(() => {});
  }, [lib.itens]); // eslint-disable-line react-hooks/exhaustive-deps

  const usos = Array.from(new Set(lib.itens.flatMap((i) => i.dados.usos || [])));
  const generos = Array.from(new Set(lib.itens.map((i) => i.dados.genero)));
  const visiveis = lib.itens.filter((i) => !filtro || i.dados.genero === filtro || (i.dados.usos || []).includes(filtro));
  const tocarItem = (x: Musica) => tocar({ nome: x.nome, list: x.list, v: x.v });
  const surpresa = () => { if (!visiveis.length) return; tocarItem(visiveis[Math.floor(Math.random() * visiveis.length)].dados); };

  return (
    <section className="card col musica" aria-label="Música do foco">
      <div className="row" style={{ gap: 8 }}>
        <h2 className="h2 grow">🎵 Música</h2>
        <Help label="Como funciona a biblioteca?">Cole o link de uma playlist ou música do YouTube Music (ou YouTube) uma vez só. A IA lê, dá um nome, pega a capa e separa por estilo e para que serve. Depois é só tocar. A biblioteca aparece em todos os seus aparelhos.</Help>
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

      {lib.itens.length > 0 && (
        <>
          <div className="segmentos" role="tablist" aria-label="Filtrar biblioteca">
            <button type="button" className={!filtro ? 'on' : ''} onClick={() => setFiltro('')}>Todas</button>
            {usos.map((u) => <button key={u} type="button" className={filtro === u ? 'on' : ''} onClick={() => setFiltro(u)}>{u}</button>)}
            {generos.filter((g) => !usos.includes(g)).map((g) => <button key={g} type="button" className={filtro === g ? 'on' : ''} onClick={() => setFiltro(g)}>{g}</button>)}
          </div>
          <button type="button" className="btn" style={{ alignSelf: 'flex-start' }} onClick={surpresa}>🎲 Tocar qualquer uma{filtro ? ` de ${filtro}` : ''}</button>
          <div className="musica-biblioteca">
            {visiveis.map((x) => (
              <div key={x.id} className="musica-cartao">
                <button type="button" className="musica-capa" onClick={() => tocarItem(x.dados)} aria-label={`Tocar ${x.dados.nome}`}>
                  <span className="musica-emoji">{x.dados.emoji}</span>{x.dados.capa && <img src={x.dados.capa} alt="" loading="lazy" onError={(e) => { e.currentTarget.style.display = 'none'; }} />}
                  <span className="musica-play" aria-hidden="true">▶</span>
                </button>
                <div className="col" style={{ gap: 2, minWidth: 0 }}>
                  <strong className="musica-nome">{x.dados.emoji} {x.dados.nome}</strong>
                  <span className="small muted">{[x.dados.genero, ...(x.dados.usos || [])].join(' · ')}</span>
                  {x.dados.descricao && <span className="small muted">{x.dados.descricao}</span>}
                </div>
                <button type="button" className="musica-tirar" aria-label={`Tirar ${x.dados.nome} da biblioteca`} onClick={() => { lib.apagar(x.id); toast(`Tirei "${x.dados.nome}"`, { label: 'Desfazer', run: () => { lib.criar(x.dados); } }); }}>×</button>
              </div>
            ))}
          </div>
        </>
      )}

      {lib.itens.length === 0 || addAberto ? (
        <form className="col" style={{ gap: 6 }} onSubmit={async (e) => { e.preventDefault(); const r = await adicionar(links.split(/\s+/)); if (r.length) { setLinks(''); setAddAberto(false); if (!m.ativo) tocarItem(r[0]); } }}>
          <span className="small muted">Cole um ou vários links (um por linha). A IA organiza sozinha.</span>
          <textarea className="input" rows={2} value={links} onChange={(e) => setLinks(e.target.value)} placeholder="https://music.youtube.com/playlist?list=…" />
          <div className="row" style={{ gap: 8 }}>
            <button className="btn primary principal" disabled={!links.trim() || lendo}>{lendo ? '✦ Lendo os links…' : '✦ Guardar na biblioteca'}</button>
            {lib.itens.length > 0 && <button type="button" className="btn ghost" onClick={() => setAddAberto(false)}>Cancelar</button>}
          </div>
          <a className="small" href="https://music.youtube.com/library/playlists" target="_blank" rel="noreferrer">Abrir o YouTube Music para copiar o link ›</a>
        </form>
      ) : <button type="button" className="btn ghost" style={{ alignSelf: 'flex-start' }} onClick={() => setAddAberto(true)}>+ Adicionar música ou playlist</button>}
    </section>
  );
}
