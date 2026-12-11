import { useState } from 'react';
import { useTempus, openTasks, type Task } from '../store';
import { useItens } from '../itens';
import { listaVisual } from '../listas';
import { addDays, shortDate, today, ymd } from '../dates';
import { TaskRow } from '../components/TaskRow';
import { Vazio } from '../components/Vazio';
import { Help } from '../components/Help';

// Visões: o mesmo conteúdo, olhado de jeitos diferentes. Uma visão por vez.
const ABAS = [['ilhas', '🏝️ Ilhas do dia'], ['matriz', '🧭 Matriz'], ['raiox', '🩻 Raio-x da semana'], ['metas', '🌄 Linha da vida'], ['ano', '🎁 Meu ano']] as const;

export function Visoes() {
  const [aba, setAba] = useState<string>(() => localStorage.getItem('tempus.visao') || 'ilhas');
  const mudar = (a: string) => { setAba(a); localStorage.setItem('tempus.visao', a); };
  return (
    <>
      <div>
        <h1 className="title">Visões</h1>
        <div className="muted">Suas tarefas vistas de outro ângulo.</div>
      </div>
      <div className="pills">{ABAS.map(([id, n]) => <button key={id} className={`btn ${aba === id ? 'primary' : 'ghost'}`} style={{ minHeight: 40, padding: '6px 14px', borderRadius: 999 }} onClick={() => mudar(id)}>{n}</button>)}</div>
      {aba === 'ilhas' && <Ilhas />}
      {aba === 'matriz' && <Matriz />}
      {aba === 'raiox' && <RaioX />}
      {aba === 'metas' && <Metas />}
      {aba === 'ano' && <MeuAno />}
    </>
  );
}

function Ilhas() {
  const { tasks, events } = useTempus();
  const d = today();
  const ts = openTasks(tasks).filter((t) => t.due_date === d);
  const ev = events.filter((e) => e.date === d && e.time);
  const faixa = (h?: string | null) => (!h ? 'solta' : h < '12:00' ? 'manha' : h < '18:00' ? 'tarde' : 'noite');
  const ILHAS = [['manha', '🌅 Manhã', '#F4EBDD'], ['tarde', '🌤️ Tarde', '#E3ECF4'], ['noite', '🌙 Noite', '#EDE6F3'], ['solta', '🫧 Sem hora', '#E4EEE6']] as const;
  const agora = faixa(new Date().toTimeString().slice(0, 5));
  return (
    <div className="ilhas">
      {ILHAS.map(([id, nome, cor]) => {
        const xs = ts.filter((t) => faixa(t.due_time) === id);
        const es = ev.filter((e) => faixa(e.time) === id);
        return (
          <section key={id} className={`ilha ${agora === id ? 'agora' : ''}`} style={{ background: cor }}>
            <h2 className="h2" style={{ color: '#2C3430' }}>{nome}{agora === id ? ' · agora' : ''}</h2>
            {es.map((e) => <div key={e.id} className="small" style={{ color: '#2C3430' }}>📅 {e.time} {e.title}</div>)}
            <div className="ilha-tarefas">{xs.map((t) => <TaskRow key={t.id} task={t} />)}</div>
            {!xs.length && !es.length && <div className="small" style={{ color: '#5b6460' }}>Ilha tranquila.</div>}
          </section>
        );
      })}
    </div>
  );
}

