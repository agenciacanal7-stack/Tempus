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
import { fotoPequena } from './Gaveta';
import { addDays, shortDate, today, ymd } from '../dates';

// Mural de sonhos: sonhos por horizonte, cada um com imagem e um mapa até ele.
// A IA age como coach: provoca, faz sonhar maior e transforma sonho em tarefa com data.

type Passo = { t: string; data: string; feito: boolean; virouTarefa?: boolean };
export type Sonho = { titulo: string; horizonte: string; imagem?: string; porque?: string; passos: Passo[]; perguntas?: string[]; provocacao?: string; conquistado?: string; realidade?: { texto: string; horizonte: string } };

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
const lerCoach = (): Coach | null => { try { return JSON.parse(localStorage.getItem('tempus.coach') || 'null'); } catch { return null; } };

export function Sonhos() {
  const sonhos = useItens<Sonho>('sonho');
  const pedir = useAssistente();
  const { addTask, addXp } = useTempus();
  const { mascote } = useMascote();
  const [coach, setCoach] = useState<Coach | null>(lerCoach);
  const [pensando, setPensando] = useState(false);
  const [maiores, setMaiores] = useState<RespostaIA['sonhos']>([]);
  const [aberto, setAberto] = useState<string | null>(null);
  const [novo, setNovo] = useState<{ titulo: string; horizonte: string } | null>(null);
  const [novasOn, setNovasOn] = useState<boolean[]>([]);
  const ativos = sonhos.itens.filter((x) => !x.dados.conquistado);
  const conquistados = sonhos.itens.filter((x) => x.dados.conquistado);

  const guardarCoach = (c: Coach) => { localStorage.setItem('tempus.coach', JSON.stringify(c)); setCoach(c); setNovasOn(c.r.novas.map(() => true)); };
  const provocar = () => {
    if (pensando) return;
    setPensando(true);
    trabalhar('Seu coach está pensando', ['Lendo os seus sonhos…', 'Olhando a sua semana…', 'Preparando uma provocação…'], () => pedir('mural', resumo(sonhos.itens)),
      (r) => { guardarCoach({ data: today(), r }); setPensando(false); return { resumo: 'Seu coach deixou uma provocação no mural.' }; },
      { sumirEm: 3500, aoErrar: () => { setPensando(false); return {}; } }).catch(() => setPensando(false));
  };
  // Uma provocação nova por dia, sozinha, ao abrir o mural.
  const pediuHoje = useRef(false);
  useEffect(() => {
    if (!sonhos.pronto || pediuHoje.current) return;
    pediuHoje.current = true;
    if (!coach || coach.data !== today()) provocar();
    else setNovasOn(coach.r.novas.map(() => true));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sonhos.pronto]);

  const sonharMaior = () => trabalhar('Seu coach está sonhando junto', ['Olhando o que você já sonha…', 'Pensando grande…', 'Escolhendo sonhos ousados…'], () => pedir('sonhar_maior', resumo(sonhos.itens)),
    (r) => { setMaiores(r.sonhos || []); return { resumo: `${(r.sonhos || []).length} sonhos maiores esperando no mural.` }; }, { sumirEm: 3500 }).catch(() => {});

  const responder = (pergunta: string, opcao: string) => {
    if (!coach) return;
    guardarCoach({ ...coach, resposta: opcao });
    trabalhar('Seu coach está ouvindo', ['Lendo a sua resposta…', 'Pensando no próximo passo…'], () => pedir('conversa', `No mural de sonhos, meu coach perguntou: "${pergunta}". Eu respondi: "${opcao}". Responda como meu coach: reconheça, provoque um pouco mais e me dê um próximo passo concreto.`),
      (r) => { const c = lerCoach(); if (c) guardarCoach({ ...c, resposta: opcao, r: { ...c.r, texto: `${c.r.texto}\n\n${r.texto}`, novas: [...c.r.novas, ...r.novas] } }); return { resumo: 'Seu coach respondeu no mural.' }; }, { sumirEm: 3500 }).catch(() => {});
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
      <Titulo id="sonhos" acoes={<Help label="Como funciona o mural?">Escreva sonhos para 1 mês, 3 meses, 6 meses, 1 ano e 5 anos. Toque num sonho para pôr uma imagem e pedir à IA o mapa até ele. O coach provoca você todo dia e sugere tarefas com data: você escolhe quais entram na sua lista.</Help>} />

      <section className="coach" aria-label="Seu coach">
        <div className="coach-mascote">{mascote !== 'nenhum' ? <MascoteSVG id={mascote} size={64} /> : <span style={{ fontSize: 40 }}>🚀</span>}</div>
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
                  <span className="grow">{n.titulo}</span>
                  <small>{n.data ? shortDate(n.data) : 'sem data'}{n.duracao_min ? ` · ${n.duracao_min} min` : ''}</small>
                </label>
              ))}
              <button type="button" className="btn coach-btn-principal" disabled={!novasOn.some(Boolean)} onClick={colocarNovas}>Colocar nas minhas tarefas</button>
            </div>
          )}
          {coach?.r.sonhos && coach.r.sonhos.length > 0 && ativos.length === 0 && <Sugeridos lista={coach.r.sonhos} criar={criar} />}
          <div className="row" style={{ gap: 8 }}>
            <button type="button" className="coach-acao" disabled={pensando} onClick={provocar}>↻ Me provoca de novo</button>
            <button type="button" className="coach-acao" onClick={sonharMaior}><Ic e="🚀" /> Quero sonhar maior</button>
          </div>
          {maiores && maiores.length > 0 && <Sugeridos lista={maiores} criar={async (t, h, p) => { await criar(t, h, p); setMaiores(maiores.filter((x) => x.titulo !== t)); }} />}
        </div>
      </section>

      <div className="mural" role="list">
        {HORIZONTES.map((h) => {
          const xs = ativos.filter((x) => x.dados.horizonte === h.id);
          return (
            <section key={h.id} className="mural-coluna" role="listitem" aria-label={`Sonhos para ${h.nome}`}>
              <div className="mural-cabeca" style={{ borderColor: h.cor }}><b>{h.nome}</b><small>até {prazoTxt(addDays(new Date(), h.dias))}</small></div>
              {xs.map((x) => <CartaoSonho key={x.id} s={x} onAbrir={() => setAberto(x.id)} />)}
              {novo?.horizonte === h.id ? (
                <form className="mural-novo" onSubmit={async (e) => { e.preventDefault(); if (!novo.titulo.trim()) return; const it = await criar(novo.titulo.trim(), h.id); setNovo(null); setAberto(it.id); }}>
                  <input autoFocus className="input" placeholder="Qual é o sonho?" value={novo.titulo} onChange={(e) => setNovo({ ...novo, titulo: e.target.value })} />
                  <div className="row" style={{ gap: 6 }}><button className="btn primary">Pôr no mural</button><button type="button" className="btn ghost" onClick={() => setNovo(null)}>Cancelar</button></div>
                </form>
              ) : <button type="button" className="mural-mais" onClick={() => setNovo({ titulo: '', horizonte: h.id })}>+ Novo sonho</button>}
            </section>
          );
        })}
      </div>

      {conquistados.length > 0 && (
        <details className="card col">
          <summary className="h2" style={{ cursor: 'pointer' }}><Ic e="🏆" /> Sonhos conquistados ({conquistados.length})</summary>
          {conquistados.map((x) => <div key={x.id} className="row small" style={{ padding: '6px 0' }}><span className="grow"><Ic e="🏆" /> {x.dados.titulo}</span><span className="muted">{shortDate(x.dados.conquistado as string)}</span></div>)}
        </details>
      )}

      {aberto && (() => { const s = sonhos.itens.find((x) => x.id === aberto); return s ? <PainelSonho s={s} onClose={() => setAberto(null)} salvar={(d) => sonhos.salvar(s.id, d)} apagar={() => { sonhos.apagar(s.id); setAberto(null); }} addXp={addXp} addTask={addTask} pedir={pedir} /> : null; })()}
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

