import { useEffect, useState } from 'react';
import { useTempus, openTasks } from './store';
import { Icon } from './components/Icon';
import { Dump } from './components/Dump';
import { Confetti } from './components/Confetti';
import { Toaster } from './components/Toast';
import { Login } from './screens/Login';
import { Agora } from './screens/Agora';
import { Hoje } from './screens/Hoje';
import { Tarefas } from './screens/Tarefas';
import { Agenda } from './screens/Agenda';
import { Foco } from './screens/Foco';
import { Arcade } from './screens/Arcade';
import { Ajustes } from './screens/Ajustes';
import { CuidadosTela } from './screens/Cuidados';
import { levelInfo } from './store';
import { minutesUntil, today } from './dates';
import { notify, once } from './notify';
import { pushOn } from './push';
import { toast } from './components/Toast';
import { Assistente } from './screens/Assistente';
import { Habitos } from './screens/Habitos';
import { Gaveta } from './screens/Gaveta';
import { Visoes } from './screens/Visoes';
import { Rotinas } from './screens/Rotinas';
import { isDesktop, setTray, trayText, onTrayAction } from './desktop';
import { todayTasks } from './store';

// Menu separado por assunto, para não virar bagunça.
export const GRUPOS: { nome: string; itens: { id: string; name: string; desc: string }[] }[] = [
  { nome: 'Meu dia', itens: [
    { id: 'agora', name: 'Agora', desc: 'Só a próxima coisa' },
    { id: 'hoje', name: 'Hoje', desc: 'O plano do dia e os horários' },
    { id: 'agenda', name: 'Agenda', desc: 'Os próximos dias' },
  ] },
  { nome: 'Organizar', itens: [
    { id: 'tarefas', name: 'Tarefas', desc: 'Listas, anotações e guardadas' },
    { id: 'ia', name: 'Assistente', desc: 'A IA planeja, destrava e conversa' },
    { id: 'visoes', name: 'Visões', desc: 'Ilhas, matriz, raio-x e metas' },
    { id: 'gaveta', name: 'Minha Gaveta', desc: 'Filmes, livros, lugares e ideias' },
  ] },
  { nome: 'Cuidar de mim', itens: [
    { id: 'cuidados', name: 'Cuidados', desc: 'Água e remédios' },
    { id: 'habitos', name: 'Hábitos', desc: 'Sequências que perdoam' },
    { id: 'rotinas', name: 'Rotinas', desc: 'Manhã, saída de casa, viagem e cartas' },
    { id: 'foco', name: 'Foco', desc: 'Pomodoro e hiperfoco' },
  ] },
  { nome: 'Conquistas', itens: [
    { id: 'arcade', name: 'Arcade', desc: 'XP, níveis e conquistas' },
  ] },
];
const SCREENS = [...GRUPOS.flatMap((g) => g.itens), { id: 'ajustes', name: 'Ajustes', desc: '' }];

function readHash() {
  const [s, param] = window.location.hash.replace('#', '').split('/');
  return { screen: SCREENS.some((x) => x.id === s) || s === 'mais' ? s : 'agora', param };
}