function Matriz() {
  const { tasks } = useTempus();
  const lim = ymd(addDays(new Date(), 2));
  const ts = openTasks(tasks);
  const urg = (t: Task) => !!t.due_date && t.due_date <= lim;
  const imp = (t: Task) => t.priority === 'essencial' || t.priority === 'importante' || t.essential;
  const Q = [
    ['Fazer agora', 'Importante e com prazo perto', (t: Task) => urg(t) && imp(t), '#F3E5E1'],
    ['Planejar', 'Importante, sem pressa', (t: Task) => !urg(t) && imp(t), '#E4EEE6'],
    ['Resolver rápido', 'Prazo perto, mas pesa pouco', (t: Task) => urg(t) && !imp(t), '#E3ECF4'],
    ['Pode esperar', 'Nem urgente nem importante', (t: Task) => !urg(t) && !imp(t), '#EFEDE8'],
  ] as const;
  return (
    <>
      <div className="row" style={{ gap: 6 }}><span className="small muted">Prazo perto = até depois de amanhã. Importante = essencial ou importante.</span><Help label="O que é a matriz?">Separa o que pede atenção agora do que pode ser planejado com calma. Mude a prioridade de uma tarefa tocando nela.</Help></div>
      <div className="matriz">
        {Q.map(([nome, desc, f, cor]) => {
          const xs = ts.filter(f);
          return (
            <section key={nome} className="quadrante" style={{ background: cor }}>
              <b style={{ color: '#2C3430' }}>{nome}</b><span className="small" style={{ color: '#5b6460' }}>{desc}</span>
              <div className="ilha-tarefas">{xs.slice(0, 12).map((t) => <TaskRow key={t.id} task={t} showDate />)}</div>
              {!xs.length && <span className="small" style={{ color: '#5b6460' }}>Vazio.</span>}
            </section>
          );
        })}
      </div>
    </>
  );
}

function RaioX() {
  const { tasks } = useTempus();
  const dias = Array.from({ length: 7 }, (_, i) => ymd(addDays(new Date(), i - 6)));
  const feitas = tasks.filter((t) => t.done_at && dias.includes(t.done_at.slice(0, 10)));
  const porLista: Record<string, number> = {};
  for (const t of feitas) porLista[t.list || 'Geral'] = (porLista[t.list || 'Geral'] || 0) + (t.minutes || 30);
  const total = Object.values(porLista).reduce((a, b) => a + b, 0) || 1;
  return (
    <section className="card col">
      <h2 className="h2">Para onde foi seu tempo nos últimos 7 dias</h2>
      {!feitas.length ? <Vazio desenho="sol" titulo="Ainda sem dados desta semana." texto="Conforme você conclui tarefas, o mosaico vai se formando." /> : (
        <>
          <div className="mosaico">
            {dias.map((d) => (
              <div key={d} className="mosaico-dia">
                <span className="small muted">{shortDate(d).slice(0, 3)}</span>
                <div className="mosaico-col">{feitas.filter((t) => t.done_at?.slice(0, 10) === d).map((t) => <i key={t.id} title={t.title} style={{ background: listaVisual(t.list).cor, flexGrow: t.minutes || 30 }} />)}</div>
              </div>
            ))}
          </div>
          <div className="col" style={{ gap: 6 }}>
            {Object.entries(porLista).sort((a, b) => b[1] - a[1]).map(([l, m]) => (
              <div key={l} className="row" style={{ gap: 8, flexWrap: 'nowrap' }}>
                <span className="lista-ponto" style={{ background: listaVisual(l).cor }} />
                <span className="grow">{listaVisual(l).icone} {l}</span>
                <span className="small muted">{Math.round((m / total) * 100)}% · {Math.round(m / 60 * 10) / 10}h</span>
              </div>
            ))}
          </div>
        </>
      )}
    </section>
  );
}

