import { Ic, comIcone } from '../components/Ic';
import { feitaNoMural } from '../mural';
import { BotaoMural } from '../components/BotaoMural';
import { Vazio } from '../components/Vazio';
import { FimDoDia } from '../components/FimDoDia';
import { AudioDoDia } from '../components/AudioDoDia';
import { AguaAgora } from '../components/AguaAgora';
import { TaskView } from '../components/TaskView';
import { abrirAnsiedade } from '../components/Ansiedade';
import type { Task } from '../store';
import { useEffect, useState } from 'react';
import { UmaPorVez } from '../components/UmaPorVez';
import { SaidaDeCasa } from '../components/RotinaChecklist';
import { CapturaRapida } from '../components/CapturaRapida';
import { ContinuarDepois, useProgresso } from '../components/ContinuarDepois';
import { EstenderTempo } from '../components/EstenderTempo';
import { abrirCheckIn } from '../components/CheckIn';
import { Ninho } from '../components/Ninho';
import { MascoteFala, useMascote } from '../components/Mascote';
import { HUMORES, ENERGIAS, useHumor, useEnergia, type Energia } from '../humor';
import { useItens } from '../itens';
import { useTempus, todayTasks, lateTasks, inboxTasks, rank } from '../store';
import { Help } from '../components/Help';
import { NextEvent } from '../components/NextEvent';
import { Travei } from '../components/Travei';
import { Dump } from '../components/Dump';
import { toast } from '../components/Toast';
import { fmtDuration, greeting, shortDate, tomorrow } from '../dates';
import { lerDiaEncerrado, marcarDiaEncerrado, progressoDoDia, type ProgressoDia } from '../progressoDia';
import { useHojeLocal } from '../useHojeLocal';
import { useFraseAgora } from '../fraseAgora';
import { useTx } from '../i18n';