export function App() {
  const { session, loading, tasks, xp } = useTempus();
  const [route, setRoute] = useState(readHash);
  const [quick, setQuick] = useState(false);

  useEffect(() => { const on = () => setRoute(readHash()); window.addEventListener('hashchange', on); return () => window.removeEventListener('hashchange', on); }, []);
  const go = (s: string, param?: string) => { window.location.hash = param ? `${s}/${param}` : s; window.scrollTo(0, 0); };

  // Atalho: tecla N abre o despejo mental.
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement).tagName;
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(tag) || e.metaKey || e.ctrlKey) return;
      if (e.key === 'n' || e.key === 'N') { e.preventDefault(); setQuick(true); }
      if (e.key === 'Escape') setQuick(false);
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, []);

  // Avisos de horário: 10 min antes (para encerrar o que está fazendo) e na hora.
  useEffect(() => {
    const check = () => {
      const d = today();
      for (const t of openTasks(tasks)) {
        if (t.due_date !== d || !t.due_time) continue;
        const m = minutesUntil(d, t.due_time);
        if (m <= 10 && m > 8 && once(`antes-${t.id}`)) { toast(`Daqui a 10 min: ${t.title}`); if (!pushOn()) notify('Daqui a 10 min', `${t.title}. Comece a encerrar o que está fazendo.`, `antes-${t.id}`); }
        if (m <= 0 && m > -3 && once(`hora-${t.id}`)) { toast(`Agora: ${t.title}`); if (!pushOn()) notify('Agora', t.title, `hora-${t.id}`); }
      }
    };
    check();
    const id = setInterval(check, 30000);
    return () => clearInterval(id);
  }, [tasks]);

  // App de desktop: texto ao lado do ícone na barra de menus + ações do menu.
  const { badDay } = useTempus();
  useEffect(() => {
    if (!isDesktop()) return;
    const upd = () => { const list = todayTasks(tasks, badDay); const r = trayText(tasks, list[0] || null); setTray(r.title, r.tooltip); };
    upd();
    const id = setInterval(upd, 1000);
    return () => clearInterval(id);
  }, [tasks, badDay]);
  useEffect(() => onTrayAction((a) => {
    if (a === 'nova') setQuick(true);
    else if (a === 'foco') go('foco');
    else if (a === 'hoje') go('hoje');
  }), []);

  if (loading) return null;
  if (!session) return <Login />;

  const { level, inLevel, need } = levelInfo(xp);
  const s = route.screen;
  return (
    <div className="app">
      <nav className="side" aria-label="Menu">
        <div className="brand"><Icon name="logo" size={28} color="var(--primary)" />Tempus</div>
        <div className="side-scroll">
          {GRUPOS.map((g) => (
            <div key={g.nome} className="nav-grupo">
              <div className="nav-titulo">{g.nome}</div>
              {g.itens.map((x) => (
                <button key={x.id} className={`nav ${s === x.id ? 'on' : ''}`} onClick={() => go(x.id)} aria-current={s === x.id ? 'page' : undefined}>
                  <Icon name={x.id} />{x.name}
                </button>
              ))}
            </div>
          ))}
          <button className={`nav ${s === 'ajustes' ? 'on' : ''}`} onClick={() => go('ajustes')} aria-current={s === 'ajustes' ? 'page' : undefined} style={{ marginTop: 8 }}>
            <Icon name="ajustes" />Ajustes
          </button>
        </div>
        <button className="btn primary" onClick={() => setQuick(true)} style={{ marginBottom: 12 }}>+ Anotar (tecla N)</button>
        <button className="card col" onClick={() => go('arcade')} style={{ border: 0, textAlign: 'left', gap: 8, padding: 14, borderRadius: 16 }}>
          <span className="row small" style={{ justifyContent: 'space-between', fontWeight: 700 }}><span>Nível {level}</span><span className="muted">{inLevel} / {need} XP</span></span>
          <span className="bar" style={{ display: 'block' }}><span style={{ display: 'block', width: `${(inLevel / need) * 100}%`, height: '100%', background: 'var(--accent)', borderRadius: 99 }} /></span>
        </button>
      </nav>

      <main className="main">
        {s === 'agora' && <Agora go={go} />}
        {s === 'hoje' && <Hoje />}
        {s === 'tarefas' && <Tarefas />}
        {s === 'agenda' && <Agenda />}
        {s === 'foco' && <Foco taskParam={route.param} />}
        {s === 'arcade' && <Arcade />}
        {s === 'ajustes' && <Ajustes />}
        {s === 'cuidados' && <CuidadosTela />}
        {s === 'ia' && <Assistente go={go} />}
        {s === 'habitos' && <Habitos />}
        {s === 'gaveta' && <Gaveta />}
        {s === 'visoes' && <Visoes />}
        {s === 'rotinas' && <Rotinas />}
        {s === 'mais' && (
          <>
            <h1 className="title">Tudo do Tempus</h1>
            {GRUPOS.map((g) => (
              <section key={g.nome} className="col" style={{ gap: 8 }}>
                <div className="nav-titulo">{g.nome}</div>
                {g.itens.map((x) => (
                  <button key={x.id} className="card row mais-item" onClick={() => go(x.id)}>
                    <span className="mais-icone"><Icon name={x.id} size={22} color="var(--primary)" /></span>
                    <span className="grow col" style={{ gap: 2 }}><strong>{x.name}</strong><span className="small muted">{x.desc}</span></span>
                  </button>
                ))}
              </section>
            ))}
            <button className="card row mais-item" onClick={() => go('ajustes')}>
              <span className="mais-icone"><Icon name="ajustes" size={22} color="var(--primary)" /></span>
              <span className="grow col" style={{ gap: 2 }}><strong>Ajustes</strong><span className="small muted">Aparência, leitura, avisos e conexões</span></span>
            </button>
          </>
        )}
      </main>

      <nav className="tabbar" aria-label="Menu">
        {[['agora', 'Agora'], ['hoje', 'Hoje']].map(([id, n]) => <button key={id} className={`tab ${s === id ? 'on' : ''}`} onClick={() => go(id)}><Icon name={id} size={22} />{n}</button>)}
        <button className="tabplus" aria-label="Anotar algo" onClick={() => setQuick(true)}><Icon name="plus" size={26} width={2.6} /></button>
        <button className={`tab ${s === 'tarefas' ? 'on' : ''}`} onClick={() => go('tarefas')}><Icon name="tarefas" size={22} />Tarefas</button>
        <button className={`tab ${!['agora', 'hoje', 'tarefas'].includes(s) ? 'on' : ''}`} onClick={() => go('mais')}><Icon name="mais" size={22} />Mais</button>
      </nav>

      {quick && (
        <div className="overlay" onClick={() => setQuick(false)}>
          <div className="modal" role="dialog" aria-label="Despejo mental" onClick={(e) => e.stopPropagation()}>
            <h2 className="h2">O que está na sua cabeça?</h2>
            <div className="small muted">Pode escrever do seu jeito: "ligar pro banco amanhã às 15h".</div>
            <Dump autoFocus onDone={() => setQuick(false)} />
          </div>
        </div>
      )}
      <Confetti />
      <Toaster />
    </div>
  );
}
