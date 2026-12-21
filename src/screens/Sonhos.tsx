import { Ic, comIcone } from '../components/Ic';
import { useEffect, useRef, useState } from 'react';
import { Titulo } from '../components/Titulo';
import { Help } from '../components/Help';
import { toast } from '../components/Toast';
import { MascoteSVG, useMascote } from '../components/Mascote';
import { useItens, type Item } from '../itens';
import { useAssistente, type RespostaIA, type Nova } from '../ia';
import { trabalhar } from '../iaTrabalho';
import { useTempus } from '../store';
import { fotoPequena } from '../gavetaMidia';
import { addDays, shortDate, today, ymd } from '../dates';
import { feitaNoMural, quantosSonhos, semPapel, abrirOficina, lerOficina, pedeEscreverSonhos } from '../mural';
import { lerItemConta, obterGeracaoStorageConta, obterUidStorageConta, salvarItemConta } from '../storageConta';

// Diminui a imagem desenhada pela IA para caber leve no mural.
async function encolher(dataUrl: string): Promise<string> {
  const img = new Image(); img.src = dataUrl; await img.decode();
  const k = Math.min(1, 900 / Math.max(img.width, img.height));
  const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  c.getContext('2d')?.drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.75);
}

// Mural de sonhos: sonhos por horizonte, cada um com imagem e um mapa até ele.
// A IA age como coach: provoca, faz sonhar maior e transforma sonho em tarefa com data.

type Passo = { t: string; data: string; feito: boolean; virouTarefa?: boolean };
export type Sonho = { titulo: string; horizonte: string; imagem?: string; porque?: string; passos: Passo[]; perguntas?: string[]; provocacao?: string; conquistado?: string; realidade?: { texto: string; horizonte: string }; cena?: { texto: string; detalhes: string[]; legenda: string }; reflexoes?: { data: string; tarefa: string; texto: string; pontos: string[] }[] };

export const HORIZONTES = [
  { id: '1m', nome: '1 mês', dias: 30, cor: '#6E8FB0' },
  { id: '3m', nome: '3 meses', dias: 90, cor: '#5E8C73' },
  { id: '6m', nome: '6 meses', dias: 182, cor: '#8C7AA8' },
  { id: '1a', nome: '1 ano', dias: 365, cor: '#C99A3A' },
  { id: '5a', nome: '5 anos ou mais', dias: 1826, cor: '#C8664C' },
];
const prazoTxt = (d: Date) => d.toLocaleDateString('pt-BR', { day: 'numeric', month: 'short', year: 'numeric' }).replace(/\./g, '');
const hz = (id: string) => HORIZONTES.find((h) => h.id === id) || HORIZONTES[0];
const resumo = (xs: Item<Sonho>[]) => JSON.stringify(xs.filter((x) => !x.dados.conquistado).map((x) => ({ sonho: x.dados.titulo, horizonte: hz(x.dados.horizonte).nome, porque: x.dados.porque || '', passos_feitos: x.dados.passos.filter((p) => p.feito).length, passos_total: x.dados.passos.length })));

type Coach = { data: string; r: RespostaIA; resposta?: string };
const lerCoach = (uid?: string | null): Coach | null => { try { return JSON.parse(lerItemConta('tempus.coach', uid) || 'null'); } catch { return null; } };