type Meta = { nome: string; icone: string; tag: string; prazo?: string };
function Metas() {
  const { tasks } = useTempus();
  const { itens, criar, apagar } = useItens<Meta>('meta');
  const [nome, setNome] = useState('');
  const [prazo, setPrazo] = useState('');
  return (
    <>
      <form className="card col" onSubmit={async (e) => { e.preventDefault(); if (!nome.trim()) return; const tag = nome.trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').slice(0, 24); await criar({ nome: nome.trim(), icone: '🌄', tag, prazo: prazo || undefined }); setNome(''); setPrazo(''); }}>
        <h2 className="h2">Metas grandes</h2>
        <div className="small muted">Uma meta grande se liga às tarefas pela tag. Ex.: meta "Lançar o Tempus" → tarefas com a tag #lancar-o-tempus.</div>
        <div className="row" style={{ gap: 8 }}>
          <input className="input grow" value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Ex.: Lançar o Tempus" />
          <input className="input" type="date" value={prazo} onChange={(e) => setPrazo(e.target.value)} aria-label="Prazo da meta" style={{ maxWidth: 170 }} />
          <button className="btn primary">Criar</button>
        </div>
      </form>
      {itens.map(({ id, dados: m }) => {
        const ligadas = tasks.filter((t) => (t.tags || []).includes(m.tag) && !t.status);
        const feitas = ligadas.filter((t) => t.done_at).length;
        const prox = ligadas.filter((t) => !t.done_at).sort((a, b) => (a.due_date || '9').localeCompare(b.due_date || '9'));
        return (
          <section key={id} className="card col linha-vida">
            <div className="row" style={{ gap: 8 }}><h2 className="h2 grow">{m.icone} {m.nome}</h2>{m.prazo && <span className="small muted">até {shortDate(m.prazo)}</span>}<button className="btn link" onClick={() => apagar(id)}>Tirar</button></div>
            <div className="bar"><div style={{ width: `${ligadas.length ? (feitas / ligadas.length) * 100 : 0}%`, background: 'var(--primary)' }} /></div>
            <div className="small muted">{feitas} de {ligadas.length} passos · tag #{m.tag}</div>
            <div className="vida-trilha">
              <span>🌄 {m.nome}</span>
              {prox.slice(0, 4).reverse().map((t) => <span key={t.id}>↑ {t.title}{t.due_date ? ` · ${shortDate(t.due_date)}` : ''}</span>)}
              <span>📍 Hoje</span>
            </div>
          </section>
        );
      })}
    </>
  );
}

function MeuAno() {
  const { tasks, xp } = useTempus();
  const ano = new Date().getFullYear();
  const feitas = tasks.filter((t) => t.done_at && t.done_at.startsWith(String(ano)));
  const conta = <K extends string>(f: (t: Task) => K | null) => { const m: Record<string, number> = {}; for (const t of feitas) { const k = f(t); if (k) m[k] = (m[k] || 0) + 1; } return Object.entries(m).sort((a, b) => b[1] - a[1]); };
  const DIAS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
  const lista = conta((t) => t.list && t.list !== 'Geral' ? t.list : null)[0];
  const tag = conta((t) => (t.tags || [])[0] || null)[0];
  const dia = conta((t) => DIAS[new Date(t.done_at as string).getDay()])[0];
  const hora = conta((t) => String(new Date(t.done_at as string).getHours()))[0];
  const adiadas = feitas.filter((t) => t.postponed > 0).length;
  const minutos = feitas.reduce((a, t) => a + (t.minutes || 0), 0);
  const cards = [
    ['✅', `${feitas.length}`, 'coisas feitas este ano'],
    ['⏳', `${Math.round(minutos / 60)}h`, 'de tarefas com tempo marcado'],
    ['💪', `${adiadas}`, 'tarefas que você vinha adiando e venceu'],
    ['⭐', `${xp}`, 'XP no total'],
    lista ? [listaVisual(lista[0]).icone, lista[0], 'sua lista mais ativa'] : null,
    tag ? ['#', tag[0], 'o assunto que mais apareceu'] : null,
    dia ? ['📆', dia[0], 'seu dia mais produtivo'] : null,
    hora ? ['🕰️', `${hora[0]}h`, 'seu horário de ouro'] : null,
  ].filter(Boolean) as string[][];
  return (
    <>
      <h2 className="h2">🎁 Seu {ano} no Tempus</h2>
      {!feitas.length ? <Vazio desenho="sol" titulo="Seu ano está só começando." /> : (
        <div className="wrapped">{cards.map(([i, n, d]) => <div key={d} className="wrapped-card"><span style={{ fontSize: 30 }}>{i}</span><b>{n}</b><span className="small">{d}</span></div>)}</div>
      )}
    </>
  );
}
