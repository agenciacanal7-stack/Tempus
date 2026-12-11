import { Vazio } from '../components/Vazio';
import { useState } from 'react';
import { UmaPorVez } from '../components/UmaPorVez';
import { SaidaDeCasa } from './Rotinas';
import { HUMORES, useHumor } from '../humor';
import { useTempus, todayTasks, lateTasks, inboxTasks, doneToday, rank } from '../store';
import { Help } from '../components/Help';
import { NextEvent } from '../components/NextEvent';
import { Travei } from '../components/Travei';
import { Dump } from '../components/Dump';
import { toast } from '../components/Toast';
import { useCare } from '../care';
import { fmtDuration, greeting, today } from '../dates';

export function Agora({ go }: { go: (s: string, taskId?: string) => void }) {
  const { tasks, badDay, setBadDay, completeTask, reopenTask, updateTask, logUnplanned, name } = useTempus();
  const [skip, setSkip] = useState<string[]>([]);
  const [travei, setTravei] = useState(false);
  const [unplanned, setUnplanned] = useState('');
  const care = useCare();
  const { humor, mudar: mudarHumor, info: humorInfo } = useHumor();
  const [cheia, setCheia] = useState(false);
  const [piloto, setPiloto] = useState(false);
  const [saida, setSaida] = useState(false);

  const pool = [...todayTasks(tasks, badDay), ...(badDay ? [] : [...lateTasks(tasks), ...inboxTasks(tasks)])];
  const queue = [...pool.filter((t) => !skip.includes(t.id)), ...pool.filter((t) => skip.includes(t.id))];
  const now = queue[0];
  const next = queue.slice(1, 3);
  const done = doneToday(tasks);

  return (
    <>
      <NextEvent />
      <div className="muted" style={{ fontSize: 17 }}>{greeting()}{name ? `, ${name}` : ''}. {badDay ? 'Hoje é dia de pegar leve.' : humorInfo ? humorInfo.frase : 'Uma coisa de cada vez.'}</div>
      <div className="humor" aria-label="Como você está hoje?">
        <span className="small muted" style={{ fontWeight: 700 }}>Como você está?</span>
        {HUMORES.map((h) => <button key={h.id} type="button" className={humor === h.id ? 'on' : ''} aria-pressed={humor === h.id} onClick={() => { mudarHumor(humor === h.id ? null : h.id); if (h.id === 'pesado' && humor !== 'pesado' && !badDay) toast('Quer deixar só o essencial hoje?', { label: 'Dia ruim', run: () => setBadDay(true) }); }}>{h.icone} {h.nome}</button>)}
      </div>

      <section className="card col" style={{ padding: '36px 40px', gap: 16, borderRadius: 28 }} aria-label="Tarefa de agora">
        <div className="label">Agora</div>
        {now ? (
          <>
            <h1 style={{ fontSize: 38, lineHeight: 1.15, fontWeight: 800 }}>{now.title}</h1>
            <div className="muted" style={{ fontSize: 18 }}>{now.first_step ? `Primeiro passo: ${now.first_step}` : 'Qual o primeiro passo? Se travar, aperte "Travei".'}</div>
            <div className="row" style={{ gap: 8 }}>
              {now.minutes ? <span className="chip">{fmtDuration(now.minutes)}</span> : null}
              <span className="chip">+{10 + (now.postponed > 0 ? 5 : 0)} XP</span>
              {now.list && now.list !== 'Geral' ? <span className="chip">{now.list}</span> : null}
              {now.due_date && now.due_date < today() ? <span className="chip">De outro dia</span> : null}
            </div>
            <div className="row" style={{ paddingTop: 6 }}>
              <button className="btn big primary" onClick={async () => { const p = await completeTask(now); toast(`Feito! +${p} XP`, { label: 'Desfazer', run: () => reopenTask(now) }); }}>✓ Feito</button>
              <button className="btn big" onClick={() => go('foco', now.id)}>▶ Começar foco</button>
              <button className="btn big" onClick={() => setCheia(true)}>⛶ Tela cheia</button>
              <button className="btn big ghost" onClick={() => { setSkip([...skip, now.id]); if (now.due_date === today()) updateTask(now.id, { postponed: (now.postponed || 0) + 1 }); }}>↷ Agora não</button>
            </div>
          </>
        ) : (
          <>
            <Vazio desenho="xicara" titulo="Nada pendente agora." texto="Respira. Se lembrar de algo, anote aqui embaixo." />
            <Dump />
          </>
        )}
      </section>

      <div className="row" style={{ alignItems: 'flex-start' }}>
        <div className="row" style={{ gap: 6 }}>
          <button className="btn" onClick={() => setPiloto(true)}>🚀 Piloto automático</button>
          <button className="btn" onClick={() => setSaida(true)}>🚪 Vou sair</button>
        </div>
        <div className="row" style={{ gap: 6 }}>
          <button className="btn" onClick={() => setTravei(true)}>Travei</button>
          <Help label="O que é o botão Travei?">Empacou? Toque em Travei e escolha um passo bem pequeno, de 2 minutos, para começar.</Help>
        </div>
        <div className="row" style={{ gap: 6 }}>
          <button className={`btn ${badDay ? 'primary' : ''}`} onClick={() => { setBadDay(!badDay); toast(badDay ? 'Dia normal de novo' : 'Guardei o resto. Só o essencial hoje.'); }}>{badDay ? 'Sair do dia ruim' : 'Dia ruim'}</button>
          <Help label="O que é o botão Dia ruim?">Dia difícil? O Tempus esconde o que pode esperar e mostra só as tarefas marcadas como essenciais. Sem culpa. Amanhã tudo volta.</Help>
        </div>
      </div>

      <div className="grid3">
        <div className="card col" style={{ gap: 8 }}>
          <div className="small muted" style={{ fontWeight: 800 }}>Depois</div>
          {next.length ? next.map((t) => <div key={t.id}>{t.title}</div>) : <div className="muted">Nada na fila.</div>}
          <button className="btn link" style={{ alignSelf: 'flex-start', padding: 0, minHeight: 0 }} onClick={() => go('hoje')}>Ver o dia</button>
        </div>
        <div className="card col" style={{ gap: 8 }}>
          <div className="row" style={{ gap: 6 }}>
            <div className="small muted grow" style={{ fontWeight: 800 }}>Feito hoje</div>
            <Help label="O que é o Feito hoje?">Tudo o que você fez hoje, até o que não estava planejado. Anote aqui e ganhe XP.</Help>
          </div>
          <div style={{ fontSize: 32, fontWeight: 800, color: 'var(--primary)' }}>{done.length}</div>
          <form className="row" style={{ gap: 6 }} onSubmit={async (e) => { e.preventDefault(); if (!unplanned.trim()) return; await logUnplanned(unplanned.trim()); setUnplanned(''); toast('Registrado! +5 XP'); }}>
            <input className="input grow" style={{ minHeight: 40, padding: '8px 12px' }} placeholder="Fiz algo fora do plano..." value={unplanned} onChange={(e) => setUnplanned(e.target.value)} />
          </form>
        </div>
        <div className="card col" style={{ gap: 8 }}>
          <div className="small muted" style={{ fontWeight: 800 }}>Cuidado</div>
          {care.pending ? (
            <>
              <div>{care.pending.text}</div>
              <div className="row" style={{ gap: 6 }}>
                <button className="btn" onClick={care.done}>{care.pending.doneLabel}</button>
                <button className="btn link" onClick={care.snooze}>Daqui a pouco</button>
              </div>
            </>
          ) : <div className="muted">Tudo em dia. Você está se cuidando.</div>}
        </div>
      </div>

      {cheia && <UmaPorVez fila={queue} onFechar={() => setCheia(false)} />}
      {piloto && <UmaPorVez fila={[...pool].sort((a, b) => rank(a) - rank(b))} piloto onFechar={() => setPiloto(false)} />}
      {saida && <SaidaDeCasa onClose={() => setSaida(false)} />}
      {travei && <Travei task={now || null} onClose={() => setTravei(false)} onStart={() => go('foco', now ? now.id + ':2' : ':2')} />}
    </>
  );
}