export function Sonhos({ param }: { param?: string }) {
  const sonhos = useItens<Sonho>('sonho');
  const pedir = useAssistente();
  const { addTask, addXp, tasks, completeTask, updateTask } = useTempus();
  // Oficina dos sonhos: aberta por uma tarefa do mural (#sonhos/oficina-<id>) ou pelo botão.
  const oficina = lerOficina(param);
  const fecharOficina = () => { window.location.hash = 'sonhos'; };
  const itensRef = useRef(sonhos.itens); itensRef.current = sonhos.itens;
  const [desenhando, setDesenhando] = useState<string | null>(null);
  // Visualizar: o coach descreve a cena do sonho realizado e tenta desenhar um quadro.
  const visualizar = (id: string) => {
    const base = itensRef.current.find((x) => x.id === id); if (!base || desenhando) return;
    setDesenhando(id);
    const d0 = base.dados;
    trabalhar('Seu coach está imaginando o sonho', ['Imaginando o sonho realizado…', 'Escolhendo os detalhes…'], async () => {
      const r = await pedir('visualizar_sonho', JSON.stringify({ sonho: d0.titulo, porque: d0.porque || '', horizonte: hz(d0.horizonte).nome }));
      // Desenho com imagem desligado (precisaria de faturamento no Gemini): fica a cena escrita.
      const imagem = '';
      return { r, imagem };
    }, async ({ r, imagem }) => {
      const atual = itensRef.current.find((x) => x.id === id); if (!atual) return {};
      await sonhos.salvar(id, { ...atual.dados, cena: { texto: r.texto, detalhes: r.subtarefas || [], legenda: r.titulo || '' }, ...(imagem ? { imagem } : {}) });
      setDesenhando(null);
      return { resumo: `A cena de "${d0.titulo}" está pronta no sonho.` };
    }, { sumirEm: 4000, aoErrar: () => { setDesenhando(null); return {}; } }).catch(() => setDesenhando(null));
  };
  const { mascote } = useMascote();
  const [coach, setCoach] = useState<Coach | null>(lerCoach);
  const [pensando, setPensando] = useState(false);
  const [maiores, setMaiores] = useState<RespostaIA['sonhos']>([]);
  const [aberto, setAberto] = useState<string | null>(null);
  const [novo, setNovo] = useState<{ titulo: string; horizonte: string } | null>(null);
  const [novasOn, setNovasOn] = useState<boolean[]>([]);
  const ativos = sonhos.itens.filter((x) => !x.dados.conquistado);
  const conquistados = sonhos.itens.filter((x) => x.dados.conquistado);

  useEffect(() => {
    const onConta = () => {
      pediuHoje.current = false;
      const c = lerCoach();
      setCoach(c);
      setNovasOn(c ? c.r.novas.map(() => true) : []);
      setMaiores([]);
      setPensando(false);
    };
    window.addEventListener('tempus-conta-mudou', onConta);
    return () => window.removeEventListener('tempus-conta-mudou', onConta);
  }, []);

  const guardarCoach = (c: Coach, uidOpt?: string | null) => {
    const uid = uidOpt ?? obterUidStorageConta();
    if (!uid) return;
    salvarItemConta('tempus.coach', JSON.stringify(c), uid);
    setCoach(c);
    setNovasOn(c.r.novas.map(() => true));
  };
  const provocar = () => {
    if (pensando) return;
    const uid = obterUidStorageConta();
    const geracao = obterGeracaoStorageConta();
    if (!uid) return;
    setPensando(true);
    trabalhar('Seu coach está pensando', ['Lendo os seus sonhos…', 'Olhando a sua semana…', 'Preparando uma provocação…'], () => pedir('mural', resumo(sonhos.itens)),
      (r) => {
        if (obterUidStorageConta() !== uid || obterGeracaoStorageConta() !== geracao) { setPensando(false); return {}; }
        guardarCoach({ data: today(), r }, uid);
        setPensando(false);
        return { resumo: 'Seu coach deixou uma provocação no mural.' };
      },
      { sumirEm: 3500, aoErrar: () => { setPensando(false); return {}; } }).catch(() => setPensando(false));
  };
  // Carrega o último estado salvo do coach ao abrir o mural, sem disparar chamada automática de IA.
  const pediuHoje = useRef(false);
  useEffect(() => {
    if (!sonhos.pronto || pediuHoje.current) return;
    pediuHoje.current = true;
    if (coach) setNovasOn(coach.r.novas.map(() => true));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sonhos.pronto]);

  const sonharMaior = () => {
    const uid = obterUidStorageConta();
    const geracao = obterGeracaoStorageConta();
    if (!uid) return;
    trabalhar('Seu coach está sonhando junto', ['Olhando o que você já sonha…', 'Pensando grande…', 'Escolhendo sonhos ousados…'], () => pedir('sonhar_maior', resumo(sonhos.itens)),
      (r) => {
        if (obterUidStorageConta() !== uid || obterGeracaoStorageConta() !== geracao) return {};
        setMaiores(r.sonhos || []);
        return { resumo: `${(r.sonhos || []).length} sonhos maiores esperando no mural.` };
      }, { sumirEm: 3500 }).catch(() => {});
  };

  const responder = (pergunta: string, opcao: string) => {
    if (!coach) return;
    const uid = obterUidStorageConta();
    const geracao = obterGeracaoStorageConta();
    if (!uid) return;
    guardarCoach({ ...coach, resposta: opcao }, uid);
    trabalhar('Seu coach está ouvindo', ['Lendo a sua resposta…', 'Pensando no próximo passo…'], () => pedir('conversa', `No mural de sonhos, meu coach perguntou: "${pergunta}". Eu respondi: "${opcao}". Responda como meu coach: reconheça, provoque um pouco mais e me dê um próximo passo concreto.`),
      (r) => {
        if (obterUidStorageConta() !== uid || obterGeracaoStorageConta() !== geracao) return {};
        const c = lerCoach(uid);
        if (c) guardarCoach({ ...c, resposta: opcao, r: { ...c.r, texto: `${c.r.texto}\n\n${r.texto}`, novas: [...c.r.novas, ...r.novas] } }, uid);
        return { resumo: 'Seu coach respondeu no mural.' };
      }, { sumirEm: 3500 }).catch(() => {});
  };

  const colocarNovas = async () => {
    if (!coach) return;
    const escolhidas = coach.r.novas.filter((_, i) => novasOn[i]);
    for (const n of escolhidas) await addTask(n.titulo, { due_date: n.data || null, due_time: n.hora || null, minutes: n.duracao_min || null, list: 'Sonhos', source: 'coach' });
    guardarCoach({ ...coach, r: { ...coach.r, novas: coach.r.novas.filter((_, i) => !novasOn[i]) } });
    toast(`🚀 ${escolhidas.length} ${escolhidas.length === 1 ? 'tarefa entrou' : 'tarefas entraram'} na sua lista`);
  };

  const criar = async (titulo: string, horizonte: string, porque = '') => {
    const it = await sonhos.criar({ titulo, horizonte, porque, passos: [] });
    toast('✨ Sonho no mural. Agora vamos traçar o caminho.');
    trabalhar('Seu coach está avaliando o sonho', ['Pensando no que esse sonho exige…', 'Calculando um prazo realista…'], () => pedir('avaliar_sonho', JSON.stringify({ sonho: titulo, porque, horizonte_escolhido: hz(horizonte).nome })),
      async (r) => { const h = HORIZONTES.some((x) => x.id === r.escolha) ? r.escolha : horizonte; await sonhos.salvar(it.id, { ...it.dados, realidade: { texto: r.texto, horizonte: h } }); return { resumo: h === horizonte ? 'O prazo que você escolheu é realista.' : `Sugestão realista: ${hz(h).nome}. Veja no sonho.` }; },
      { sumirEm: 4000 }).catch(() => {});
    return it;
  };

  return (
    <>
      <Titulo id="sonhos" acoes={<Help label="Como funciona o mural?">Guarde seus sonhos por prazo. A IA ajuda a transformar em passos.</Help>} />

      <section className="coach" aria-label="Seu coach">
        <div className="coach-mascote">{mascote !== 'nenhum' ? <MascoteSVG id={mascote} size={64} /> : <Ic e="🚀" size={40} />}</div>
        <div className="col grow" style={{ gap: 10, minWidth: 0 }}>
          <div className="coach-label">SEU COACH</div>
          {coach ? coach.r.texto.split('\n').filter(Boolean).map((l, i) => <p key={i} className="coach-texto">{l}</p>) : <p className="coach-texto">{pensando ? 'Lendo os seus sonhos…' : 'Toque em "Me provoca" para começar.'}</p>}
          {coach && coach.r.perguntas[0] && !coach.resposta && (
            <div className="col" style={{ gap: 6 }}>
              <b>{coach.r.perguntas[0].pergunta}</b>
              <div className="row" style={{ gap: 6 }}>{coach.r.perguntas[0].opcoes.map((o) => <button key={o} type="button" className="coach-opcao" onClick={() => responder(coach.r.perguntas[0].pergunta, o)}>{o}</button>)}</div>
            </div>
          )}
          {coach && coach.r.novas.length > 0 && (
            <div className="coach-novas">
              <div className="coach-label">TAREFAS QUE O COACH SUGERE</div>
              {coach.r.novas.map((n: Nova, i) => (
                <label key={i} className="coach-nova">
                  <input type="checkbox" checked={!!novasOn[i]} onChange={() => setNovasOn(novasOn.map((x, j) => (j === i ? !x : x)))} />
                  <span className="grow">{n.titulo}{feitaNoMural({ title: n.titulo, list: 'Sonhos' }) && <><br /><small className="muted">Feita aqui no Mural, com o coach</small></>}</span>
                  <small>{n.data ? shortDate(n.data) : 'sem data'}{n.duracao_min ? ` · ${n.duracao_min} min` : ''}</small>
                  {feitaNoMural({ title: n.titulo, list: 'Sonhos' }) && <button type="button" className="coach-opcao" onClick={(e) => { e.preventDefault(); abrirOficina(); }}>Fazer agora</button>}
                </label>
              ))}
              <button type="button" className="btn coach-btn-principal" disabled={!novasOn.some(Boolean)} onClick={colocarNovas}>Colocar nas minhas tarefas</button>
            </div>
          )}
          {coach?.r.sonhos && coach.r.sonhos.length > 0 && ativos.length === 0 && <Sugeridos lista={coach.r.sonhos} criar={criar} />}
          <div className="row" style={{ gap: 8 }}>
            <button type="button" className="coach-acao" disabled={pensando} onClick={provocar}>↻ Me provoca de novo</button>
            <button type="button" className="coach-acao" onClick={sonharMaior}><Ic e="🚀" /> Quero sonhar maior</button>
            <button type="button" className="coach-acao" onClick={() => abrirOficina()}><Ic e="✍️" /> Escrever sonhos com o coach</button>
          </div>
          {maiores && maiores.length > 0 && <Sugeridos lista={maiores} criar={async (t, h, p) => { await criar(t, h, p); setMaiores(maiores.filter((x) => x.titulo !== t)); }} />}
        </div>
      </section>

      <Jornada ativos={ativos} abrir={setAberto} novo={novo} setNovo={setNovo} criar={async (t, h) => { const it = await criar(t, h); setNovo(null); setAberto(it.id); }} />

      <GaleriaMural />

      {conquistados.length > 0 && (
        <details className="card col">
          <summary className="h2" style={{ cursor: 'pointer' }}><Ic e="🏆" /> Sonhos conquistados ({conquistados.length})</summary>
          {conquistados.map((x) => <div key={x.id} className="row small" style={{ padding: '6px 0' }}><span className="grow"><Ic e="🏆" /> {x.dados.titulo}</span><span className="muted">{shortDate(x.dados.conquistado as string)}</span></div>)}
        </details>
      )}

      {aberto && (() => { const s = sonhos.itens.find((x) => x.id === aberto); return s ? <PainelSonho s={s} onClose={() => setAberto(null)} salvar={(d) => sonhos.salvar(s.id, d)} apagar={() => { sonhos.apagar(s.id); setAberto(null); }} addXp={addXp} addTask={addTask} pedir={pedir} visualizar={() => visualizar(s.id)} desenhando={desenhando === s.id} /> : null; })()}

      {oficina && <Oficina key={param} tarefa={oficina.taskId ? tasks.find((t) => t.id === oficina.taskId) : undefined} tituloLivre={oficina.titulo} pedir={pedir} criar={criar} sonhos={sonhos.itens} visualizar={visualizar} desenhando={desenhando}
        concluir={async (t, notas) => { if (notas) await updateTask(t.id, { notes: [t.notes, notas].filter(Boolean).join('\n\n') }); if (!t.done_at) { const pts = await completeTask(t); toast(`Tarefa feita no Mural! +${pts} XP`); } }}
        guardarReflexao={async (titulo, ref) => { const alvo = itensRef.current.find((x) => x.dados.titulo.toLowerCase() === titulo.toLowerCase()); if (alvo) await sonhos.salvar(alvo.id, { ...alvo.dados, reflexoes: [...(alvo.dados.reflexoes || []), ref] }); return !!alvo; }}
        abrirSonho={(id) => { fecharOficina(); setAberto(id); }} onClose={fecharOficina} />}
    </>
  );
}

