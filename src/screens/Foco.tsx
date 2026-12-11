import { useEffect, useRef, useState } from 'react';
import { useTempus, openTasks } from '../store';
import { Help } from '../components/Help';
import { toast } from '../components/Toast';
import { ding } from '../components/Confetti';
import { notify } from '../notify';

type Timer = { taskId: string | null; length: number; endAt: number | null; leftMs: number; sessionStart: number | null; lastActive: number | null };
const KEY = 'tempus.foco';
const load = (): Timer => { try { return JSON.parse(localStorage.getItem(KEY) || '') as Timer; } catch { return { taskId: null, length: 25, endAt: null, leftMs: 25 * 60000, sessionStart: null, lastActive: null }; } };
const PAUSAS_PADRAO = ['Beber água', 'Alongar', 'Uma música', 'Respirar 1 min', 'Olhar pela janela', 'Um lanchinho'];

let noise: { ctx: AudioContext; src: AudioBufferSourceNode } | null = null;
function startRain() {
  stopRain();
  const ctx = new AudioContext();
  const buf = ctx.createBuffer(1, ctx.sampleRate * 4, ctx.sampleRate);
  const d = buf.getChannelData(0); let last = 0;
  for (let i = 0; i < d.length; i++) { const w = Math.random() * 2 - 1; last = (last + 0.02 * w) / 1.02; d[i] = last * 3.2; }
  const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
  const g = ctx.createGain(); g.gain.value = 0.35; src.connect(g).connect(ctx.destination); src.start();
  noise = { ctx, src };
}
function stopRain() { if (noise) { noise.src.stop(); noise.ctx.close(); noise = null; } }