export function Agora({ go }: { go: (s: string, taskId?: string) => void }) {
  const { tx } = useTx();
  const { tasks, tasksLoaded, events, badDay, setBadDay, completeTask, reopenTask, updateTask, name, addXp } = useTempus();
  const hojeStr = useHojeLocal();
  const progDia = progressoDoDia(tasks, hojeStr);
  const diario = useItens<{ dia: string }>('diario');
  const [encerradoLocal, setEncerradoLocal] = useState(() => lerDiaEncerrado(hojeStr));
  useEffect(() => {
    setEncerradoLocal(lerDiaEncerrado(hojeStr));
    const on = () => setEncerradoLocal(lerDiaEncerrado(hojeStr));
    window.addEventListener('tempus-dia-encerrado', on);
    return () => window.removeEventListener('tempus-dia-encerrado', on);
  }, [hojeStr]);
  const diaEncerrado = encerradoLocal || diario.itens.some((x) => x.dados.dia === hojeStr);
  const [adiantar, setAdiantar] = useState(false);
  const [skip, setSkip] = useState<string[]>([]);
  const [antecipadaId, setAntecipadaId] = useState<string | null>(null);
  const [verProxima, setVerProxima] = useState<Task | null>(null);
  const [travei, setTravei] = useState(false);
  const { humor, mudar: mudarHumor, info: humorInfo } = useHumor();
  const [cheia, setCheia] = useState(false);
  const { energia, mudar: mudarEnergia } = useEnergia();
  const logEnergia = useItens<{ quando: string; nivel: Energia }>('energia');
  const horasBoas = (() => { const m: Record<number, number> = {}; for (const x of logEnergia.itens) if (x.dados.nivel === 'alta') { const h = new Date(x.dados.quando).getHours(); m[h] = (m[h] || 0) + 1; } return Object.entries(m).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([h]) => `${h}h`); })();
  const [piloto, setPiloto] = useState(false);
  const [saida, setSaida] = useState(false);
  const [ninho, setNinho] = useState(false);
  const { mascote } = useMascote();
  const fraseIA = useFraseAgora(`${badDay ? 'A pessoa marcou DIA RUIM: tom de pegar leve, acolhedor.' : ''}${humorInfo ? ` Humor de hoje: ${humorInfo.frase}` : ''}`);

  const doDia = [...todayTasks(tasks, badDay), ...(badDay ? [] : lateTasks(tasks))];
  const caixa = badDay ? [] : inboxTasks(tasks);
  const fimDoDia = tasksLoaded && diaEncerrado;
  const tudoDeHojeFeito = tasksLoaded && progDia.temPlanejado && doDia.length === 0;
  const pool = !tasksLoaded || (doDia.length === 0 && !adiantar) ? [] : [...doDia, ...caixa];
  const peso = (t: { minutes: number | null; priority?: string | null }) => (t.minutes || 30) + (t.priority === 'essencial' ? 30 : 0);
  const corteMs = Date.now() - 15 * 60 * 1000;
  const corteD = new Date(corteMs);
  const horaCorte = `${String(corteD.getHours()).padStart(2, '0')}:${String(corteD.getMinutes()).padStart(2, '0')}`;
  const grupoTempo = (t: Task) => {
    if (t.due_date === hojeStr && t.due_time) {
      const hm = t.due_time.slice(0, 5);
      return hm >= horaCorte ? 0 : 1; // 0 = próximo horário de agora em diante, 1 = mais cedo hoje
    }
    if (t.due_date === hojeStr) return 2; // hoje sem horário
    if (t.due_date && t.due_date < hojeStr) return 3; // atrasadas
    return 4; // caixa de entrada
  };
  const ordenado = [...pool].sort((a, b) => {
    const ga = grupoTempo(a);
    const gb = grupoTempo(b);
    if (ga !== gb) return ga - gb;
    if (ga <= 1) {
      const cmp = (a.due_time || '').slice(0, 5).localeCompare((b.due_time || '').slice(0, 5));
      if (cmp !== 0) return cmp;
    }
    const ra = rank(a);
    const rb = rank(b);
    if (ra !== rb) return ra - rb;
    return energia === 'baixa' ? peso(a) - peso(b) : energia === 'alta' ? peso(b) - peso(a) : 0;
  });
  const filaBase = [...ordenado.filter((t) => !skip.includes(t.id)), ...ordenado.filter((t) => skip.includes(t.id))];
  const antecipada = antecipadaId ? filaBase.find((t) => t.id === antecipadaId) : null;
  const queue = antecipada ? [antecipada, ...filaBase.filter((t) => t.id !== antecipada.id)] : filaBase;
  const now = queue[0];
  const proximas = queue.slice(1, 4);

  const prog = useProgresso(now?.id || '');
  const [estender, setEstender] = useState(false);
  const [continuar, setContinuar] = useState(false);
  const [socorro, setSocorro] = useState(false);
  const status = [humorInfo ? `${humorInfo.icone} ${humorInfo.nome}` : null, energia ? ENERGIAS.find((x) => x.id === energia)?.nome : null].filter(Boolean).join(' · ');
  const SOCORRO: [string, string, () => void][] = [
    ['🫶', 'Estou com ansiedade: me ajuda a desacelerar', () => abrirAnsiedade()],
    ['🪜', 'Travei: me dá um passo pequeno', () => setTravei(true)],
    ['🌧️', badDay ? 'Sair do dia ruim' : 'Dia ruim: só o essencial', () => { setBadDay(!badDay); toast(badDay ? 'Dia normal de novo' : 'Guardei o resto. Só o essencial hoje.'); }],
    ['🚀', 'Piloto automático: escolhe por mim', () => setPiloto(true)],
    ['⛶', 'Tela cheia: só esta tarefa', () => setCheia(true)],
    ['🪺', 'Modo ninho: chuva ou lareira', () => setNinho(true)],
    ['🚪', 'Vou sair: checklist de saída', () => setSaida(true)],
    ['☀️', 'Refazer o check-in', () => abrirCheckIn()],
  ];

  return (
    <>
      <div className="agora-topo">
        {(() => { const fala = `${greeting()}${name ? `, ${name}` : ''}. ${fraseIA || (badDay ? 'Hoje é dia de pegar leve.' : humorInfo ? humorInfo.frase : 'Uma coisa de cada vez.')}`; return mascote !== 'nenhum' ? <MascoteFala key={fala} texto={fala} /> : <div className="muted" style={{ fontSize: 17 }}>{fala}</div>; })()}
        <NextEvent />
      </div>

      <div className="agora-faixa">
        <AudioDoDia fimDoDia={fimDoDia} />
        <DiaEmDestaque carregando={!tasksLoaded} progresso={progDia} eventos={events.filter((e) => e.date === hojeStr)} irHoje={() => go('hoje')} />
      </div>

      <div className="agora-principal-grid">
        <section className="card col agora-heroi" aria-label={tx.agora}>
        <div className="row" style={{ gap: 8 }}>
          <div className="label grow">{tx.agora}</div>
          <button type="button" className="status-dia" onClick={abrirCheckIn} title={tx.fazerCheckin}>{comIcone(status || `☀️ ${tx.fazerCheckin}`)}</button>
        </div>
        {now ? (
          <>
            <h1 className="agora-titulo">{now.title}</h1>
            <div className="muted agora-passo">{now.first_step ? (now.first_step.startsWith('Continuar de:') ? `▸ ${now.first_step}` : `Primeiro passo: ${now.first_step}`) : 'Qual o primeiro passo? Se travar, toque em "Preciso de ajuda".'}</div>
            <div className="row" style={{ gap: 8 }}>
              {now.due_time && <span className="chip">{now.due_time.slice(0, 5)}</span>}
              {prog && <span className="chip">◐ {prog.dados.pct}% feito</span>}
              {now.minutes ? <span className="chip">{fmtDuration(now.minutes)}</span> : null}
              <span className="chip">+{10 + (now.postponed > 0 ? 5 : 0)} XP</span>
              {now.list && now.list !== 'Geral' ? <span className="chip">{now.list}</span> : null}
              {now.due_date && now.due_date < hojeStr ? <span className="chip">De outro dia</span> : null}
              {feitaNoMural(now) && <BotaoMural taskId={now.id} className="chip chip-mural" />}
            </div>
            <SubtarefasAgora task={now} onMarcar={async (i) => {
              const subs = (now.subtasks || []).map((x, j) => j === i ? { ...x, done: !x.done } : x);
              await updateTask(now.id, { subtasks: subs });
              if (subs[i].done) { await addXp(2, 'Passinho da tarefa'); toast('Passinho feito! +2 XP'); } else await addXp(-2, 'Passinho desmarcado');
            }} />
            <div className="agora-acoes">
              <button className="btn big primary principal agora-feito" onClick={async () => { if (antecipadaId === now.id) setAntecipadaId(null); const p = await completeTask(now); toast(`Feito! +${p} XP`, { label: tx.desfazer, run: () => reopenTask(now) }); }}>✓ {tx.feito}</button>
              <div className="agora-acoes-2">
                <button className="btn big" onClick={() => setContinuar(true)}>◐ {tx.continuarDepois}</button>
                <button className="btn big" onClick={() => { if (antecipadaId === now.id) setAntecipadaId(null); setSkip([...skip, now.id]); if (now.due_date === hojeStr) updateTask(now.id, { postponed: (now.postponed || 0) + 1 }); }}>↷ {tx.agoraNao}</button>
              </div>
              <div className="agora-ferramentas" role="group" aria-label="Ferramentas da tarefa">
                <button onClick={() => go('foco', now.id)}><span aria-hidden="true">▶</span>{tx.comecarFoco}</button>
                <button onClick={() => setEstender(true)}><span aria-hidden="true"><Ic e="⏱️" /></span>{tx.estenderTempo}</button>
                <button onClick={() => setCheia(true)}><span aria-hidden="true">⛶</span>{tx.telaCheia}</button>
              </div>
            </div>
          </>
        ) : !tasksLoaded ? (
          <Vazio desenho="xicara" titulo="Carregando seu dia…" texto="Buscando suas tarefas de hoje." />
        ) : diaEncerrado ? (
          <FimDoDia pendentes={progDia.pendentes} extra={caixa.length > 0 ? <button className="btn link" style={{ alignSelf: 'flex-start' }} onClick={() => setAdiantar(true)}>Se quiser, adiantar algo da caixa de entrada ({caixa.length})</button> : null} />
        ) : tudoDeHojeFeito ? (
          <div className="col" style={{ gap: 12 }}>
            <Vazio desenho="xicara" titulo="Tudo de hoje feito" texto="Você concluiu todas as tarefas planejadas para hoje." />
            <div className="row" style={{ gap: 8 }}>
              <button type="button" className="btn primary principal" onClick={() => marcarDiaEncerrado(hojeStr)}>Encerrar o dia</button>
              {caixa.length > 0 && <button type="button" className="btn link" onClick={() => setAdiantar(true)}>Adiantar da caixa de entrada ({caixa.length})</button>}
            </div>
          </div>
        ) : (
          <div className="col" style={{ gap: 12 }}>
            <Vazio desenho="xicara" titulo={!progDia.temPlanejado ? 'Nada planejado para hoje' : tx.nadaPendente} texto={!progDia.temPlanejado ? 'Aproveite o momento. Se quiser, anote algo no + Anotar.' : tx.nadaPendenteSub} />
            {caixa.length > 0 && <button type="button" className="btn link" style={{ alignSelf: 'flex-start' }} onClick={() => setAdiantar(true)}>Se quiser, puxar algo da caixa de entrada ({caixa.length})</button>}
          </div>
        )}
        </section>

        <AguaAgora irCuidados={() => go('cuidados')} />
      </div>

      <div className="row" style={{ gap: 8 }}>
        <button className={`btn preciso ${socorro ? 'aberto' : ''}`} aria-expanded={socorro} onClick={() => setSocorro(!socorro)}><Ic e="🆘" /> {tx.precisoAjuda} {socorro ? '▴' : '▾'}</button>
        {badDay && <span className="chip"><Ic e="🌧️" /> Dia ruim ativo</span>}
      </div>
      {socorro && (
        <div className="socorro" role="menu">
          {SOCORRO.map(([i, n, f]) => <button key={n} role="menuitem" className="socorro-item" onClick={() => { setSocorro(false); f(); }}><Ic e={i} size={22} />{n}</button>)}
        </div>
      )}

      <CapturaRapida compacta placeholder="Lembrou de algo agora? Digite e aperte Enter para hoje…" ariaLabel="Adicionar tarefa rápida no Agora" />

      {proximas.length > 0 && (
        <section className="agora-proximas-bloco" aria-label={tx.proximaAgenda}>
          <div className="label">{tx.proximaAgenda}</div>
          <div className="agora-proximas">
            {proximas.map((t) => {
              const dia = t.due_date ? (t.due_date === hojeStr ? 'Hoje' : t.due_date === tomorrow() ? 'Amanhã' : shortDate(t.due_date)) : 'Sem data';
              const hora = t.due_time ? t.due_time.slice(0, 5) : '';
              return (
                <div key={t.id} className="agora-proxima-card">
                  <button type="button" className="agora-proxima-abrir" onClick={() => setVerProxima(t)}>
                    <span className="agora-proxima-quando">
                      <Ic e="📅" size={14} /> {dia}{hora ? ` · ${hora}` : ''}{t.minutes ? ` · ${fmtDuration(t.minutes)}` : ''}
                    </span>
                    <strong className="agora-proxima-titulo">{t.title}</strong>
                    {t.list && t.list !== 'Geral' && <span className="agora-proxima-lista">{t.list}</span>}
                  </button>
                  <button
                    type="button"
                    className="agora-proxima-antecipar"
                    onClick={() => { setAntecipadaId(t.id); setSkip((s) => s.filter((x) => x !== t.id)); toast(`"${t.title}" veio para Agora.`); }}
                  >
                    {tx.antecipar}
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {verProxima && <TaskView task={verProxima} onClose={() => setVerProxima(null)} />}
      {estender && now && <EstenderTempo task={now} onClose={() => setEstender(false)} />}
      {continuar && now && <ContinuarDepois task={now} onClose={() => setContinuar(false)} />}
      {cheia && <UmaPorVez fila={queue} onFechar={() => setCheia(false)} />}
      {piloto && <UmaPorVez fila={[...pool].sort((a, b) => rank(a) - rank(b))} piloto onFechar={() => setPiloto(false)} />}
      {saida && <SaidaDeCasa onClose={() => setSaida(false)} />}
      {ninho && <Ninho tarefa={now || null} onClose={() => setNinho(false)} />}
      {travei && <Travei task={now || null} onClose={() => setTravei(false)} onStart={() => go('foco', now ? now.id + ':2' : ':2')} />}
    </>
  );
}

// Faixa fixa com o dia de hoje: progresso e compromissos, sempre à vista.
function DiaEmDestaque({ carregando, progresso, eventos, irHoje }: { carregando: boolean; progresso: ProgressoDia; eventos: { time: string | null; title: string }[]; irHoje: () => void }) {
  const { feitas, total, pct } = progresso;
  const hora = new Date().toTimeString().slice(0, 5);
  const ord = [...eventos].sort((a, b) => (a.time || '').localeCompare(b.time || ''));
  const data = new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });
  const textoNum = carregando
    ? 'Carregando…'
    : total === 0
      ? 'Nada planejado para hoje'
      : `${feitas} de ${total} feitas`;
  return (
    <button type="button" className="dia-destaque" onClick={irHoje} aria-label="Ver o dia de hoje">
      <div className="dia-destaque-topo">
        <span className="dia-destaque-data">Hoje, {data.charAt(0).toUpperCase() + data.slice(1)}</span>
        <span className="dia-destaque-num">{textoNum}</span>
      </div>
      <div className="dia-destaque-barra"><i style={{ width: `${carregando || total === 0 ? 0 : pct}%` }} /></div>
      {ord.length > 0 && (
        <div className="dia-destaque-eventos">
          {ord.slice(0, 4).map((e, i) => <span key={i} className={`dia-evento ${e.time && e.time < hora ? 'passou' : ''}`}><b>{e.time || 'Dia todo'}</b> {e.title}</span>)}
          {ord.length > 4 && <span className="dia-evento">+{ord.length - 4}</span>}
        </div>
      )}
    </button>
  );
}

// Os passinhos da tarefa, para marcar aqui mesmo. Cada um vale +2 XP.
function SubtarefasAgora({ task, onMarcar }: { task: Task; onMarcar: (i: number) => void }) {
  const subs = task.subtasks || [];
  if (!subs.length) return null;
  const feitas = subs.filter((x) => x.done).length;
  return (
    <div className="agora-subs">
      <div className="row" style={{ gap: 8 }}><span className="label grow">Passinhos</span><span className="small muted">{feitas} de {subs.length} · +2 XP cada</span></div>
      {subs.map((x, i) => (
        <label key={i} className={`agora-sub ${x.done ? 'feito' : ''}`}>
          <input type="checkbox" checked={x.done} onChange={() => onMarcar(i)} />
          <span>{x.t}</span>
        </label>
      ))}
    </div>
  );
}
