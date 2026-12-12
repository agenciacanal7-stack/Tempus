import { Ic, comIcone, temIcone } from '../components/Ic';
import { ListaArrastavel } from '../components/ListaArrastavel';
import { Titulo } from '../components/Titulo';
import { useState } from 'react';
import { useTempus, openTasks, PRIORIDADES, type Task } from '../store';
import { toast } from '../components/Toast';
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
      <Titulo id="visoes" />
      <div className="pills">{ABAS.map(([id, n]) => <button key={id} className={`btn ${aba === id ? 'primary' : 'ghost'}`} style={{ minHeight: 40, padding: '6px 14px', borderRadius: 999 }} onClick={() => mudar(id)}>{comIcone(n)}</button>)}</div>
      {aba === 'ilhas' && <Ilhas />}
      {aba === 'matriz' && <Matriz />}
      {aba === 'raiox' && <RaioX />}
      {aba === 'metas' && <Metas />}
      {aba === 'ano' && <MeuAno />}
    </>
  );
}

function Ilhas() {
  const { tasks, events, updateTask } = useTempus();
  const HORA_ILHA: Record<string, string | null> = { manha: '09:00', tarde: '14:00', noite: '19:00', solta: null };
  // Soltar noutra ilha muda a hora para o começo daquele período (dá para ajustar depois).
  const mudarIlha = async (t: Task, id: string, nome: string) => {
    const hora = HORA_ILHA[id];
    await updateTask(t.id, { due_time: hora });
    toast(hora ? `"${t.title}" foi para ${nome.slice(nome.indexOf(' ') + 1).toLowerCase()}, às ${hora}.` : `"${t.title}" ficou sem hora.`, { label: 'Desfazer', run: () => updateTask(t.id, { due_time: t.due_time }) });
  };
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
            <h2 className="h2" style={{ color: '#2C3430' }}>{comIcone(nome)}{agora === id ? ' · agora' : ''}</h2>
            {es.map((e) => <div key={e.id} className="small" style={{ color: '#2C3430' }}><Ic e="📅" /> {e.time} {e.title}</div>)}
            <div className="ilha-tarefas"><ListaArrastavel chave={`ilha:${id}`} tarefas={xs} entrar={(t) => mudarIlha(t, id, nome)} vazio={!es.length ? <div className="small lista-vazia" style={{ color: '#5b6460' }}>Ilha tranquila. Solte uma tarefa aqui.</div> : <div className="lista-vazia" />} /></div>
          </section>
        );
      })}
    </div>
  );
}

function Matriz() {
  const { tasks, updateTask } = useTempus();
  const lim = ymd(addDays(new Date(), 2));
  const ts = openTasks(tasks);
  const urg = (t: Task) => !!t.due_date && t.due_date <= lim;
  const imp = (t: Task) => t.priority === 'essencial' || t.priority === 'importante' || t.essential;
  const hoje = ymd(new Date()), semana = ymd(addDays(new Date(), 7));
  // Ao soltar num quadrante, a tarefa ganha a prioridade e o prazo daquele quadrante.
  const mover = async (t: Task, quer: { imp: boolean; urg: boolean }, nome: string) => {
    const antes = { priority: t.priority, essential: t.essential, due_date: t.due_date };
    const p: Partial<Task> = {};
    if (quer.imp && !imp(t)) p.priority = 'importante';
    if (!quer.imp && imp(t)) { p.priority = quer.urg ? 'normal' : 'pode_esperar'; p.essential = false; }
    if (!quer.imp && !quer.urg && !imp(t)) p.priority = 'pode_esperar';
    if (quer.urg && !urg(t)) p.due_date = hoje;
    if (!quer.urg && urg(t)) p.due_date = semana;
    if (!Object.keys(p).length) return;
    await updateTask(t.id, p);
    const mud = [p.priority ? `prioridade ${PRIORIDADES.find((x) => x.id === p.priority)?.nome.toLowerCase()}` : '', p.due_date ? (p.due_date === hoje ? 'para hoje' : 'para daqui a uma semana') : ''].filter(Boolean).join(' e ');
    toast(`"${t.title}" foi para ${nome}: ${mud}.`, { label: 'Desfazer', run: () => updateTask(t.id, antes) });
  };
  const Q = [
    ['agora', 'Fazer agora', 'Importante e com prazo perto', { imp: true, urg: true }, '#F3E5E1'],
    ['planejar', 'Planejar', 'Importante, sem pressa', { imp: true, urg: false }, '#E4EEE6'],
    ['rapido', 'Resolver rápido', 'Prazo perto, mas pesa pouco', { imp: false, urg: true }, '#E3ECF4'],
    ['esperar', 'Pode esperar', 'Nem urgente nem importante', { imp: false, urg: false }, '#EFEDE8'],
  ] as const;
  return (
    <>
      <div className="row" style={{ gap: 6 }}><span className="small muted">Arraste pela alça ⠿ de um quadrante para outro: a prioridade e o prazo mudam sozinhos (com Desfazer).</span><Help label="O que é a matriz?">Separa o que pede atenção agora do que pode ser planejado com calma. Prazo perto = até depois de amanhã. Importante = essencial ou importante.</Help></div>
      <div className="matriz">
        {Q.map(([id, nome, desc, quer, cor]) => {
          const xs = ts.filter((t) => imp(t) === quer.imp && urg(t) === quer.urg);
          return (
            <section key={id} className="quadrante" style={{ background: cor }}>
              <b style={{ color: '#2C3430' }}>{comIcone(nome)}</b><span className="small" style={{ color: '#5b6460' }}>{desc}</span>
              <div className="ilha-tarefas"><ListaArrastavel chave={`matriz:${id}`} tarefas={xs} showDate entrar={(t) => mover(t, quer, nome)} vazio={<span className="small lista-vazia" style={{ color: '#5b6460', display: 'block' }}>Vazio. Solte uma tarefa aqui.</span>} /></div>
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
                <span className="grow">{comIcone(`${listaVisual(l).icone} ${l}`)}</span>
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
            <div className="row" style={{ gap: 8 }}><h2 className="h2 grow"><Ic e={m.icone} /> {m.nome}</h2>{m.prazo && <span className="small muted">até {shortDate(m.prazo)}</span>}<button className="btn link" onClick={() => apagar(id)}>Tirar</button></div>
            <div className="bar"><div style={{ width: `${ligadas.length ? (feitas / ligadas.length) * 100 : 0}%`, background: 'var(--primary)' }} /></div>
            <div className="small muted">{feitas} de {ligadas.length} passos · tag #{m.tag}</div>
            <div className="vida-trilha">
              <span><Ic e="🌄" /> {m.nome}</span>
              {prox.slice(0, 4).reverse().map((t) => <span key={t.id}>↑ {t.title}{t.due_date ? ` · ${shortDate(t.due_date)}` : ''}</span>)}
              <span><Ic e="📍" /> Hoje</span>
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
      <h2 className="h2"><Ic e="🎁" /> Seu {ano} no Tempus</h2>
      {!feitas.length ? <Vazio desenho="sol" titulo="Seu ano está só começando." /> : (
        <div className="wrapped">{cards.map(([i, n, d]) => <div key={d} className="wrapped-card"><span>{temIcone(i) ? <Ic e={i} size={30} /> : i}</span><b>{n}</b><span className="small">{d}</span></div>)}</div>
      )}
    </>
  );
}
