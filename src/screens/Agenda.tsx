import { Ic, comIcone } from '../components/Ic';
import { BotaoMural } from '../components/BotaoMural';
import { eventoDoMural } from '../mural';
import { Titulo } from '../components/Titulo';
import { useState } from 'react';
import { useTempus, openTasks, tarefaNoDia, eventoGoogleNoDia, contarDiasPeriodo, type Task } from '../store';
import { TaskRow } from '../components/TaskRow';
import { TaskView } from '../components/TaskView';
import { toast } from '../components/Toast';
import { listaVisual } from '../listas';
import { addDays, shortDate, ymd } from '../dates';
import { useItens } from '../itens';
import { type Aniversario, faltam, proximo, salvarAniversario } from '../aniversarios';
import { useAssistente, type RespostaIA } from '../ia';
import { trabalhar } from '../iaTrabalho';
import { Vazio } from '../components/Vazio';
import { remediosDoDia } from '../cuidados';
import { estadoAgendaGoogle } from '../agendaEstado';
import { connectGoogle } from '../google';
import { useHojeLocal } from '../useHojeLocal';
import { HoraPicker } from '../components/HoraPicker';

const DIAS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

export function Agenda() {
  const { tasks, events, google, reloadGoogle, updateTask, addTask, settings } = useTempus();
  const open = openTasks(tasks);
  const [vista, setVistaState] = useState<string>(() => localStorage.getItem('tempus.agenda') || 'lista');
  const setVista = (v: string) => { setVistaState(v); localStorage.setItem('tempus.agenda', v); };
  const [base, setBase] = useState(() => new Date());
  const [editar, setEditar] = useState<Task | null>(null);
  const [sobre, setSobre] = useState('');
  const d0 = useHojeLocal();
  const agendaGoogle = estadoAgendaGoogle(google);
  const [criando, setCriando] = useState<null | 'compromisso' | 'nota'>(null);
  const [novoTitulo, setNovoTitulo] = useState('');
  const [novaData, setNovaData] = useState(() => ymd(new Date()));
  const [novaHora, setNovaHora] = useState('');
  const salvarRapido = async () => {
    const t = novoTitulo.trim();
    if (!t || !criando) return;
    if (criando === 'nota') {
      await addTask(t, { kind: 'nota', due_date: null, due_time: null });
      toast('Nota salva');
    } else {
      await addTask(t, { kind: 'compromisso', due_date: novaData || ymd(new Date()), due_time: novaHora || null });
      toast('Compromisso criado na agenda');
    }
    setNovoTitulo('');
    setNovaHora('');
    setCriando(null);
  };

  const mover = async (id: string, dia: string) => {
    const t = tasks.find((x) => x.id === id);
    if (!t || t.due_date === dia) return;
    let novoEnd = t.end_date || null;
    if (t.due_date && t.end_date && t.end_date > t.due_date) {
      const span = contarDiasPeriodo(t.due_date, t.end_date) - 1;
      const [y, m, dd] = dia.split('-').map(Number);
      novoEnd = ymd(addDays(new Date(y, m - 1, dd, 12, 0, 0), span));
    }
    await updateTask(id, { due_date: dia, ...(t.end_date ? { end_date: novoEnd } : {}) });
    toast(`Movida para ${shortDate(dia).toLowerCase()}`, { label: 'Desfazer', run: () => updateTask(id, { due_date: t.due_date, ...(t.end_date ? { end_date: t.end_date } : {}) }) });
  };
  const alvo = (dia: string) => ({
    onDragOver: (e: React.DragEvent) => { e.preventDefault(); setSobre(dia); },
    onDragLeave: () => setSobre(''),
    onDrop: (e: React.DragEvent) => { e.preventDefault(); setSobre(''); const id = e.dataTransfer.getData('text/tempus'); if (id) mover(id, dia); },
  });
  const Chip = ({ t }: { t: Task }) => (
    <button type="button" className="chip-tarefa" draggable onDragStart={(e) => e.dataTransfer.setData('text/tempus', t.id)} onClick={() => setEditar(t)} style={{ borderLeftColor: listaVisual(t.list).cor }} title="Arraste para outro dia ou toque para ver">
      {t.all_day ? <b>Dia </b> : t.due_time ? <b>{t.due_time.slice(0, 5)} </b> : null}{t.title}
    </button>
  );
  const doDia = (d: string) => open.filter((t) => tarefaNoDia(t, d)).sort((a, b) => (a.all_day ? '00:00' : a.due_time || '99').localeCompare(b.all_day ? '00:00' : b.due_time || '99'));
  const anivs = useItens<Aniversario>('aniversario');
  const niver = (d: string) => anivs.itens.filter((a) => a.dados.dia === d.slice(5)).map((a) => ({ id: 'niver-' + a.id, title: `🎂 ${a.dados.nome}`, time: null as string | null }));
  // Os do Google com o mesmo nome não aparecem duas vezes.
  // Remédios de cada dia (pelos dias da semana escolhidos em Ajustes).
  const remDia = (d: string) => { const [y, m, dd] = d.split('-').map(Number); return remediosDoDia(settings.remedios || [], new Date(y, m - 1, dd)); };
  const evDia = (d: string) => {
    const n = niver(d);
    if (!agendaGoogle.eventosConsultados) return n;
    return [...n, ...events.filter((e) => eventoGoogleNoDia(e, d) && !n.some((x) => e.title.includes(x.title.slice(3))))];
  };

  // Semana começando no domingo da data base; mês com semanas completas.
  const inicioSemana = addDays(base, -base.getDay());
  const semana = Array.from({ length: 7 }, (_, i) => ymd(addDays(inicioSemana, i)));
  const primeiro = new Date(base.getFullYear(), base.getMonth(), 1);
  const inicioMes = addDays(primeiro, -primeiro.getDay());
  const mes = Array.from({ length: 42 }, (_, i) => addDays(inicioMes, i));
  const nomeMes = base.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
  const passo = (n: number) => { const d = new Date(base); if (vista === 'mes') d.setMonth(d.getMonth() + n); else d.setDate(d.getDate() + 7 * n); setBase(d); };

  return (
    <>
      <Titulo id="agenda" extra={<>{agendaGoogle.status === 'conectado' ? 'Com os eventos do seu Google Agenda.' : 'Mostrando sua agenda salva no Dito.'} {vista !== 'lista' && 'Arraste uma tarefa para mudar o dia.'}</>} />
      {agendaGoogle.status !== 'conectado' && (
        <div className="row card" style={{ gap: 10, padding: '10px 14px', alignItems: 'center' }}>
          <span className={agendaGoogle.status === 'erro' || agendaGoogle.status === 'expirado' ? 'warn grow' : 'muted grow'}>
            {agendaGoogle.titulo}{agendaGoogle.status === 'desconectado' ? ' · seus compromissos do Dito continuam salvos aqui.' : ''}
          </span>
          {agendaGoogle.acao === 'ajustes' && <a className="btn link" href="#ajustes/agenda">Conectar em Ajustes</a>}
          {agendaGoogle.acao === 'reconectar' && <button type="button" className="btn link" onClick={() => connectGoogle().then((r) => { if (r === 'renovado' || r === 'conectado') toast('Google Agenda reconectado!'); else if (r === 'cancelado') toast('Conexão cancelada.'); }).catch((e) => toast(e.message))}>Reconectar</button>}
          {agendaGoogle.acao === 'tentar' && <button type="button" className="btn link" onClick={() => reloadGoogle()}>Tentar novamente</button>}
        </div>
      )}
      <div className="row" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <div className="segmentos">{[['lista', 'Próximos dias'], ['semana', 'Semana'], ['mes', 'Mês']].map(([v, n]) => <button key={v} type="button" className={vista === v ? 'on' : ''} onClick={() => setVista(v)}>{n}</button>)}</div>
        <button type="button" className="btn primary principal" onClick={() => { setCriando(criando === 'compromisso' ? null : 'compromisso'); setNovaData(ymd(new Date())); }}>
          <Ic e="📅" cor="currentColor" /> Novo compromisso
        </button>
        <button type="button" className="btn ghost" onClick={() => setCriando(criando === 'nota' ? null : 'nota')}>
          <Ic e="📝" /> Nova nota
        </button>
        {vista !== 'lista' && (
          <div className="row" style={{ gap: 4, marginLeft: 'auto' }}>
            <button className="btn ghost" onClick={() => passo(-1)} aria-label="Anterior">‹</button>
            <button className="btn ghost" onClick={() => setBase(new Date())}>Hoje</button>
            <button className="btn ghost" onClick={() => passo(1)} aria-label="Próximo">›</button>
            <b style={{ textTransform: 'capitalize', minWidth: 140, textAlign: 'center' }}>{vista === 'mes' ? nomeMes : `${shortDate(semana[0])} – ${shortDate(semana[6])}`}</b>
          </div>
        )}
      </div>

      {criando && (
        <div className="card col" style={{ gap: 10 }}>
          <div className="row" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <input
              className="input grow"
              autoFocus
              value={novoTitulo}
              onChange={(e) => setNovoTitulo(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); salvarRapido(); } if (e.key === 'Escape') setCriando(null); }}
              placeholder={criando === 'nota' ? 'Escreva sua nota…' : 'Título do compromisso…'}
            />
            {criando === 'compromisso' && (
              <>
                <input className="input" type="date" value={novaData} onChange={(e) => setNovaData(e.target.value)} style={{ width: 'auto' }} />
                <HoraPicker value={novaHora} onChange={setNovaHora} rotulo="Horário do compromisso" />
              </>
            )}
            <button type="button" className="btn ghost" disabled={!novoTitulo.trim()} onClick={salvarRapido}>Salvar</button>
            <button type="button" className="btn link" onClick={() => setCriando(null)}>Cancelar</button>
          </div>
        </div>
      )}

      {vista === 'lista' && (
        <div className="grid3">
          {Array.from({ length: 7 }, (_, i) => ymd(addDays(new Date(), i))).map((d) => {
            const ts = doDia(d);
            return (
              <section key={d} className="card col" style={{ gap: 4 }}>
                <h2 className="h2">{shortDate(d)}</h2>
                {evDia(d).map((e) => (
                  <div key={e.id} className="row small" style={{ gap: 8, padding: '6px 0' }}>
                    <span className="muted" style={{ width: 52, fontWeight: 700 }}>{e.time || 'Dia'}</span>
                    <span className="grow">{comIcone(e.title)}</span>
                    {eventoDoMural(e.title) && <BotaoMural titulo={e.title} />}
                  </div>
                ))}
                {remDia(d).map((r) => (
                  <a key={r.key} href="#cuidados" className="row small remedio-agenda" style={{ gap: 8, padding: '6px 0' }}>
                    <span className="muted" style={{ width: 52, fontWeight: 700 }}>{r.hora}</span>
                    <span className="grow"><Ic e="💊" /> {r.nome}{r.dose ? ` · ${r.dose}` : ''}</span>
                  </a>
                ))}
                {ts.map((t) => <TaskRow key={t.id} task={t} />)}
                {!ts.length && !evDia(d).length && !remDia(d).length && (
                  <div className="muted small">
                    {agendaGoogle.podeMostrarLivre ? 'Dia livre de horários' : agendaGoogle.status === 'carregando' ? 'Carregando compromissos…' : 'Sem compromissos no Dito'}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}

      {vista === 'semana' && (
        <div className="semana">
          {semana.map((d, i) => (
            <section key={d} className={`semana-dia ${d === d0 ? 'hoje' : ''} ${sobre === d ? 'sobre' : ''}`} {...alvo(d)}>
              <div className="semana-topo"><span className="small muted">{DIAS[i]}</span><b>{Number(d.slice(8))}</b></div>
              {evDia(d).map((e) => <div key={e.id} className="chip-evento">{e.time ? <b>{e.time} </b> : null}{comIcone(e.title)}</div>)}
              {remDia(d).map((r) => <a key={r.key} href="#cuidados" className="chip-evento chip-remedio"><b>{r.hora} </b><Ic e="💊" /> {r.nome}</a>)}
              {doDia(d).map((t) => <Chip key={t.id} t={t} />)}
            </section>
          ))}
        </div>
      )}

      {vista === 'mes' && (
        <div className="mes">
          {DIAS.map((n) => <div key={n} className="mes-cab small muted">{n}</div>)}
          {mes.map((dt) => {
            const d = ymd(dt);
            const fora = dt.getMonth() !== base.getMonth();
            const ts = doDia(d);
            const ev = evDia(d);
            return (
              <div key={d} className={`mes-dia ${fora ? 'fora' : ''} ${d === d0 ? 'hoje' : ''} ${sobre === d ? 'sobre' : ''}`} {...alvo(d)}>
                <span className="mes-num">{dt.getDate()}</span>
                {ev.slice(0, 2).map((e) => <div key={e.id} className="chip-evento">{e.title}</div>)}
                {ts.slice(0, 3).map((t) => <Chip key={t.id} t={t} />)}
                {ts.length + ev.length > 5 && <span className="small muted">+{ts.length + ev.length - 5}</span>}
              </div>
            );
          })}
        </div>
      )}
      <BuscaIA anivs={anivs.itens.map((a) => `${a.dados.dia.slice(3)}/${a.dados.dia.slice(0, 2)} aniversário de ${a.dados.nome}`)} />
      <Aniversarios lista={anivs.itens} apagar={(id) => anivs.apagar(id)} />
      {editar && <TaskView task={editar} onClose={() => setEditar(null)} />}
    </>
  );
}

// Busca com IA: pergunte do seu jeito ("quando é o dentista?", "aniversários de março").
function BuscaIA({ anivs }: { anivs: string[] }) {
  const pedir = useAssistente();
  const [q, setQ] = useState('');
  const [r, setR] = useState<RespostaIA | null>(null);
  const [buscando, setBuscando] = useState(false);
  const buscar = (e: React.FormEvent) => {
    e.preventDefault();
    if (!q.trim() || buscando) return;
    setBuscando(true);
    trabalhar('IA procurando na agenda', ['Entendendo a pergunta…', 'Procurando nos compromissos…', 'Procurando nas tarefas…'], () => pedir('buscar', `${q.trim()}" (aniversários guardados, dia/mês: ${anivs.join('; ') || 'nenhum'})`),
      (x) => { setR(x); setBuscando(false); return { resumo: (x.achados || []).length ? `Achei ${(x.achados || []).length}.` : 'Não achei nada parecido.' }; },
      { sumirEm: 2500, aoErrar: () => { setBuscando(false); return {}; } }).catch(() => setBuscando(false));
  };
  return (
    <section className="card col" aria-label="Buscar com IA">
      <h2 className="h2"><Ic e="🔎" /> Perguntar à agenda</h2>
      <form className="row" style={{ gap: 8 }} onSubmit={buscar}>
        <input className="input grow" value={q} onChange={(e) => setQ(e.target.value)} placeholder='Ex.: "quando é o dentista?" ou "o que tenho sexta à tarde?"' />
        <button className="btn primary" disabled={buscando}>{buscando ? 'Procurando' : 'Perguntar'}</button>
      </form>
      {r && (
        <div className="col" style={{ gap: 6 }}>
          <div style={{ fontWeight: 700 }}>{r.texto}</div>
          {(r.achados || []).map((a) => <div key={a} className="small achado">{bonito(a.replace(/^\[[^\]]+\]\s*/, ''))}</div>)}
          <button type="button" className="btn link" style={{ alignSelf: 'flex-start' }} onClick={() => { setR(null); setQ(''); }}>Limpar</button>
        </div>
      )}
      <div className="small muted">A IA procura nos compromissos dos próximos dias, nas tarefas e nos aniversários.</div>
    </section>
  );
}

const bonito = (a: string) => a.replace(/^(\d{4}-\d{2}-\d{2})(?: (\d{2}:\d{2}))?/, (_, d: string, h?: string) => `${shortDate(d)}${h ? ` às ${h}` : ''}`);
const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
function Aniversarios({ lista, apagar }: { lista: { id: string; dados: Aniversario }[]; apagar: (id: string) => void }) {
  const [busca, setBusca] = useState('');
  const [nome, setNome] = useState('');
  const [dia, setDia] = useState(1);
  const [mes, setMes] = useState(new Date().getMonth() + 1);
  const [aberto, setAberto] = useState(false);
  const p = (n: number) => String(n).padStart(2, '0');
  const sem = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const filtrados = lista.filter((a) => !busca.trim() || sem(a.dados.nome).includes(sem(busca)) || MESES[Number(a.dados.dia.slice(0, 2)) - 1].startsWith(sem(busca).slice(0, 3))).sort((a, b) => faltam(a.dados.dia) - faltam(b.dados.dia));
  return (
    <section className="card col" aria-label="Aniversários">
      <div className="row" style={{ gap: 8 }}>
        <h2 className="h2 grow"><Ic e="🎂" /> Aniversários</h2>
        <button type="button" className="btn" onClick={() => setAberto(!aberto)}>{aberto ? 'Fechar' : '+ Aniversário'}</button>
      </div>
      <div className="small muted">Fale "aniversário da Ana dia 12 de março" no + Anotar e a IA guarda aqui. Repete todo ano, também no Google Agenda.</div>
      {aberto && (
        <form className="row" style={{ gap: 8 }} onSubmit={async (e) => { e.preventDefault(); if (!nome.trim()) return; try { await salvarAniversario(nome.trim(), `${p(mes)}-${p(dia)}`); toast(`🎂 Guardei o aniversário de ${nome.trim()}`); setNome(''); setAberto(false); } catch (er) { toast(`Não consegui salvar: ${(er as Error).message}`); } }}>
          <input className="input grow" placeholder="Nome" value={nome} onChange={(e) => setNome(e.target.value)} />
          <select className="input" style={{ width: 80 }} value={dia} onChange={(e) => setDia(Number(e.target.value))} aria-label="Dia">{Array.from({ length: 31 }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}</select>
          <select className="input" style={{ width: 96 }} value={mes} onChange={(e) => setMes(Number(e.target.value))} aria-label="Mês">{MESES.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}</select>
          <button className="btn primary">Guardar</button>
        </form>
      )}
      {lista.length > 3 && <input className="input" placeholder="Procurar por nome ou mês" value={busca} onChange={(e) => setBusca(e.target.value)} />}
      {!lista.length && <Vazio desenho="sol" titulo="Nenhum aniversário ainda." texto="Guarde os aniversários de quem você ama. O Dito lembra." />}
      <div className="anivs">
        {filtrados.map((a) => { const f = faltam(a.dados.dia); const dt = proximo(a.dados.dia); return (
          <div key={a.id} className={`aniv ${f === 0 ? 'hoje' : ''}`}>
            <span className="aniv-data"><b>{dt.getDate()}</b><small>{MESES[dt.getMonth()]}</small></span>
            <div className="grow" style={{ minWidth: 0 }}><b>{a.dados.nome}</b><div className="small muted">{f === 0 ? comIcone('🎉 É hoje!') : f === 1 ? 'Amanhã' : `Faltam ${f} dias`}</div></div>
            <button type="button" className="btn link" onClick={() => apagar(a.id)} aria-label={`Tirar ${a.dados.nome}`}>Tirar</button>
          </div>
        ); })}
      </div>
    </section>
  );
}
