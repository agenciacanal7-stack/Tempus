import { Ic, comIcone } from './Ic';
import { useEffect, useRef, useState } from 'react';
import { iniciarArraste, registrarLista } from '../arrastar';
import { controles, gravarMusica, lerMusica, tocar, useMusica, type Playlist } from '../musica';
import { useItens } from '../itens';
import { token } from '../ia';
import { Help } from './Help';
import { toast } from './Toast';
import { isIOSApp } from '../ios';

// No iPhone, o player do YouTube dentro do app para quando a tela bloqueia (regra do iOS e do YouTube).
// Por isso lá a fita abre no app do YouTube Music, que com o Premium continua tocando em segundo plano.
const noIPhone = () => isIOSApp() || /iPhone|iPad/.test(navigator.userAgent);
const linkYTMusic = (x: { list: string | null; v: string | null }) =>
  x.list ? `https://music.youtube.com/playlist?list=${x.list}` : `https://music.youtube.com/watch?v=${x.v}`;
const MODO = 'tempus.musica.onde';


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
  const [editando, setEditando] = useState<{ id: string; nome: string } | null>(null);
  const renomear = async () => {
    if (!editando) return;
    const i = lib.itens.find((x) => x.id === editando.id);
    const nome = editando.nome.trim();
    if (i && nome && nome !== i.dados.nome) { await lib.salvar(i.id, { ...i.dados, nome }); toast(`Fita renomeada: "${nome}"`); }
    setEditando(null);
  };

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
  const [tocandoId, setTocandoIdState] = useState(() => localStorage.getItem('tempus.musica.fita') || '');
  const setTocandoId = (id: string) => { setTocandoIdState(id); localStorage.setItem('tempus.musica.fita', id); };
  const iphone = noIPhone();
  const [onde, setOndeState] = useState<'ytmusic' | 'aqui'>(() => (localStorage.getItem(MODO) === 'aqui' ? 'aqui' : 'ytmusic'));
  const setOnde = (o: 'ytmusic' | 'aqui') => { setOndeState(o); localStorage.setItem(MODO, o); };
  const ondeRef = useRef(onde); ondeRef.current = onde;
  const [fora, setFora] = useState('');
  const tocarItem = (id: string, x: Musica) => {
    setTocandoId(id);
    if (iphone && ondeRef.current === 'ytmusic') {
      controles.parar();
      setFora(x.nome);
      window.open(linkYTMusic(x), '_blank');
      toast(`Abrindo "${x.nome}" no YouTube Music. Pode voltar para o Tempus: a música continua e o foco também.`);
      return;
    }
    setFora('');
    tocar({ nome: x.nome, list: x.list, v: x.v });
  };
  const porId = useRef(lib.itens); porId.current = lib.itens;
  useEffect(() => registrarLista('deck', (id) => { const i = porId.current.find((x) => x.id === id); if (i) tocarItem(i.id, i.dados); }), []); // eslint-disable-line react-hooks/exhaustive-deps
  // Arrastar a fita: no mouse, é só puxar; no dedo, segure um instante e arraste.
  const segurar = useRef<{ t: number; x: number; y: number; id: string; el: HTMLElement; ok: boolean } | null>(null);
  const aoApertar = (e: React.PointerEvent, id: string) => {
    const el = e.currentTarget.closest('.fita-cartao') as HTMLElement;
    const s0 = { t: 0, x: e.clientX, y: e.clientY, id, el, ok: false };
    if (e.pointerType !== 'mouse') s0.t = window.setTimeout(() => { s0.ok = true; navigator.vibrate?.(15); iniciarArraste({ clientX: s0.x, clientY: s0.y, preventDefault() {}, stopPropagation() {} }, id, el); }, 280);
    segurar.current = s0;
  };
  const aoMover = (e: React.PointerEvent) => {
    const s0 = segurar.current; if (!s0 || s0.ok) return;
    const d = Math.hypot(e.clientX - s0.x, e.clientY - s0.y);
    if (e.pointerType === 'mouse' && d > 6) { s0.ok = true; iniciarArraste(e, s0.id, s0.el); }
    else if (e.pointerType !== 'mouse' && d > 10) { clearTimeout(s0.t); segurar.current = null; }
  };
  const aoSoltar = () => { const s0 = segurar.current; if (s0) clearTimeout(s0.t); };
  const surpresa = () => { if (!visiveis.length) return; const i = visiveis[Math.floor(Math.random() * visiveis.length)]; tocarItem(i.id, i.dados); };

  const atual = lib.itens.find((i) => i.id === tocandoId)?.dados || null;
  const cor = corFita(atual?.genero || '');
  const pct = m.duracao ? Math.min(100, ((arrastando ?? m.tempo) / m.duracao) * 100) : 0;
  return (
    <section className="card col musica" aria-label="Música do foco">
      <div className="row" style={{ gap: 8 }}>
        <h2 className="h2 grow"><Ic e="📼" /> Toca-fitas</h2>
        <Help label="Como funciona?">Cada playlist vira uma fita na estante. Toque numa fita para colocar no toca-fitas. Para guardar uma nova, cole o link do YouTube Music (ou YouTube) uma vez só: a IA dá nome, capa, estilo e para que serve. A estante aparece em todos os seus aparelhos.</Help>
      </div>

      {iphone && (
        <div className="col" style={{ gap: 6 }}>
          <div className="segmentos" role="radiogroup" aria-label="Onde tocar a música">
            <button type="button" role="radio" aria-checked={onde === 'ytmusic'} className={onde === 'ytmusic' ? 'on' : ''} onClick={() => setOnde('ytmusic')}>No YouTube Music (não para ao fechar)</button>
            <button type="button" role="radio" aria-checked={onde === 'aqui'} className={onde === 'aqui' ? 'on' : ''} onClick={() => { setOnde('aqui'); setFora(''); }}>Aqui no Tempus (para ao fechar)</button>
          </div>
          {onde === 'ytmusic' && <span className="small muted">Toque numa fita: ela abre no app do YouTube Music e continua tocando com a tela bloqueada. Os controles ficam na tela bloqueada do iPhone.</span>}
          {onde === 'ytmusic' && fora && <span className="small ok">● Tocando "{fora}" no YouTube Music</span>}
        </div>
      )}

      {!(iphone && onde === 'ytmusic') && (
      <div className="tocafitas">
        <div data-lista="deck" className={`deck ${m.ativo ? 'com-fita' : ''} ${m.tocando ? 'rodando' : ''}`}>
          <div className="deck-janela">
            {m.ativo ? <Fita cor={cor} nome={atual?.nome || m.titulo || 'Fita'} emoji={atual?.emoji || '🎵'} capa={atual?.capa} progresso={pct} /> : <div className="deck-vazio">Arraste uma fita da estante para cá<br />ou toque nela 👇</div>}
          </div>
          <div className="deck-info">
            <div className="deck-visor" aria-live="polite">
              <span className="deck-led" aria-hidden="true" />
              <span className="deck-titulo">{m.ativo ? (m.titulo || 'Carregando…') : 'Sem fita'}</span>
              {m.ativo && m.autor && <span className="deck-autor">{m.autor}</span>}
            </div>
            <div className="row" style={{ gap: 8, flexWrap: 'nowrap' }}>
              <span className="deck-tempo">{mmss(arrastando ?? m.tempo)}</span>
              <input type="range" className="grow deck-barra" disabled={!m.ativo} min={0} max={Math.max(1, Math.floor(m.duracao))} value={Math.floor(arrastando ?? m.tempo)} aria-label="Posição da música"
                onChange={(e) => setArrastando(Number(e.target.value))} onPointerUp={() => { if (arrastando != null) controles.ir(arrastando); setArrastando(null); }} onKeyUp={() => { if (arrastando != null) controles.ir(arrastando); setArrastando(null); }} />
              <span className="deck-tempo">{mmss(m.duracao)}</span>
            </div>
            <div className="deck-teclas" role="group" aria-label="Controles">
              <button type="button" aria-label="Música anterior" disabled={!m.ativo} onClick={controles.anterior}>⏮</button>
              <button type="button" className="tecla-play" aria-label={m.tocando ? 'Pausar' : 'Tocar'} disabled={!m.ativo} onClick={m.tocando ? controles.pausa : controles.play}>{m.tocando ? '❚❚' : '▶'}</button>
              <button type="button" aria-label="Próxima música" disabled={!m.ativo} onClick={controles.proxima}>⏭</button>
              <button type="button" className={aleatorio ? 'on' : ''} aria-pressed={aleatorio} aria-label="Ordem aleatória" disabled={!m.ativo} onClick={() => { controles.aleatorio(!aleatorio); setAleatorio(!aleatorio); }}>🔀</button>
              <button type="button" aria-label="Tirar a fita" disabled={!m.ativo} onClick={() => { controles.parar(); setTocandoId(''); }}>⏏</button>
            </div>
            <label className="row deck-volume" style={{ gap: 8, flexWrap: 'nowrap' }}><span aria-hidden="true"><Ic e="🔈" /></span><input type="range" className="grow" min={0} max={100} value={m.volume} onChange={(e) => controles.volume(Number(e.target.value))} aria-label="Volume" /><span aria-hidden="true">🔊</span></label>
            {m.erro && <div className="small warn">{m.erro}</div>}
          </div>
        </div>
      </div>
      )}

      <div className="row" style={{ gap: 8, alignItems: 'center' }}>
        <h3 className="estante-titulo grow">Estante de fitas {lib.itens.length ? <span className="small muted">· {lib.itens.length}</span> : null}</h3>
        {lib.itens.length > 1 && <button type="button" className="btn ghost pequeno" onClick={surpresa}><Ic e="🎲" /> Qualquer uma{filtro ? ` de ${filtro}` : ''}</button>}
        <button type="button" className="btn pequeno" onClick={() => setAddAberto(!addAberto)}>{addAberto ? 'Fechar' : '+ Nova fita'}</button>
      </div>

      {(addAberto || lib.itens.length === 0) && (
        <form className="col nova-fita" style={{ gap: 6 }} onSubmit={async (e) => { e.preventDefault(); const r = await adicionar(links.split(/\s+/)); if (r.length) { setLinks(''); setAddAberto(false); } }}>
          <span className="small">Cole um ou vários links do YouTube Music (um por linha). A IA monta a fita sozinha.</span>
          <textarea className="input" rows={2} value={links} onChange={(e) => setLinks(e.target.value)} placeholder="https://music.youtube.com/playlist?list=…" />
          <div className="row" style={{ gap: 8 }}>
            <button className="btn primary principal" disabled={!links.trim() || lendo}>{lendo ? '✦ Gravando a fita…' : '✦ Guardar na estante'}</button>
            <a className="small" href="https://music.youtube.com/library/playlists" target="_blank" rel="noreferrer">Abrir o YouTube Music ›</a>
          </div>
        </form>
      )}

      {lib.itens.length > 0 && (
        <>
          {(usos.length + generos.length) > 1 && (
            <div className="segmentos" role="tablist" aria-label="Filtrar fitas">
              <button type="button" className={!filtro ? 'on' : ''} onClick={() => setFiltro('')}>Todas</button>
              {usos.map((u) => <button key={u} type="button" className={filtro === u ? 'on' : ''} onClick={() => setFiltro(u)}>{u}</button>)}
              {generos.filter((g) => !usos.includes(g)).map((g) => <button key={g} type="button" className={filtro === g ? 'on' : ''} onClick={() => setFiltro(g)}>{g}</button>)}
            </div>
          )}
          <div className="estante">
            {visiveis.map((x) => (
              <div key={x.id} data-linha={x.id} className={`fita-cartao ${m.ativo && tocandoId === x.id ? 'no-deck' : ''}`}>
                <button type="button" className="fita-botao" onPointerDown={(e) => aoApertar(e, x.id)} onPointerMove={aoMover} onPointerUp={aoSoltar} onPointerCancel={aoSoltar} onContextMenu={(e) => e.preventDefault()}
                  onClick={() => { if (segurar.current?.ok) { segurar.current = null; return; } tocarItem(x.id, x.dados); }} aria-label={`Tocar a fita ${x.dados.nome}`} title="Toque para tocar ou arraste até o toca-fitas">
                  <Fita cor={corFita(x.dados.genero)} nome={x.dados.nome} emoji={x.dados.emoji} capa={x.dados.capa} pequena />
                </button>
                <div className="fita-texto">
                  {editando?.id === x.id ? (
                    <form className="row" style={{ gap: 4, flexWrap: 'nowrap' }} onSubmit={(e) => { e.preventDefault(); renomear(); }}>
                      <input className="input fita-nome-input" autoFocus value={editando.nome} aria-label="Nome da fita" onChange={(e) => setEditando({ id: x.id, nome: e.target.value })} onKeyDown={(e) => { if (e.key === 'Escape') setEditando(null); }} />
                      <button className="btn primary pequeno" aria-label="Salvar nome">✓</button>
                    </form>
                  ) : (
                    <span className="row" style={{ gap: 4, flexWrap: 'nowrap', alignItems: 'flex-start' }}>
                      <strong className="grow">{x.dados.nome}</strong>
                      <button type="button" className="fita-editar" aria-label={`Mudar o nome de ${x.dados.nome}`} title="Mudar o nome" onClick={() => setEditando({ id: x.id, nome: x.dados.nome })}>
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 20h4L19 9a2.1 2.1 0 0 0-4-4L4 16v4z" /><path d="M13.5 6.5l4 4" /></svg>
                      </button>
                    </span>
                  )}
                  <span className="small muted">{[x.dados.genero, ...(x.dados.usos || []).slice(0, 2)].join(' · ')}</span>
                  {m.ativo && tocandoId === x.id && <span className="small ok">● no toca-fitas</span>}
                </div>
                <button type="button" className="fita-tirar" aria-label={`Tirar ${x.dados.nome} da estante`} onClick={() => { lib.apagar(x.id); toast(`Tirei "${x.dados.nome}"`, { label: 'Desfazer', run: () => { lib.criar(x.dados); } }); }}>×</button>
              </div>
            ))}
          </div>
        </>
      )}
    </section>
  );
}

