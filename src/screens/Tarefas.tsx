import { Ic, comIcone } from '../components/Ic';
import { Titulo } from '../components/Titulo';
import { useState } from 'react';
import { useTempus, openTasks, setAsideTasks, notesOf, type Task } from '../store';
import { Dump } from '../components/Dump';
import { Help } from '../components/Help';
import { TaskRow } from '../components/TaskRow';
import { toast } from '../components/Toast';
import { ListaArrastavel } from '../components/ListaArrastavel';
import { Vazio } from '../components/Vazio';
import { listaVisual } from '../listas';
import { addDays, shortDate, today, ymd } from '../dates';

export function Tarefas() {
  const { tasks, setStatus, deleteTask, updateTask, addTask } = useTempus();
  const guardadas = setAsideTasks(tasks);
  const notas = notesOf(tasks);
  const [list, setList] = useState<string>('Todas');
  const [criando, setCriando] = useState<null | 'tarefa' | 'nota'>(null);
  const [novoTitulo, setNovoTitulo] = useState('');
  const salvarRapido = async () => {
    const t = novoTitulo.trim();
    if (!t || !criando) return;
    if (criando === 'nota') {
      await addTask(t, { kind: 'nota', due_date: null, due_time: null });
      toast('Nota salva');
    } else {
      await addTask(t, { kind: 'tarefa', list: list === 'Todas' ? 'Geral' : list });
      toast('Tarefa criada');
    }
    setNovoTitulo('');
    setCriando(null);
  };
  const open = openTasks(tasks);
  const lists = ['Todas', ...Array.from(new Set(open.map((t) => t.list || 'Geral')))];
  const [filtro, setFiltroState] = useState<string>(() => localStorage.getItem('tempus.filtro') || '');
  const setFiltro = (f: string) => { const n = filtro === f ? '' : f; setFiltroState(n); localStorage.setItem('tempus.filtro', n); };
  const perto = ymd(addDays(new Date(), 3));
  const FILTROS: [string, string, (t: Task) => boolean][] = [
    ['essenciais', '⭐ Essenciais', (t) => t.priority === 'essencial' || t.essential],
    ['rapidas', '⚡ Rápidas (até 15 min)', (t) => !!t.minutes && t.minutes <= 15],
    ['prazo', '⏳ Prazo perto', (t) => !!t.due_date && t.due_date <= perto],
    ['semdata', '📥 Sem data', (t) => !t.due_date],
    ['chatas', '🗝️ Chatas', (t) => (t.tags || []).includes('chata')],
    ['esperar', '🌱 Pode esperar', (t) => t.priority === 'pode_esperar'],
  ];
  const tagsTodas = Array.from(new Set(open.flatMap((t) => t.tags || []))).filter((g) => g !== 'chata').sort();
  const fil = FILTROS.find(([id]) => id === filtro)?.[2] || (filtro.startsWith('#') ? (t: Task) => (t.tags || []).includes(filtro.slice(1)) : () => true);
  const filtered = (list === 'Todas' ? open : open.filter((t) => (t.list || 'Geral') === list)).filter(fil);
  const inbox = filtered.filter((t) => !t.due_date);
  const dated = filtered.filter((t) => t.due_date).sort((a, b) => (a.due_date as string).localeCompare(b.due_date as string) || (a.due_time || '99').localeCompare(b.due_time || '99'));
  const groups: Record<string, typeof dated> = {};
  for (const t of dated) { const k = (t.due_date as string) < today() ? 'atrasadas' : (t.due_date as string); (groups[k] ||= []).push(t); }
  const [abertos, setAbertos] = useState<string[]>([]);
  const [fechados, setFechados] = useState<string[]>([]);
  const chaves = Object.keys(groups);
  const diasPerto = chaves.filter((k) => k !== 'atrasadas').slice(0, 3);
  const visivel = (k: string) => (k === 'atrasadas' || diasPerto.includes(k) || abertos.includes(k)) && !fechados.includes(k);
  const alternar = (k: string) => { if (visivel(k)) { setFechados([...fechados, k]); setAbertos(abertos.filter((x) => x !== k)); } else { setAbertos([...abertos, k]); setFechados(fechados.filter((x) => x !== k)); } };
  const resumo = chaves.filter((k) => !visivel(k));
  const qtd = (n: number) => `${n} ${n === 1 ? 'tarefa' : 'tarefas'}`;

  return (
    <>
      <Titulo id="tarefas" />
      <div className="row" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <button type="button" className="btn primary principal" onClick={() => setCriando(criando === 'tarefa' ? null : 'tarefa')}>
          <Ic e="✓" cor="currentColor" /> Nova tarefa
        </button>
        <button type="button" className="btn ghost" onClick={() => setCriando(criando === 'nota' ? null : 'nota')}>
          <Ic e="📝" /> Nova nota
        </button>
      </div>
      {criando && (
        <div className="card row" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <input
            className="input grow"
            autoFocus
            value={novoTitulo}
            onChange={(e) => setNovoTitulo(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); salvarRapido(); } if (e.key === 'Escape') setCriando(null); }}
            placeholder={criando === 'nota' ? 'Escreva sua nota…' : 'Nova tarefa…'}
          />
          <button type="button" className="btn ghost" disabled={!novoTitulo.trim()} onClick={salvarRapido}>Salvar</button>
          <button type="button" className="btn link" onClick={() => setCriando(null)}>Cancelar</button>
        </div>
      )}
      <div className="pills" style={{ alignItems: 'center' }}>
        {lists.map((l) => <button key={l} className={`btn ${l === list ? 'primary' : ''}`} style={{ minHeight: 40, padding: '8px 14px', borderRadius: 999 }} onClick={() => setList(l)}><Ic e={listaVisual(l).icone} /> {l}</button>)}
        <Help label="Como funcionam as listas?">Toque na tarefa e dê um nome de lista (ex.: Trabalho, Casa).</Help>
      </div>
      <details className="filtros" open={!!filtro}>
        <summary className="small" style={{ cursor: 'pointer', fontWeight: 700 }}><Ic e="🔎" /> Filtros{filtro ? `: ${FILTROS.find(([id]) => id === filtro)?.[1] || filtro}` : ''}</summary>
        <div className="segmentos" style={{ marginTop: 8 }}>
          {FILTROS.map(([id, nome]) => <button key={id} type="button" className={filtro === id ? 'on' : ''} onClick={() => setFiltro(id)}>{comIcone(nome)}</button>)}
          {tagsTodas.map((g) => <button key={g} type="button" className={filtro === '#' + g ? 'on' : ''} onClick={() => setFiltro('#' + g)}>#{g}</button>)}
        </div>
      </details>
      <section className="card col">
        <div className="row" style={{ gap: 8 }}><h2 className="h2 grow">Caixa de entrada</h2><Help label="O que é a caixa de entrada?">Tarefas sem data ficam aqui até você escolher um dia.</Help></div>
        <ListaArrastavel chave="tarefas:inbox" tarefas={inbox} entrar={(t) => updateTask(t.id, { due_date: null, due_time: null })} vazio={<Vazio desenho="folha" titulo="Caixa vazia. Que paz." texto="Quando algo vier à cabeça, anote. Para tirar a data de uma tarefa, arraste ela para cá." />} />
      </section>
      {chaves.filter(visivel).map((k) => { const ts = groups[k]; return (
        <section key={k} className="card col">
          <button type="button" className="dia-cabeca" onClick={() => alternar(k)} aria-expanded="true">
            <h2 className="h2 grow">{k === 'atrasadas' ? 'Para revisar, sem pressa' : shortDate(k)}</h2>
            <span className="small muted">{qtd(ts.length)} · recolher ▴</span>
          </button>
          <ListaArrastavel chave={`tarefas:${k}`} tarefas={ts} showDate={k === 'atrasadas'} entrar={k === 'atrasadas' ? undefined : async (t) => { await updateTask(t.id, { due_date: k }); toast(`Movida para ${shortDate(k).toLowerCase()}`, { label: 'Desfazer', run: () => updateTask(t.id, { due_date: t.due_date }) }); }} />
        </section>
      ); })}
      {resumo.length > 0 && (
        <section className="card col" aria-label="Resumo dos outros dias">
          <h2 className="h2">Mais à frente</h2>
          <div className="small muted">Um dia de cada vez. Toque num dia para ver as tarefas dele.</div>
          <div className="dias-resumo">
            {resumo.map((k) => (
              <button key={k} type="button" className="dia-resumo" onClick={() => alternar(k)}>
                <b>{k === 'atrasadas' ? 'Para revisar' : shortDate(k)}</b>
                <span>{qtd(groups[k].length)}</span>
                <i aria-hidden="true">▾</i>
              </button>
            ))}
          </div>
        </section>
      )}
      {notas.length > 0 && (
        <section className="card col">
          <div className="row" style={{ gap: 8 }}><h2 className="h2 grow"><Ic e="📝" /> Anotações</h2><Help label="O que são anotações?">Ideias e lembretes soltos, sem prazo e sem cobrança.</Help></div>
          <div>{notas.map((t) => <TaskRow key={t.id} task={t} />)}</div>
        </section>
      )}
      {guardadas.length > 0 && (
        <details className="card col guardadas">
          <summary className="h2" style={{ cursor: 'pointer' }}>Guardadas ({guardadas.length})</summary>
          <div className="muted small" style={{ margin: '6px 0 4px' }}>Tarefas que você arquivou ou decidiu não fazer. Nada se perde: dá para trazer de volta.</div>
          <div>
            {guardadas.map((t) => (
              <div key={t.id} className="task">
                <div className="grow" style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 700, opacity: 0.75 }}>{t.title}</div>
                  <div className="small muted">{comIcone(t.status === 'nao_farei' ? '🙅 Não farei' : '🗂️ Arquivada')}{t.due_date ? ` · era para ${shortDate(t.due_date)}` : ''}</div>
                </div>
                <button type="button" className="btn ghost" style={{ minHeight: 40, padding: '8px 12px' }} onClick={() => setStatus(t, null)}>Voltar para a lista</button>
                <button type="button" className="btn link" onClick={() => deleteTask(t.id)} aria-label={`Apagar ${t.title}`}>Apagar</button>
              </div>
            ))}
          </div>
        </details>
      )}
    </>
  );
}