function Sugeridos({ lista, criar }: { lista: NonNullable<RespostaIA['sonhos']>; criar: (t: string, h: string, p: string) => Promise<unknown> }) {
  return (
    <div className="coach-novas">
      <div className="coach-label">SONHOS PARA VOCÊ PENSAR</div>
      {lista.map((x) => (
        <div key={x.titulo} className="coach-nova">
          <span className="grow"><b>{x.titulo}</b> <small>· {hz(x.horizonte).nome}</small><br /><small>{x.porque}</small></span>
          <button type="button" className="coach-opcao" onClick={() => criar(x.titulo, x.horizonte, x.porque)}>+ Pôr no mural</button>
        </div>
      ))}
    </div>
  );
}

const MAX_FOTOS_MURAL = 8;
type FotoMural = { foto: string; legenda?: string };

function GaleriaMural() {
  const galeria = useItens<FotoMural>('mural_foto');
  const [ampliada, setAmpliada] = useState<Item<FotoMural> | null>(null);
  const [subindo, setSubindo] = useState(false);

  const adicionarFotos = async (files: FileList | null) => {
    if (!files || !files.length) return;
    const livres = Math.max(0, MAX_FOTOS_MURAL - galeria.itens.length);
    if (!livres) { toast(`Seu mural já tem ${MAX_FOTOS_MURAL} fotos.`); return; }
    setSubindo(true);
    try {
      const lista = Array.from(files).slice(0, livres);
      for (const fl of lista) {
        const foto = await fotoPequena(fl);
        await galeria.criar({ foto, legenda: '' });
      }
      toast(lista.length === 1 ? 'Foto adicionada ao mural' : `${lista.length} fotos adicionadas ao mural`);
    } catch {
      toast('Não foi possível adicionar a foto agora.');
    } finally {
      setSubindo(false);
    }
  };

  return (
    <section className="card col" style={{ gap: 12 }}>
      <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
        <div className="col" style={{ gap: 2 }}>
          <h2 className="h2" style={{ margin: 0 }}><Ic e="🖼️" /> Galeria do seu mural</h2>
          <span className="small muted">Suba até {MAX_FOTOS_MURAL} imagens que representam a vida que você quer construir ({galeria.itens.length}/{MAX_FOTOS_MURAL}).</span>
        </div>
        {galeria.itens.length < MAX_FOTOS_MURAL && (
          <label className="btn ghost" style={{ cursor: 'pointer' }}>
            <Ic e="📷" /> {subindo ? 'Salvando…' : 'Adicionar fotos'}
            <input type="file" accept="image/*" multiple style={{ display: 'none' }} disabled={subindo} onChange={(e) => { adicionarFotos(e.target.files); e.target.value = ''; }} />
          </label>
        )}
      </div>

      <div className="mural-galeria-grid">
        {galeria.itens.map((item) => (
          <button key={item.id} type="button" className="mural-galeria-quad" onClick={() => setAmpliada(item)} aria-label="Ampliar foto do mural">
            <img src={item.dados.foto} alt={item.dados.legenda || 'Imagem do mural de sonhos'} />
          </button>
        ))}
        {galeria.itens.length < MAX_FOTOS_MURAL && (
          <label className="mural-galeria-quad mural-galeria-add" aria-label="Adicionar foto ao mural">
            <Ic e="📷" size={22} />
            <span className="small muted">Adicionar</span>
            <input type="file" accept="image/*" multiple style={{ display: 'none' }} disabled={subindo} onChange={(e) => { adicionarFotos(e.target.files); e.target.value = ''; }} />
          </label>
        )}
      </div>

      {ampliada && (
        <div className="priv-modal-fundo" role="dialog" aria-modal="true" aria-label="Foto do mural" onClick={() => setAmpliada(null)}>
          <div className="card col mural-lightbox" onClick={(e) => e.stopPropagation()}>
            <img src={ampliada.dados.foto} alt={ampliada.dados.legenda || 'Foto do mural'} className="mural-lightbox-img" />
            <div className="row" style={{ justifyContent: 'space-between', gap: 8 }}>
              <button type="button" className="btn link" onClick={async () => { await galeria.apagar(ampliada.id); setAmpliada(null); toast('Foto removida do mural'); }}>Remover foto</button>
              <button type="button" className="btn ghost" onClick={() => setAmpliada(null)}>Fechar</button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

// Próximo passo de um sonho: o primeiro que ainda não foi feito.
const proximoPasso = (d: Sonho) => d.passos.find((p) => !p.feito);

// A jornada: uma estrada do "hoje" até 5 anos, com cada sonho na sua parada.
function Jornada({ ativos, abrir, novo, setNovo, criar }: { ativos: Item<Sonho>[]; abrir: (id: string) => void; novo: { titulo: string; horizonte: string } | null; setNovo: (n: { titulo: string; horizonte: string } | null) => void; criar: (t: string, h: string) => Promise<void> }) {
  const paradas = HORIZONTES.map((h) => {
    const xs = ativos.filter((x) => x.dados.horizonte === h.id);
    const total = xs.reduce((a, x) => a + x.dados.passos.length, 0), feitos = xs.reduce((a, x) => a + x.dados.passos.filter((p) => p.feito).length, 0);
    return { h, xs, pct: total ? Math.round((feitos / total) * 100) : 0 };
  });
  // Onde você está: o passo com a data mais próxima entre todos os sonhos.
  const agora = ativos.flatMap((x) => { const p = proximoPasso(x.dados); return p ? [{ x, p }] : []; }).sort((a, b) => a.p.data.localeCompare(b.p.data))[0];
  const ir = (id: string) => document.getElementById(`parada-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  return (
    <section className="jornada" aria-label="Sua jornada até os sonhos">
      <div className="estrada" role="list">
        <div className="estrada-ponto voce" role="listitem"><span className="estrada-pin" aria-hidden="true"><Ic e="📍" cor="#fff" /></span><b>Você está aqui</b><small>hoje</small></div>
        {paradas.map(({ h, xs, pct }) => (
          <button key={h.id} type="button" role="listitem" className="estrada-ponto" style={{ '--hc': h.cor } as React.CSSProperties} onClick={() => ir(h.id)}>
            <span className="estrada-anel" style={{ background: `conic-gradient(${h.cor} ${pct * 3.6}deg, color-mix(in srgb, ${h.cor} 18%, transparent) 0)` }} aria-hidden="true"><span>{xs.length}</span></span>
            <b>{h.nome}</b><small>{xs.length ? `${xs.length} ${xs.length === 1 ? 'sonho' : 'sonhos'}` : 'vazio'}</small>
          </button>
        ))}
      </div>

      {agora ? (
        <button type="button" className="jornada-agora" onClick={() => abrir(agora.x.id)}>
          <span className="jornada-agora-ic" aria-hidden="true"><Ic e="👣" cor="#fff" /></span>
          <span className="grow"><small>SEU PRÓXIMO PASSO NA JORNADA</small><b>{agora.p.t}</b><small>para “{agora.x.dados.titulo}” · {agora.p.data < today() ? 'atrasado, sem culpa: dá para hoje?' : `até ${shortDate(agora.p.data)}`}</small></span>
          <span aria-hidden="true">›</span>
        </button>
      ) : ativos.length > 0 && <div className="jornada-agora vazio"><span className="grow small">Nenhum passo traçado ainda. Abra um sonho e peça o mapa até ele.</span></div>}

      <ol className="paradas">
        {paradas.map(({ h, xs }) => (
          <li key={h.id} id={`parada-${h.id}`} className="parada" style={{ '--hc': h.cor } as React.CSSProperties}>
            <div className="parada-cabeca">
              <span className="parada-marco" aria-hidden="true" />
              <b>{h.nome}</b><small>até {prazoTxt(addDays(new Date(), h.dias))}</small>
            </div>
            <div className="parada-corpo">
              {xs.length > 0 && <div className="parada-sonhos">{xs.map((x) => <CartaoSonho key={x.id} s={x} onAbrir={() => abrir(x.id)} />)}</div>}
              {novo?.horizonte === h.id ? (
                <form className="mural-novo" onSubmit={async (e) => { e.preventDefault(); if (novo.titulo.trim()) await criar(novo.titulo.trim(), h.id); }}>
                  <input autoFocus className="input" placeholder={`Qual sonho para ${h.nome}?`} value={novo.titulo} onChange={(e) => setNovo({ ...novo, titulo: e.target.value })} />
                  <div className="row" style={{ gap: 6 }}><button className="btn primary">Pôr na jornada</button><button type="button" className="btn ghost" onClick={() => setNovo(null)}>Cancelar</button></div>
                </form>
              ) : <button type="button" className="mural-mais" onClick={() => setNovo({ titulo: '', horizonte: h.id })}>{xs.length ? `+ Outro sonho para ${h.nome}` : `+ Sonhar algo para ${h.nome}`}</button>}
            </div>
          </li>
        ))}
        <li className="parada chegada"><div className="parada-cabeca"><span className="parada-marco" aria-hidden="true"><Ic e="🏁" /></span><b>A vida que você está construindo</b></div></li>
      </ol>
    </section>
  );
}

function CartaoSonho({ s, onAbrir }: { s: Item<Sonho>; onAbrir: () => void }) {
  const d = s.dados;
  const feitos = d.passos.filter((p) => p.feito).length;
  const pct = d.passos.length ? Math.round((feitos / d.passos.length) * 100) : 0;
  const prox = proximoPasso(d);
  const cor = hz(d.horizonte).cor;
  return (
    <button type="button" className="sonho-cartao" onClick={onAbrir}>
      <div className="sonho-capa" style={d.imagem ? { backgroundImage: `url(${d.imagem})` } : { background: `linear-gradient(135deg, ${cor}, color-mix(in srgb, ${cor} 40%, #fff))` }}>{!d.imagem && <Ic e="✨" cor="#fff" size={22} />}</div>
      <div className="sonho-corpo">
        <b>{d.titulo}</b>
        {d.passos.length ? <>
          <small className="sonho-prox">{prox ? <>Próximo: {prox.t}</> : 'Todos os passos feitos. Hora de conquistar!'}</small>
          <div className="row" style={{ gap: 8, flexWrap: 'nowrap' }}><div className="sonho-barra grow"><i style={{ width: `${pct}%`, background: cor }} /></div><small>{feitos}/{d.passos.length}</small></div>
        </> : <small className="sonho-prox">Toque para traçar o mapa até ele</small>}
      </div>
    </button>
  );
}

function PainelSonho({ s, onClose, salvar, apagar, addXp, addTask, pedir, visualizar, desenhando }: { s: Item<Sonho>; onClose: () => void; salvar: (d: Sonho) => Promise<void>; apagar: () => void; addXp: (n: number, r: string) => Promise<void>; addTask: (t: string, e?: Record<string, unknown>) => Promise<void>; pedir: ReturnType<typeof useAssistente>; visualizar: () => void; desenhando: boolean }) {
  const d = s.dados;
  const [porque, setPorque] = useState(d.porque || '');
  const [url, setUrl] = useState('');
  const [mapeando, setMapeando] = useState(false);
  const arquivo = useRef<HTMLInputElement>(null);
  const prazo = ymd(addDays(new Date(s.created_at), hz(d.horizonte).dias));
  useEffect(() => { const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); }; window.addEventListener('keydown', esc); return () => window.removeEventListener('keydown', esc); }, [onClose]);
  const mexer = (p: Partial<Sonho>) => salvar({ ...d, porque, ...p });
  const mapa = () => {
    setMapeando(true);
    trabalhar('Seu coach está traçando o mapa', ['Entendendo o seu sonho…', 'Desenhando a rota até ele…', 'Colocando datas nos marcos…'], () => pedir('mapa_sonho', JSON.stringify({ sonho: d.titulo, porque, horizonte: hz(d.horizonte).nome, prazo, passos_que_ja_tem: d.passos.map((p) => p.t) })),
      async (r) => {
        const novos = r.novas.map((n) => ({ t: n.titulo, data: n.data || '', feito: false }));
        await salvar({ ...d, porque, passos: [...d.passos, ...novos].sort((a, b) => (a.data || '9').localeCompare(b.data || '9')), perguntas: r.subtarefas, provocacao: r.texto });
        setMapeando(false);
        return { resumo: `Mapa pronto: ${novos.length} marcos até "${d.titulo}".` };
      }, { sumirEm: 4000, aoErrar: () => { setMapeando(false); return {}; } }).catch(() => setMapeando(false));
  };
  const virarTarefa = async (i: number) => {
    const p = d.passos[i];
    await addTask(p.t, { due_date: p.data || null, list: 'Sonhos', source: 'coach' });
    await mexer({ passos: d.passos.map((x, j) => (j === i ? { ...x, virouTarefa: true } : x)) });
  };
  const todasViram = async () => {
    let n = 0;
    for (const p of d.passos) if (!p.feito && !p.virouTarefa) { await addTask(p.t, { due_date: p.data || null, list: 'Sonhos', source: 'coach' }); n++; }
    await mexer({ passos: d.passos.map((x) => (x.feito ? x : { ...x, virouTarefa: true })) });
    toast(`🚀 ${n} ${n === 1 ? 'passo virou tarefa' : 'passos viraram tarefas'}, com data`);
  };
  return (
    <div className="overlay painel-fundo" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal painel sonho-painel" role="dialog" aria-modal="true" aria-label={d.titulo}>
        <div className="sonho-banner" style={d.imagem ? { backgroundImage: `url(${d.imagem})` } : { background: `linear-gradient(135deg, ${hz(d.horizonte).cor}, color-mix(in srgb, ${hz(d.horizonte).cor} 40%, #fff))` }}>
          <button type="button" className="btn pequeno sonho-fechar" onClick={onClose}>✕ Fechar</button>
          <div className="sonho-banner-botoes">
            <button type="button" className="btn pequeno" onClick={() => arquivo.current?.click()}><Ic e="🖼️" /> {d.imagem ? 'Trocar imagem' : 'Pôr imagem'}</button>
            <input ref={arquivo} type="file" accept="image/*" hidden onChange={async (e) => { const f = e.target.files?.[0]; if (f) await mexer({ imagem: await fotoPequena(f) }); }} />
          </div>
        </div>
        <div className="row" style={{ gap: 8 }}>
          <h2 className="h2 grow" style={{ margin: 0 }}>{d.titulo}</h2>
          <span className="chip">{hz(d.horizonte).nome} · até {prazoTxt(new Date(prazo + 'T12:00'))}</span>
        </div>
        {!d.imagem && (
          <form className="row" style={{ gap: 6 }} onSubmit={async (e) => { e.preventDefault(); if (url.trim()) { await mexer({ imagem: url.trim() }); setUrl(''); } }}>
            <input className="input grow" placeholder="Ou cole o link de uma imagem" value={url} onChange={(e) => setUrl(e.target.value)} />
            <button className="btn">Usar</button>
          </form>
        )}
        <label className="col" style={{ gap: 4 }}>
          <span className="label">Por que isso importa para você?</span>
          <textarea className="input" rows={2} value={porque} onChange={(e) => setPorque(e.target.value)} onBlur={() => { if (porque !== (d.porque || '')) mexer({}); }} placeholder="O que muda na sua vida quando chegar lá?" />
        </label>

        <Cena d={d} visualizar={visualizar} desenhando={desenhando} />

        {d.realidade && (
          <div className="coach-mini realidade">
            <b>Prazo realista:</b> {d.realidade.texto}
            {d.realidade.horizonte !== d.horizonte && <div style={{ marginTop: 8 }}><button type="button" className="btn pequeno primary" onClick={() => mexer({ horizonte: d.realidade!.horizonte })}>Mover para {hz(d.realidade.horizonte).nome}</button></div>}
          </div>
        )}
        {d.provocacao && <div className="coach-mini"><b>Coach:</b> {d.provocacao}</div>}
        {d.perguntas && d.perguntas.length > 0 && <div className="coach-mini"><b>Pense nisso:</b><ul>{d.perguntas.map((q) => <li key={q}>{q}</li>)}</ul>
          <button type="button" className="btn pequeno primary" onClick={() => { onClose(); abrirOficina({ titulo: `Responder as perguntas do sonho "${d.titulo}"` }); }}>Responder com o coach</button></div>}
        {(d.reflexoes || []).length > 0 && <div className="coach-mini"><b>O que você já descobriu:</b>{(d.reflexoes || []).map((r, i) => <div key={i} style={{ marginTop: 6 }}><small className="muted">{shortDate(r.data)} · {r.tarefa}</small><p style={{ margin: '2px 0' }}>{r.texto}</p>{r.pontos.length > 0 && <ul>{r.pontos.map((x) => <li key={x}>{x}</li>)}</ul>}</div>)}</div>}

        <div className="row" style={{ gap: 8 }}>
          <h3 className="h2 grow" style={{ margin: 0, fontSize: 18 }}><Ic e="🗺️" /> Mapa até o sonho</h3>
          <button type="button" className="btn primary principal" disabled={mapeando} onClick={mapa}>{d.passos.length ? 'IA, mais marcos' : 'IA, monta o mapa'}</button>
        </div>
        {d.passos.length === 0 && <div className="small muted">A IA cria os marcos com datas, de hoje até o prazo. Você escolhe o que vira tarefa.</div>}
        <ol className="rota">
          {d.passos.map((p, i) => (
            <li key={i} className={p.feito ? 'feito' : ''}>
              <input type="checkbox" aria-label={`Marcar ${p.t}`} checked={p.feito} onChange={async () => { const passos = d.passos.map((x, j) => (j === i ? { ...x, feito: !x.feito } : x)); await mexer({ passos }); if (!p.feito) { await addXp(5, 'Passo de um sonho'); toast('Mais perto do sonho! +5 XP'); } }} />
              <div className="grow" style={{ minWidth: 0 }}>
                <div className="rota-titulo">{p.t}</div>
                <small className="muted">{p.data ? shortDate(p.data) : 'sem data'}{p.virouTarefa ? ' · está nas tarefas' : ''}</small>
              </div>
              {!p.feito && !p.virouTarefa && <button type="button" className="btn link" onClick={() => virarTarefa(i)}>Virar tarefa</button>}
              <button type="button" className="btn link" aria-label={`Tirar ${p.t}`} onClick={() => mexer({ passos: d.passos.filter((_, j) => j !== i) })}>✕</button>
            </li>
          ))}
          <li className="rota-fim"><span aria-hidden="true"><Ic e="🏁" /></span><b>{d.titulo}</b></li>
        </ol>
        {d.passos.some((p) => !p.feito && !p.virouTarefa) && <button type="button" className="btn" onClick={todasViram}>Todos os passos viram tarefas</button>}

        <div className="row" style={{ gap: 8, marginTop: 6 }}>
          <button type="button" className="btn grow" onClick={async () => { await mexer({ conquistado: today() }); await addXp(50, 'Sonho conquistado'); toast('🏆 Sonho conquistado! +50 XP. Que orgulho!'); onClose(); }}><Ic e="🏆" /> Conquistei!</button>
          <button type="button" className="btn link" onClick={apagar}>Tirar do mural</button>
        </div>
      </div>
    </div>
  );
}

// O sonho visto por dentro: a cena escrita pelo coach e os detalhes para imaginar.
function Cena({ d, visualizar, desenhando }: { d: Sonho; visualizar: () => void; desenhando: boolean }) {
  return (
    <div className="coach-mini sonho-cena">
      <div className="row" style={{ gap: 8 }}>
        <b className="grow"><Ic e="🖼️" /> {d.cena?.legenda || 'Como vai ser quando chegar lá'}</b>
        <button type="button" className="btn pequeno" disabled={desenhando} onClick={visualizar}>{desenhando ? 'Imaginando…' : d.cena ? 'Ver de novo' : 'Visualizar com o coach'}</button>
      </div>
      {d.cena ? <>
        <p style={{ margin: '6px 0' }}>{d.cena.texto}</p>
        {d.cena.detalhes.length > 0 && <ul>{d.cena.detalhes.map((x) => <li key={x}>{x}</li>)}</ul>}
      </> : <small className="muted">O coach descreve o sonho realizado, com detalhes, para você ver por dentro.</small>}
    </div>
  );
}

// Oficina dos sonhos: onde tarefas e compromissos de sonho são feitos dentro do app.
// O coach conduz com perguntas de múltipla escolha (e espaço para escrever do seu jeito) até concluir.
type Linha = { t: string; h: string };
type Troca = { pergunta: string; resposta: string };
type Ref = { data: string; tarefa: string; texto: string; pontos: string[] };
function Oficina({ tarefa, tituloLivre, pedir, criar, sonhos, visualizar, desenhando, concluir, guardarReflexao, abrirSonho, onClose }: {
  tarefa?: import('../store').Task; tituloLivre?: string; pedir: ReturnType<typeof useAssistente>; criar: (t: string, h: string, p?: string) => Promise<Item<Sonho>>;
  sonhos: Item<Sonho>[]; visualizar: (id: string) => void; desenhando: string | null; concluir: (t: import('../store').Task, notas?: string) => Promise<void>;
  guardarReflexao: (tituloSonho: string, r: Ref) => Promise<boolean>; abrirSonho: (id: string) => void; onClose: () => void;
}) {
  const original = tarefa?.title || tituloLivre || '';
  const titulo = original ? semPapel(original) : 'Escrever meus sonhos';
  const escrever = !original || pedeEscreverSonhos(original);
  const n = quantosSonhos(original);
  const [linhas, setLinhas] = useState<Linha[]>(() => Array.from({ length: escrever ? n : 0 }, () => ({ t: '', h: '1a' })));
  const [porques, setPorques] = useState<string[]>([]);
  const [hist, setHist] = useState<Troca[]>([]);
  const [atual, setAtual] = useState<RespostaIA | null>(null);
  const [opcao, setOpcao] = useState('');
  const [extra, setExtra] = useState('');
  const [pensando, setPensando] = useState(false);
  const [criados, setCriados] = useState<string[]>([]);
  const [fim, setFim] = useState(false);
  useEffect(() => { const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); }; window.addEventListener('keydown', esc); return () => window.removeEventListener('keydown', esc); }, [onClose]);
  const mudar = (i: number, p: Partial<Linha>) => setLinhas(linhas.map((l, j) => (j === i ? { ...l, ...p } : l)));
  const escritas = linhas.filter((l) => l.t.trim());
  const pronto = atual?.escolha === 'pronto';

  const perguntar = (h: Troca[], terminar = false) => {
    setPensando(true);
    const dados = { tarefa: original || titulo, escrever_sonhos: escrever, quantos: n, terminar, ja_escrito: linhas.map((l) => l.t.trim()).filter(Boolean), respostas: h,
      sonhos_do_mural: sonhos.filter((x) => !x.dados.conquistado).map((x) => ({ titulo: x.dados.titulo, horizonte: hz(x.dados.horizonte).nome, porque: x.dados.porque || '', perguntas_em_aberto: x.dados.perguntas || [] })) };
    trabalhar('Seu coach está pensando', ['Lendo as suas respostas…', terminar ? 'Juntando tudo…' : 'Preparando a próxima pergunta…'], () => pedir('oficina_guia', JSON.stringify(dados)),
      (r) => { setAtual(r); setOpcao(''); setExtra(''); setPensando(false); return { resumo: r.escolha === 'pronto' ? 'O coach juntou as suas respostas.' : 'Nova pergunta na oficina.' }; },
      { sumirEm: 2500, aoErrar: () => { setPensando(false); return {}; } }).catch(() => setPensando(false));
  };
  // Começa sozinho: a primeira pergunta já aparece ao abrir.
  const comecou = useRef(false);
  useEffect(() => { if (!comecou.current) { comecou.current = true; perguntar([]); } }); // eslint-disable-line react-hooks/exhaustive-deps

  const responder = () => {
    const p = atual?.perguntas[0]; if (!p) return;
    const resposta = [opcao, extra.trim()].filter(Boolean).join('. ');
    if (!resposta) return;
    const h = [...hist, { pergunta: p.pergunta, resposta }];
    setHist(h); perguntar(h);
  };
  const usar = (x: NonNullable<RespostaIA['sonhos']>[number]) => {
    const idx = linhas.findIndex((l) => !l.t.trim());
    const novo = { t: x.titulo, h: HORIZONTES.some((hh) => hh.id === x.horizonte) ? x.horizonte : '1a' };
    const ls = idx >= 0 ? linhas.map((l, j) => (j === idx ? novo : l)) : [...linhas, novo];
    const ps = [...porques]; ps[idx >= 0 ? idx : ls.length - 1] = x.porque; setPorques(ps); setLinhas(ls);
  };
  const usarTodos = () => {
    const xs = atual?.sonhos || []; if (!xs.length) return;
    const restantes = linhas.filter((l) => l.t.trim());
    const novas = xs.map((x) => ({ t: x.titulo, h: HORIZONTES.some((hh) => hh.id === x.horizonte) ? x.horizonte : '1a' }));
    const ls = [...restantes, ...novas].slice(0, Math.max(n, restantes.length));
    setPorques([...restantes.map((_, i) => porques[i] || ''), ...xs.map((x) => x.porque)]); setLinhas(ls);
  };
  const reflexao = (): Ref => ({ data: today(), tarefa: titulo, texto: atual?.texto || '', pontos: atual?.subtarefas || [] });
  const notas = () => (pronto ? `Feita no Mural com o coach:\n${atual?.texto}\n${(atual?.subtarefas || []).map((x) => `• ${x}`).join('\n')}` : '');
  const porNoMural = async () => {
    const ids: string[] = [];
    for (let i = 0; i < linhas.length; i++) { const l = linhas[i]; if (l.t.trim()) ids.push((await criar(l.t.trim(), l.h, porques[i] || '')).id); }
    setCriados(ids);
    if (pronto && atual?.titulo) await guardarReflexao(atual.titulo, reflexao());
    if (tarefa) await concluir(tarefa, notas());
  };
  const concluirSemSonhos = async () => {
    const guardou = pronto && atual?.titulo ? await guardarReflexao(atual.titulo, reflexao()) : false;
    if (tarefa) await concluir(tarefa, notas());
    else toast(guardou ? `Guardado no sonho "${atual?.titulo}".` : 'Pronto! Boa conversa com o seu coach.');
    setFim(true);
  };
  const feitos = criados.map((id) => sonhos.find((x) => x.id === id)).filter(Boolean) as Item<Sonho>[];
  const p = atual?.perguntas[0];

  return (
    <div className="overlay painel-fundo" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal painel sonho-painel oficina" role="dialog" aria-modal="true" aria-label="Oficina dos sonhos">
        <div className="row" style={{ gap: 8 }}>
          <div className="grow"><div className="coach-label">OFICINA DOS SONHOS</div><h2 className="h2" style={{ margin: 0 }}>{titulo}</h2></div>
          <button type="button" className="btn pequeno" onClick={onClose}>✕ Fechar</button>
        </div>

        {criados.length > 0 ? <>
          <p className="small" style={{ margin: 0 }}>{feitos.length} {feitos.length === 1 ? 'sonho entrou' : 'sonhos entraram'} na sua jornada{tarefa ? ' e a tarefa foi concluída' : ''}. Agora veja cada um realizado: o coach descreve a cena com detalhes.</p>
          <div className="col" style={{ gap: 10 }}>
            {feitos.map((x) => (
              <div key={x.id} className="oficina-feito">
                {x.dados.imagem && <img src={x.dados.imagem} alt={x.dados.titulo} />}
                <div className="row" style={{ gap: 8 }}><b className="grow">{x.dados.titulo}</b><button type="button" className="btn link" onClick={() => abrirSonho(x.id)}>Abrir ›</button></div>
                <Cena d={x.dados} visualizar={() => visualizar(x.id)} desenhando={desenhando === x.id} />
              </div>
            ))}
          </div>
          <button type="button" className="btn primary" onClick={onClose}>Pronto</button>
        </> : fim ? <>
          <div className="coach-mini"><b>Feito!</b> {atual?.texto}</div>
          <button type="button" className="btn primary" onClick={onClose}>Voltar ao mural</button>
        </> : <>
          {hist.length > 0 && (
            <ol className="oficina-hist">{hist.map((h, i) => <li key={i}><small className="muted">{h.pergunta}</small><span>{h.resposta}</span></li>)}</ol>
          )}

          <div className="coach-mini oficina-pergunta" aria-live="polite">
            {!atual ? <span className="muted">{pensando ? 'O coach está preparando a primeira pergunta…' : 'Abrindo a conversa…'}</span> : <>
              {atual.texto && !pronto && <p style={{ margin: '0 0 8px' }}>{atual.texto}</p>}
              {pronto ? <>
                <b>O que ficou claro:</b>
                <p style={{ margin: '4px 0' }}>{atual.texto}</p>
                {atual.subtarefas.length > 0 && <ul>{atual.subtarefas.map((x) => <li key={x}>{x}</li>)}</ul>}
                {escrever && (atual.sonhos || []).length > 0 && <div className="col" style={{ gap: 6, marginTop: 8 }}>
                  <div className="row" style={{ gap: 8 }}><b className="grow">Seus sonhos, do jeito que você falou</b><button type="button" className="coach-opcao" onClick={usarTodos}>Usar todos</button></div>
                  {(atual.sonhos || []).map((x, k) => (
                    <div key={x.titulo + k} className="coach-nova">
                      <span className="grow"><b>{x.titulo}</b> <small>· {hz(x.horizonte).nome}</small><br /><small>{x.porque}</small></span>
                      <button type="button" className="coach-opcao" onClick={() => usar(x)}>Usar</button>
                    </div>
                  ))}
                </div>}
                <button type="button" className="btn link" disabled={pensando} onClick={() => { setAtual(null); perguntar(hist); }}>Quero mais perguntas</button>
              </> : p && <>
                <b className="oficina-q">{p.pergunta}</b>
                <div className="oficina-opcoes" role="radiogroup" aria-label={p.pergunta}>
                  {p.opcoes.map((o) => <button key={o} type="button" role="radio" aria-checked={opcao === o} className={`coach-opcao ${opcao === o ? 'on' : ''}`} disabled={pensando} onClick={() => setOpcao(opcao === o ? '' : o)}>{o}</button>)}
                </div>
                <textarea className="input" rows={2} placeholder={opcao ? 'Quer completar? Escreva aqui (opcional)' : 'Ou escreva do seu jeito'} value={extra} onChange={(e) => setExtra(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); responder(); } }} />
                <div className="row" style={{ gap: 8 }}>
                  <button type="button" className="btn primary grow" disabled={pensando || (!opcao && !extra.trim())} onClick={responder}>{pensando ? 'O coach está pensando…' : 'Responder'}</button>
                  {hist.length >= 2 && <button type="button" className="btn" disabled={pensando} onClick={() => perguntar(hist, true)}>Já dá para concluir</button>}
                </div>
              </>}
            </>}
          </div>

          {escrever && <>
            <div className="coach-label" style={{ marginTop: 4 }}>SEUS SONHOS</div>
            <ol className="oficina-linhas">
              {linhas.map((l, i) => (
                <li key={i}>
                  <input className="input grow" placeholder={['Ex.: morar perto da praia', 'Ex.: viajar com a família', 'Ex.: ter meu próprio negócio'][i % 3]} value={l.t} onChange={(e) => mudar(i, { t: e.target.value })} />
                  <select className="input" aria-label="Prazo" value={l.h} onChange={(e) => mudar(i, { h: e.target.value })}>{HORIZONTES.map((h) => <option key={h.id} value={h.id}>{h.nome}</option>)}</select>
                  {linhas.length > 1 && <button type="button" className="btn link" aria-label="Tirar linha" onClick={() => { setLinhas(linhas.filter((_, j) => j !== i)); setPorques(porques.filter((_, j) => j !== i)); }}>✕</button>}
                </li>
              ))}
            </ol>
            <button type="button" className="mural-mais" onClick={() => setLinhas([...linhas, { t: '', h: '1a' }])}>+ Mais um sonho</button>
            <button type="button" className="btn primary" disabled={!escritas.length} onClick={porNoMural}>Pôr no mural{tarefa ? ' e concluir a tarefa' : ''}</button>
          </>}
          {!escrever && pronto && <button type="button" className="btn primary" onClick={concluirSemSonhos}>{tarefa ? 'Concluir a tarefa' : 'Guardar e concluir'}</button>}
        </>}
      </div>
    </div>
  );
}