const CORES: Record<string, string> = { Jazz: '#C99A3A', 'Lo-fi': '#8C7AA8', Clássica: '#A88B6E', Ambiente: '#6E8FB0', Natureza: '#5E8C73', Piano: '#7A8794', Pop: '#D07A8C', Rock: '#B5574B', Eletrônica: '#4F8FA8', MPB: '#C8834B', Sertanejo: '#A87C4F', Funk: '#C2577E', Gospel: '#8FA05A', 'Hip-hop': '#6B6B8C', 'Trilha sonora': '#5D7A8C', Podcast: '#8A93A6' };
export const corFita = (g: string) => CORES[g] || '#7E8C84';

// Desenho de uma fita cassete. Os rolos giram quando o toca-fitas está tocando.
function Fita({ cor, nome, emoji, capa, progresso = 50, pequena = false }: { cor: string; nome: string; emoji: string; capa?: string; progresso?: number; pequena?: boolean }) {
  const esq = 15 - (progresso / 100) * 7, dir = 8 + (progresso / 100) * 7; // fita passa de um rolo para o outro
  const id = `capa-${Math.abs([...nome].reduce((a, c) => a * 31 + c.charCodeAt(0), 7)) % 100000}`;
  return (
    <svg className={`fita ${pequena ? 'pequena' : ''}`} viewBox="0 0 240 152" role="img" aria-label={`Fita ${nome}`}>
      <defs><clipPath id={id}><rect x="26" y="16" width="188" height="44" rx="6" /></clipPath></defs>
      <rect x="2" y="2" width="236" height="148" rx="14" fill="#2F3432" />
      <rect x="10" y="10" width="220" height="104" rx="9" fill={cor} />
      <rect x="26" y="16" width="188" height="44" rx="6" fill="#FBF7EF" />
      {capa && <image href={capa} x="26" y="16" width="60" height="44" preserveAspectRatio="xMidYMid slice" clipPath={`url(#${id})`} />}
      {(() => {
        // Nome inteiro na etiqueta: quebra em até 2 linhas e diminui a letra se precisar (nunca corta).
        const x = capa ? 94 : 36, cabe = capa ? 14 : 20;
        const txt = `${emoji} ${nome}`;
        const linhas: string[] = [];
        let atual = '';
        for (const p of txt.split(' ')) { if ((atual + ' ' + p).trim().length > cabe && atual) { linhas.push(atual); atual = p; } else atual = (atual + ' ' + p).trim(); }
        if (atual) linhas.push(atual);
        const ls = linhas.length > 2 ? [linhas.slice(0, Math.ceil(linhas.length / 2)).join(' '), linhas.slice(Math.ceil(linhas.length / 2)).join(' ')] : linhas;
        const maior = Math.max(...ls.map((l) => l.length));
        const fs = maior <= cabe ? 14 : Math.max(8, Math.floor((14 * cabe) / maior));
        return <text x={x} y={ls.length > 1 ? 33 : 42} fontSize={fs} fontWeight="800" fill="#2C3430">{ls.map((l, i) => <tspan key={i} x={x} dy={i ? fs + 3 : 0}>{l}</tspan>)}</text>;
      })()}
      <rect x="58" y="68" width="124" height="38" rx="19" fill="#2B2724" />
      <rect x="92" y="72" width="56" height="30" rx="4" fill="#3A2F27" opacity=".9" />
      <line className="fita-fio" x1="80" y1={87 + esq + 4} x2="160" y2={87 + dir + 4} stroke="#7A5236" strokeWidth="2.2" strokeDasharray="4 3" />
      <Rolo cx={80} r={esq + 4} />
      <Rolo cx={160} r={dir + 4} />
      <path d="M52 150 L66 122 H174 L188 150 Z" fill="#3B403D" />
      {[84, 120, 156].map((x) => <circle key={x} cx={x} cy="137" r="4" fill="#1E2220" />)}
      <circle cx="20" cy="138" r="4" fill="#4A504C" /><circle cx="220" cy="138" r="4" fill="#4A504C" />
    </svg>
  );
}