export function Foco({ taskParam }: { taskParam?: string }) {
  const { tasks, settings, addXp } = useTempus();
  const [t, setT] = useState<Timer>(load);
  const [, tick] = useState(0);
  const [rain, setRain] = useState(false);
  const [pausas, setPausas] = useState<string[]>(() => JSON.parse(localStorage.getItem('tempus.pausas') || 'null') || PAUSAS_PADRAO);
  const [nova, setNova] = useState('');
  const alerted = useRef(false);

  const save = (n: Timer) => { setT(n); localStorage.setItem(KEY, JSON.stringify(n)); };

  useEffect(() => {
    if (!taskParam) return;
    const [id, mins] = taskParam.split(':');
    const len = mins ? Number(mins) : 25;
    if (id !== t.taskId || mins) save({ ...t, taskId: id, length: len, leftMs: len * 60000, endAt: null });
  }, [taskParam]);

  useEffect(() => { const id = setInterval(() => tick((x) => x + 1), 1000); return () => { clearInterval(id); }; }, []);
  useEffect(() => () => stopRain(), []);

  const running = t.endAt !== null;
  const left = running ? Math.max(0, (t.endAt as number) - Date.now()) : t.leftMs;
  const task = tasks.find((x) => x.id === t.taskId) || null;

  // Fim do tempo.
  useEffect(() => {
    if (running && left <= 0) {
      const pts = Math.max(1, Math.round(t.length / 5)) * 2;
      save({ ...t, endAt: null, leftMs: t.length * 60000, lastActive: Date.now() });
      addXp(pts, 'Foco');
      if (settings.sounds) ding();
      notify('Tempus', `Tempo! Você focou ${t.length} min. +${pts} XP`, 'foco');
      toast(`Tempo! +${pts} XP. Que tal uma pausa boa?`);
    }
  });

  const sessionMin = t.sessionStart ? Math.floor((Date.now() - t.sessionStart) / 60000) : 0;
  const hyper = sessionMin >= settings.hyperfocus_min;
  useEffect(() => {
    if (hyper && !alerted.current) { alerted.current = true; notify('Tempus', `Você está há ${Math.floor(sessionMin / 60)}h nisso. Que tal uma pausa?`, 'hiperfoco'); }
  }, [hyper]);

  const start = () => {
    const now = Date.now();
    const fresh = !t.sessionStart || !t.lastActive || now - t.lastActive > 10 * 60000;
    if (fresh) alerted.current = false;
    save({ ...t, endAt: now + t.leftMs, sessionStart: fresh ? now : t.sessionStart, lastActive: now });
  };
  const pause = () => save({ ...t, endAt: null, leftMs: left, lastActive: Date.now() });
  const finish = () => {
    const usedMin = Math.round((t.length * 60000 - left) / 60000);
    if (usedMin >= 1) addXp(Math.max(1, Math.round(usedMin / 5)) * 2, 'Foco');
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
      <h1 className="title">Foco</h1>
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
            {running ? <button className="btn big primary" onClick={pause}>Pausar</button> : <button className="btn big primary" onClick={start}>Começar</button>}
            <button className="btn big" onClick={finish}>Terminei</button>
          </div>
          <div className="row small" style={{ justifyContent: 'center', gap: 8 }}>
            <span className="muted">Tempo:</span>
            {[2, 5, 15, 25, 50].map((m) => <button key={m} className={`btn ${m === t.length ? 'primary' : 'ghost'}`} style={{ minHeight: 40, padding: '6px 12px', borderRadius: 999 }} onClick={() => setLen(m)} disabled={running}>{m}</button>)}
          </div>
          <div className="row small" style={{ justifyContent: 'center', gap: 8 }}>
            <span className="muted">Som:</span>
            <button className={`btn ${rain ? 'primary' : 'ghost'}`} style={{ minHeight: 40, padding: '6px 14px', borderRadius: 999 }} onClick={() => { if (rain) { stopRain(); setRain(false); } else { startRain(); setRain(true); } }}>Chuva</button>
            <button className={`btn ${!rain ? 'primary' : 'ghost'}`} style={{ minHeight: 40, padding: '6px 14px', borderRadius: 999 }} onClick={() => { stopRain(); setRain(false); }}>Silêncio</button>
          </div>
        </section>

        <div className="col" style={{ flex: '2 1 280px', minWidth: 0, gap: 20 }}>
          <section className={`card col ${hyper ? 'soft' : ''}`} aria-label="Alerta de hiperfoco">
            <div className="row" style={{ gap: 8 }}>
              <h2 className="h2 grow">{hyper ? `Você está há ${Math.floor(sessionMin / 60)}h${String(sessionMin % 60).padStart(2, '0')} nisso` : 'Hiperfoco'}</h2>
              <Help label="O que é o alerta de hiperfoco?">Quando você fica muito tempo numa coisa só, o Tempus lembra de parar um pouco. Hoje o aviso vem depois de {settings.hyperfocus_min} min. Você muda em Ajustes.</Help>
            </div>
            {hyper ? (
              <>
                <div>Que tal uma pausa curta? Escolha uma pausa boa aqui embaixo.</div>
                <button className="btn" style={{ alignSelf: 'flex-start', background: 'var(--card)' }} onClick={() => { save({ ...t, sessionStart: Date.now() }); alerted.current = false; }}>Mais um pouco</button>
              </>
            ) : <div className="muted">{t.sessionStart ? `Sessão de ${sessionMin} min até agora.` : 'Tudo tranquilo.'}</div>}
          </section>

          <section className="card col" aria-label="Pausas boas">
            <div className="row" style={{ gap: 8 }}>
              <h2 className="h2 grow">Pausas boas</h2>
              <Help label="O que são pausas boas?">Pausas que recarregam de verdade. Escolha uma, faça, e ganhe +5 XP. Você pode criar as suas.</Help>
            </div>
            <div className="row" style={{ gap: 8 }}>
              {pausas.map((p) => <button key={p} className="btn" style={{ borderRadius: 999 }} onClick={() => pausaBoa(p)}>{p}</button>)}
            </div>
            <form className="row" style={{ gap: 6 }} onSubmit={(e) => { e.preventDefault(); if (!nova.trim()) return; const n = [...pausas, nova.trim()]; setPausas(n); localStorage.setItem('tempus.pausas', JSON.stringify(n)); setNova(''); }}>
              <input className="input grow" style={{ minHeight: 40 }} placeholder="Criar uma pausa sua" value={nova} onChange={(e) => setNova(e.target.value)} />
            </form>
          </section>
        </div>
      </div>
    </>
  );
}