function CartaoSonho({ s, onAbrir }: { s: Item<Sonho>; onAbrir: () => void }) {
  const d = s.dados;
  const feitos = d.passos.filter((p) => p.feito).length;
  const pct = d.passos.length ? Math.round((feitos / d.passos.length) * 100) : 0;
  return (
    <button type="button" className="sonho-cartao" onClick={onAbrir}>
      <div className="sonho-capa" style={d.imagem ? { backgroundImage: `url(${d.imagem})` } : { background: `linear-gradient(135deg, ${hz(d.horizonte).cor}, color-mix(in srgb, ${hz(d.horizonte).cor} 40%, #fff))` }}>{!d.imagem && <span aria-hidden="true">✨</span>}</div>
      <div className="sonho-corpo">
        <b>{d.titulo}</b>
        {d.passos.length ? <><div className="sonho-barra"><i style={{ width: `${pct}%` }} /></div><small>{feitos} de {d.passos.length} passos</small></> : <small>Toque para traçar o mapa</small>}
      </div>
    </button>
  );
}

function PainelSonho({ s, onClose, salvar, apagar, addXp, addTask, pedir }: { s: Item<Sonho>; onClose: () => void; salvar: (d: Sonho) => Promise<void>; apagar: () => void; addXp: (n: number, r: string) => Promise<void>; addTask: (t: string, e?: Record<string, unknown>) => Promise<void>; pedir: ReturnType<typeof useAssistente> }) {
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

        {d.realidade && (
          <div className="coach-mini realidade">
            <b>Prazo realista:</b> {d.realidade.texto}
            {d.realidade.horizonte !== d.horizonte && <div style={{ marginTop: 8 }}><button type="button" className="btn pequeno primary" onClick={() => mexer({ horizonte: d.realidade!.horizonte })}>Mover para {hz(d.realidade.horizonte).nome}</button></div>}
          </div>
        )}
        {d.provocacao && <div className="coach-mini"><b>Coach:</b> {d.provocacao}</div>}
        {d.perguntas && d.perguntas.length > 0 && <div className="coach-mini"><b>Pense nisso:</b><ul>{d.perguntas.map((q) => <li key={q}>{q}</li>)}</ul></div>}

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
