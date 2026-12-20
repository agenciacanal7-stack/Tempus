import { Ic, comIcone } from '../components/Ic';
import { Titulo } from '../components/Titulo';
import { useEffect, useRef, useState } from 'react';
import { useTempus, openTasks } from '../store';
import { Help } from '../components/Help';
import { toast } from '../components/Toast';
import { ding } from '../components/Confetti';
import { MusicaFoco } from '../components/MusicaFoco';
import { pararAmbiente } from '../sons';
import { notify } from '../notify';
import { useItens } from '../itens';
import { listaVisual } from '../listas';
import { addDays, ymd } from '../dates';
import { lerItemConta, obterUidStorageConta, salvarItemConta } from '../storageConta';

// Tempos prontos do foco (em minutos) e o texto do tempo escolhido.
const PADROES = [25, 60, 120];
const fmtMin = (m: number) => (m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`);

export type SessaoFoco = { inicio: string; min: number; task_id: string | null; lista: string };

type Timer = { taskId: string | null; length: number; endAt: number | null; leftMs: number; sessionStart: number | null; lastActive: number | null };
const KEY = 'tempus.foco';
const TIMER_PADRAO = (): Timer => ({ taskId: null, length: 60, endAt: null, leftMs: 60 * 60000, sessionStart: null, lastActive: null });
const load = (uid?: string | null): Timer => { try { const raw = lerItemConta(KEY, uid); return raw ? (JSON.parse(raw) as Timer) : TIMER_PADRAO(); } catch { return TIMER_PADRAO(); } };
// Padrão de 1 hora: quem ainda está no antigo padrão de 25 min parado passa para 60 uma vez.
const carregar = (uid?: string | null): Timer => { const t = load(uid); if (obterUidStorageConta() && !lerItemConta('tempus.foco.padrao60', uid)) { salvarItemConta('tempus.foco.padrao60', '1', uid); if (!t.endAt && t.length === 25 && t.leftMs === 25 * 60000) return { ...t, length: 60, leftMs: 60 * 60000 }; } return t; };
const PAUSAS_PADRAO = ['Beber água', 'Alongar', 'Uma música', 'Respirar 1 min', 'Olhar pela janela', 'Um lanchinho'];
const lerPausas = (uid?: string | null): string[] => { try { return JSON.parse(lerItemConta('tempus.pausas', uid) || 'null') || PAUSAS_PADRAO; } catch { return PAUSAS_PADRAO; } };

export function Foco({ taskParam }: { taskParam?: string }) {
  const { tasks, settings, addXp } = useTempus();
  const [t, setT] = useState<Timer>(() => carregar());
  const [, tick] = useState(0);
  const [pausas, setPausas] = useState<string[]>(() => lerPausas());
  const [nova, setNova] = useState('');
  const [outro, setOutro] = useState(false);
  const [escolha, setEscolha] = useState(45);
  const alerted = useRef(false);
  const sessoes = useItens<SessaoFoco>('foco');
  const registrar = (min: number) => { if (min >= 1) sessoes.criar({ inicio: new Date(Date.now() - min * 60000).toISOString(), min, task_id: t.taskId, lista: tasks.find((x) => x.id === t.taskId)?.list || 'Geral' }).catch(() => {}); };
  const aguaAvisada = useRef(0);

  const save = (n: Timer) => { setT(n); salvarItemConta(KEY, JSON.stringify(n)); };

  useEffect(() => {
    const onConta = () => {
      alerted.current = false;
      aguaAvisada.current = 0;
      setT(carregar());
      setPausas(lerPausas());
      setNova('');
    };
    window.addEventListener('tempus-conta-mudou', onConta);
    return () => window.removeEventListener('tempus-conta-mudou', onConta);
  }, []);

  useEffect(() => {
    if (!taskParam) return;
    const [id, mins] = taskParam.split(':');
    const len = mins ? Number(mins) : 60;
    if (id !== t.taskId || mins) save({ ...t, taskId: id, length: len, leftMs: len * 60000, endAt: null });
  }, [taskParam]);

  useEffect(() => { const id = setInterval(() => tick((x) => x + 1), 1000); return () => { clearInterval(id); }; }, []);
  useEffect(() => { pararAmbiente(); }, []); // desliga os sons antigos, se algum ficou ligado

  const running = t.endAt !== null;
  const left = running ? Math.max(0, (t.endAt as number) - Date.now()) : t.leftMs;
  const task = tasks.find((x) => x.id === t.taskId) || null;

  // Fim do tempo.
  useEffect(() => {
    if (running && left <= 0) {
      const pts = Math.max(1, Math.round(t.length / 5)) * 2;
      save({ ...t, endAt: null, leftMs: t.length * 60000, lastActive: Date.now() });
      addXp(pts, 'Foco');
      registrar(t.length);
      if (settings.sounds) ding();
      notify('Dito', `Tempo! Você focou ${t.length} min. +${pts} XP`, 'foco');
      toast(`Tempo! +${pts} XP. Que tal uma pausa boa?`);
    }
  });

  // A sessão só conta enquanto o timer roda ou numa pausa curta (até 10 min). Parou de vez: a sessão acabou.
  const sessaoViva = !!t.sessionStart && (running || (!!t.lastActive && Date.now() - t.lastActive < 10 * 60000));
  const sessionMin = sessaoViva ? Math.floor((Date.now() - (t.sessionStart as number)) / 60000) : 0;
  const hyper = sessaoViva && sessionMin >= settings.hyperfocus_min;
  const encerrar = () => { save({ ...t, endAt: null, leftMs: t.length * 60000, sessionStart: null, lastActive: Date.now() }); alerted.current = false; toast('Sessão encerrada. Bom descanso!'); };
  useEffect(() => {
    if (hyper && !alerted.current) { alerted.current = true; notify('Dito', `Você está há ${Math.floor(sessionMin / 60)}h nisso. Que tal uma pausa?`, 'hiperfoco'); }
  }, [hyper]);

  // Água no hiperfoco: a cada 45 min de sessão, um lembrete gentil.
  useEffect(() => {
    const bloco = Math.floor(sessionMin / 45);
    if (running && bloco > 0 && bloco > aguaAvisada.current) { aguaAvisada.current = bloco; notify('Dito', 'Um gole de água? 💧 Você está focado há um tempo.', 'agua-foco'); toast('💧 Um gole de água?'); }
  }, [sessionMin, running]);

  const start = () => {
    const now = Date.now();
    const fresh = !t.sessionStart || !t.lastActive || now - t.lastActive > 10 * 60000;
    if (fresh) alerted.current = false;
    save({ ...t, endAt: now + t.leftMs, sessionStart: fresh ? now : t.sessionStart, lastActive: now });
  };
  const pause = () => save({ ...t, endAt: null, leftMs: left, lastActive: Date.now() });
  const finish = () => {
    const usedMin = Math.round((t.length * 60000 - left) / 60000);
    if (usedMin >= 1) { addXp(Math.max(1, Math.round(usedMin / 5)) * 2, 'Foco'); registrar(usedMin); }
    save({ ...t, endAt: null, leftMs: t.length * 60000, lastActive: Date.now() });
    toast('Sessão encerrada. Bom trabalho!');
  };
  const setLen = (m: number) => save({ ...t, length: m, leftMs: m * 60000, endAt: null });
  const pausaBoa = async (p: string) => { await addXp(5, 'Pausa boa'); save({ ...t, sessionStart: null, lastActive: null }); alerted.current = false; toast(`${p}. Boa pausa! +5 XP`); };

  const total = t.length * 60000;
  const frac = left / total;
  const mm = String(Math.floor(left / 60000)).padStart(2, '0');
  const ss = String(Math.floor((left % 60000) / 1000)).padStart(2, '0');
  const C = 2 * Math.PI * 112;

  return (
    <>
      <Titulo id="foco" />
      <div className="row" style={{ alignItems: 'stretch', gap: 20 }}>
        <section className="card col" style={{ flex: '3 1 380px', alignItems: 'center', gap: 16, padding: 30, borderRadius: 28 }} aria-label="Timer">
          <div className="muted">Focando em</div>
          <select className="input" style={{ maxWidth: 420, textAlign: 'center', fontWeight: 800, fontSize: 18 }} value={t.taskId || ''} onChange={(e) => save({ ...t, taskId: e.target.value || null })} aria-label="Tarefa do foco">
            <option value="">Sem tarefa (foco livre)</option>
            {openTasks(tasks).map((x) => <option key={x.id} value={x.id}>{x.title}</option>)}
          </select>
          {task?.first_step && <div className="muted">Passo: {task.first_step}</div>}
          <div style={{ position: 'relative', width: 260, height: 260 }}>
            <svg width="260" height="260" viewBox="0 0 260 260" role="img" aria-label={`Faltam ${mm} minutos`}>
              <circle cx="130" cy="130" r="112" fill="none" stroke="var(--soft)" strokeWidth="22" />
              <circle cx="130" cy="130" r="112" fill="none" stroke="var(--primary)" strokeWidth="22" strokeLinecap="round" strokeDasharray={C} strokeDashoffset={C * (1 - frac)} transform="rotate(-90 130 130)" style={{ transition: 'stroke-dashoffset 1s linear' }} />
            </svg>
            <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
              <div style={{ fontSize: 54, fontWeight: 800 }}>{mm}:{ss}</div>
              <div className="muted small">de {t.length} min</div>
            </div>
          </div>
          <div className="row" style={{ justifyContent: 'center' }}>
            {running ? <button className="btn big primary principal" onClick={pause}>Pausar</button> : <button className="btn big primary principal" onClick={start}>Começar</button>}
            <button className="btn big" onClick={finish}>Terminei</button>
          </div>
          <div className="foco-tempos" role="group" aria-label="Tempo do foco">
            {[...PADROES, ...(PADROES.includes(t.length) ? [] : [t.length])].sort((x, y) => x - y).map((m) => <button key={m} type="button" className={m === t.length ? 'on' : ''} aria-pressed={m === t.length} onClick={() => { setLen(m); setOutro(false); }} disabled={running}>{fmtMin(m)}</button>)}
            <button type="button" className={outro ? 'on' : ''} aria-expanded={outro} onClick={() => { setEscolha(t.length); setOutro(!outro); }} disabled={running}>Outro</button>
          </div>
          {outro && !running && (
            <div className="foco-outro" role="group" aria-label="Escolher o tempo do foco">
              <button type="button" aria-label="Menos 5 minutos" onClick={() => setEscolha(Math.max(5, escolha - 5))}>−</button>
              <b aria-live="polite">{fmtMin(escolha)}</b>
              <button type="button" aria-label="Mais 5 minutos" onClick={() => setEscolha(Math.min(240, escolha + 5))}>+</button>
              <button type="button" className="ok" onClick={() => { setLen(escolha); setOutro(false); }}>Usar</button>
            </div>
          )}
        </section>

        <div className="col" style={{ flex: '2 1 280px', minWidth: 0, gap: 20 }}>
          <section className={`card col ${hyper ? 'soft' : ''}`} aria-label="Alerta de hiperfoco">
            <div className="row" style={{ gap: 8 }}>
              <h2 className="h2 grow">{hyper ? `Você está há ${Math.floor(sessionMin / 60)}h${String(sessionMin % 60).padStart(2, '0')} nisso` : 'Hiperfoco'}</h2>
              <Help label="O que é o alerta de hiperfoco?">Lembra de fazer uma pausa após {settings.hyperfocus_min} min seguidos.</Help>
            </div>
            {hyper ? (
              <>
                <div>Que tal uma pausa curta? Escolha uma pausa boa aqui embaixo.</div>
                <div className="row" style={{ gap: 8 }}>
                  <button className="btn" style={{ background: 'var(--card)' }} onClick={() => { save({ ...t, sessionStart: Date.now() }); alerted.current = false; }}>Continuar mais um pouco</button>
                  <button className="btn" style={{ background: 'var(--card)' }} onClick={encerrar}>Encerrei por hoje</button>
                </div>
              </>
            ) : <div className="row" style={{ gap: 8 }}><span className="muted grow">{sessaoViva ? `Sessão de ${sessionMin} min até agora.` : 'Nenhuma sessão agora. Tudo tranquilo.'}</span>{sessaoViva && !running && <button className="btn link" onClick={encerrar}>Encerrar sessão</button>}</div>}
          </section>

          <EstatisticasFoco sessoes={sessoes.itens.map((x) => x.dados)} />

          <section className="card col" aria-label="Pausas boas">
            <div className="row" style={{ gap: 8 }}>
              <h2 className="h2 grow">Pausas boas</h2>
              <Help label="O que são pausas boas?">Pausas curtas que recarregam de verdade e dão +5 XP.</Help>
            </div>
            <div className="row" style={{ gap: 8 }}>
              {pausas.map((p) => <button key={p} className="btn" style={{ borderRadius: 999 }} onClick={() => pausaBoa(p)}>{p}</button>)}
            </div>
            <form className="row" style={{ gap: 6 }} onSubmit={(e) => { e.preventDefault(); if (!nova.trim() || !obterUidStorageConta()) return; const n = [...pausas, nova.trim()]; setPausas(n); salvarItemConta('tempus.pausas', JSON.stringify(n)); setNova(''); }}>
              <input className="input grow" style={{ minHeight: 40 }} placeholder="Criar uma pausa sua" value={nova} onChange={(e) => setNova(e.target.value)} />
            </form>
          </section>
        </div>
      </div>
      <MusicaFoco />
    </>
  );
}

function EstatisticasFoco({ sessoes }: { sessoes: SessaoFoco[] }) {
  const dias = Array.from({ length: 7 }, (_, i) => ymd(addDays(new Date(), i - 6)));
  const porDia = dias.map((d) => sessoes.filter((s) => ymd(new Date(s.inicio)) === d).reduce((a, s) => a + s.min, 0));
  const max = Math.max(30, ...porDia);
  const porLista: Record<string, number> = {};
  const porHora: Record<number, number> = {};
  for (const s of sessoes) { porLista[s.lista] = (porLista[s.lista] || 0) + s.min; const h = new Date(s.inicio).getHours(); porHora[h] = (porHora[h] || 0) + s.min; }
  const melhor = Object.entries(porHora).sort((a, b) => b[1] - a[1])[0];
  const semana = porDia.reduce((a, b) => a + b, 0);
  return (
    <section className="card col" aria-label="Estatísticas de foco">
      <h2 className="h2"><Ic e="📊" /> Seu foco</h2>
      {!sessoes.length ? <div className="small muted">Depois da primeira sessão, aparecem aqui seus minutos por dia, por lista e seu melhor horário.</div> : (
        <>
          <div className="small muted">{semana} min nos últimos 7 dias{melhor ? ` · melhor horário: ${melhor[0]}h` : ''}</div>
          <div className="barras-foco">{dias.map((d, i) => <div key={d} title={`${porDia[i]} min`}><i style={{ height: `${(porDia[i] / max) * 100}%` }} /><span className="small muted">{['D', 'S', 'T', 'Q', 'Q', 'S', 'S'][new Date(d + 'T12:00').getDay()]}</span></div>)}</div>
          <div className="col" style={{ gap: 4 }}>{Object.entries(porLista).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([l, m]) => <div key={l} className="row small" style={{ gap: 6 }}><span className="lista-ponto" style={{ background: listaVisual(l).cor }} /><span className="grow">{comIcone(`${listaVisual(l).icone} ${l}`)}</span><span className="muted">{m} min</span></div>)}</div>
        </>
      )}
    </section>
  );
}