// Rolo da fita: carretel com a fita enrolada; quanto menor, mais rápido gira (como numa fita de verdade).
function Rolo({ cx, r }: { cx: number; r: number }) {
  const cy = 87;
  return (
    <g className="rolo" style={{ transformOrigin: `${cx}px ${cy}px`, ['--dur' as string]: `${(0.9 + r * 0.09).toFixed(2)}s` }}>
      <circle cx={cx} cy={cy} r={r} fill="#7A5236" />
      {[0.55, 0.75, 0.92].map((k) => <circle key={k} cx={cx} cy={cy} r={r * k} fill="none" stroke="#94694A" strokeWidth="0.9" />)}
      <path d={`M${cx} ${cy - r + 1.5} A${r - 1.5} ${r - 1.5} 0 0 1 ${cx + r * 0.55} ${cy - r * 0.78}`} fill="none" stroke="#B88A63" strokeWidth="1.6" strokeLinecap="round" />
      <circle cx={cx} cy={cy} r="9.5" fill="#F3EDE4" />
      {[0, 60, 120, 180, 240, 300].map((ang) => <rect key={ang} x={cx - 1.4} y={cy - 9.5} width="2.8" height="3.2" rx=".6" fill="#2F3432" transform={`rotate(${ang} ${cx} ${cy})`} />)}
      <circle cx={cx} cy={cy} r="3.2" fill="#2F3432" />
    </g>
  );
}
