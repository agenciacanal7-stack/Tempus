import { Ic, comIcone } from './Ic';
import { useState } from 'react';
import { useTempus, openTasks } from '../store';
import { useCuidados } from '../cuidados';
import { TaskRow } from './TaskRow';
import { Help } from './Help';
import { toast } from './Toast';
import { HoraPicker } from './HoraPicker';
import { today } from '../dates';
import { RECIPIENTES, recipiente, ritmoAgua, porcoes, litros, ehGarrafa } from '../agua';
import { intervaloAgua } from '../cuidados';

const agoraHM = () => { const d = new Date(); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
const hm = (iso: string) => new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

function useTudo() {
  const { tasks, addTask } = useTempus();
  const c = useCuidados();
  return { tasks, addTask, ...c };
}

export function AguaCard() {
  const { agua, meta, copo, beber, desbeber } = useTudo();
  const { saveSettings } = useTempus();
  const [outro, setOutro] = useState(false);
  const pct = meta ? Math.min(100, Math.round((agua / meta) * 100)) : 0;
  const r = recipiente(copo);
  const ritmo = ritmoAgua(meta, agua);
  const garrafa = ehGarrafa(copo);
  const total = Math.max(1, Math.ceil(meta / copo));
  const atual = Math.floor(agua / copo);
  const totalVis = Math.max(total, atual + (agua % copo > 0 ? 1 : 0));
  const bebidoNela = agua - atual * copo;
  const resta = copo - bebidoNela;
  const metaBatida = agua >= meta;
  const trocar = (ml: number) => saveSettings({ agua_copo_ml: ml, water_every_min: meta ? intervaloAgua(meta, ml) : 0 });
  const beberToast = async (ml: number) => { await beber(ml); const acabou = garrafa && ml >= resta; toast(`💧 +${ml} ml. ${agua + ml >= meta ? 'Meta batida!' : acabou ? `Garrafa terminada! Agora a próxima. Faltam ${litros(Math.max(0, meta - agua - ml))}.` : `Faltam ${litros(Math.max(0, meta - agua - ml))}.`}`); };
  return (
    <section className="card col" aria-label="Água">
      <div className="row" style={{ gap: 8, alignItems: 'baseline' }}>
        <h2 className="h2 grow"><Ic e="💧" /> Água</h2>
        <strong style={{ fontSize: 22 }}>{litros(agua)}</strong>
        <span className="muted small">de {litros(meta)}</span>
      </div>
      <div className="agua-linha">
        <svg className="garrafa" viewBox="0 0 60 120" role="img" aria-label={`Restam ${resta} ml ${garrafa ? 'nesta garrafa' : 'neste copo'}`}>
          <defs><clipPath id="garrafa-corpo"><path d="M22 4h16v14c0 4 12 8 12 20v72a6 6 0 0 1-6 6H16a6 6 0 0 1-6-6V38c0-12 12-16 12-20z" /></clipPath></defs>
          <g clipPath="url(#garrafa-corpo)"><rect x="0" y="0" width="60" height="120" fill="var(--soft)" /><rect className="garrafa-agua" x="0" y={120 - (resta / copo) * 112} width="60" height="120" fill="#7FB3D5" /></g>
          <path d="M22 4h16v14c0 4 12 8 12 20v72a6 6 0 0 1-6 6H16a6 6 0 0 1-6-6V38c0-12 12-16 12-20z" fill="none" stroke="var(--line)" strokeWidth="2.5" />
        </svg>
        <div className="col" style={{ gap: 8, flex: 1, minWidth: 0 }}>
          {metaBatida ? <div className="agua-status"><b className="ok">Meta batida! Que bom. <Ic e="💧" /></b><span className="muted small">{bebidoNela > 0 ? `Na garrafa atual restam ${resta} ml, se quiser.` : 'Pode parar por aqui ou seguir bebendo.'}</span></div> : (
            <div className="agua-status">
              <b>{garrafa ? 'Garrafa' : 'Copo'} {atual + 1} de {total}</b>
              <span className="muted small">{bebidoNela > 0 ? `Já bebeu ${bebidoNela} ml dela. Restam ${resta} ml.` : `Cheia: ${litros(copo)}. Vai marcando conforme bebe.`}</span>
            </div>
          )}
          <div className="agua-garrafinhas" aria-label={`${atual} de ${total} terminadas`}>
            {Array.from({ length: totalVis }, (_, i) => { const f = i < atual ? 1 : i === atual ? bebidoNela / copo : 0; return <span key={i} className={`garrafinha ${f >= 1 ? 'cheia' : ''}`} title={f >= 1 ? 'Terminada' : i === atual ? 'Bebendo agora' : 'Próxima'}><i style={{ height: `${Math.round(f * 100)}%` }} /></span>; })}
          </div>
          {!metaBatida && <div className="small">{ritmo.noRitmo ? <span className="ok">● No ritmo do dia</span> : <span>Um pouco atrás do ritmo: {litros(ritmo.atras)}. {garrafa ? 'Um gole maior' : 'Um copo'} agora já ajuda.</span>}</div>}
          <div className="row" style={{ gap: 8 }}>
            {garrafa ? <>
              {[0.25, 0.5].map((f) => { const ml = Math.min(resta, Math.round(copo * f)); return ml < resta ? <button key={f} type="button" className="btn" onClick={() => beberToast(ml)}>Bebi {f === 0.25 ? '¼' : '½'} ({ml} ml)</button> : null; })}
              <button type="button" className="btn primary principal" onClick={() => beberToast(resta)}>✓ Terminei {bebidoNela > 0 ? 'o resto' : 'a garrafa'} ({resta} ml)</button>
            </> : porcoes(copo).map((p, i) => <button key={p.nome} type="button" className={`btn ${i === 0 ? 'primary principal' : ''}`} onClick={() => beberToast(p.ml)}>{p.nome}</button>)}
            <button type="button" className="btn ghost" onClick={() => setOutro(!outro)}>Outra quantidade</button>
            {agua > 0 && <button type="button" className="btn link" onClick={desbeber} aria-label="Desfazer o último registro">Desfazer</button>}
          </div>
          {outro && <div className="row" style={{ gap: 6 }}>{[100, 150, 200, 300, 350, 400, 600, 750].map((ml) => <button key={ml} type="button" className="tag add" onClick={() => { beberToast(ml); setOutro(false); }}>+{ml} ml</button>)}</div>}
        </div>
      </div>
      <div className="col" style={{ gap: 6 }}>
        <span className="small muted">Você bebe em: <b><Ic e={r.icone} /> {r.nome}</b></span>
        <div className="segmentos recipientes">
          {RECIPIENTES.map((x) => <button key={x.ml} type="button" className={copo === x.ml ? 'on' : ''} onClick={() => trocar(x.ml)}><Ic e={x.icone} /> {x.nome.replace('Garrafa ', '')}</button>)}
        </div>
      </div>
    </section>
  );
}

export function RemediosCard() {
  const { doses, tomar } = useTudo();
  const agora = agoraHM();
  return (
    <section className="card col" aria-label="Remédios">
      <div className="row" style={{ gap: 8 }}>
        <h2 className="h2 grow"><Ic e="💊" /> Remédios</h2>
        <Help label="Como funcionam os remédios?">Cadastre em Ajustes › Rotina e cuidados. O Tempus avisa na hora e, se você não marcar, lembra de novo com carinho 30 min depois.</Help>
      </div>
      {doses.length ? (
        <ul className="doses">
          {doses.map((d) => (
            <li key={d.key} className={d.tomado ? 'tomado' : d.hora <= agora ? 'agora' : ''}>
              <span className="dose-hora">{d.hora}</span>
              <span className="grow"><strong>{d.nome}</strong>{d.dose ? <span className="muted"> · {d.dose}</span> : null}</span>
              <button type="button" className={`btn ${d.tomado ? 'ghost' : 'primary'}`} style={{ minHeight: 38, padding: '6px 14px' }} onClick={() => tomar(d)} aria-pressed={Boolean(d.tomado)}>
                {d.tomado ? `✓ ${hm(d.tomado.created_at)}` : 'Tomei'}
              </button>
            </li>
          ))}
        </ul>
      ) : <a className="small" href="#ajustes" onClick={() => localStorage.setItem('tempus.ajustes', 'rotina')}>Cadastrar remédios e horários</a>}
    </section>
  );
}

export function OutrosCuidadosCard() {
  const { tasks, addTask } = useTudo();
  const [novo, setNovo] = useState(false);
  const [f, setF] = useState({ nome: '', hora: '', repetir: 'diario' });
  const deCuidado = openTasks(tasks).filter((t) => (t.tags || []).includes('cuidado') && t.due_date === today());
  const criar = async () => {
    if (!f.nome.trim()) return;
    await addTask(f.nome.trim(), { title: f.nome.trim(), due_date: today(), due_time: f.hora || null, repeat: f.repetir || null, tags: ['cuidado'], kind: 'tarefa' });
    toast('Cuidado criado');
    setF({ nome: '', hora: '', repetir: 'diario' }); setNovo(false);
  };
  return (
    <section className="card col" aria-label="Outros cuidados">
      <div className="row" style={{ gap: 8 }}>
        <h2 className="h2 grow"><Ic e="🏃" /> Outros cuidados</h2>
        <button type="button" className="tag add" onClick={() => setNovo(!novo)}>+ cuidado</button>
      </div>
      {novo && (
        <div className="col" style={{ gap: 8 }}>
          <input className="input" value={f.nome} onChange={(e) => setF({ ...f, nome: e.target.value })} placeholder="Ex.: Academia, alongar, meditar" aria-label="Nome do cuidado" />
          <div className="row" style={{ gap: 8 }}>
            <HoraPicker value={f.hora} onChange={(v) => setF({ ...f, hora: v })} rotulo="Horário" />
            <select className="input" value={f.repetir} onChange={(e) => setF({ ...f, repetir: e.target.value })} style={{ width: 'auto' }} aria-label="Repetir">
              <option value="diario">Todo dia</option><option value="dias_uteis">Dias úteis</option><option value="semanal">Toda semana</option><option value="">Só hoje</option>
            </select>
            <button type="button" className="btn primary" onClick={criar}>Criar</button>
          </div>
        </div>
      )}
      {deCuidado.length ? <div>{deCuidado.map((t) => <TaskRow key={t.id} task={t} />)}</div> : !novo && <div className="small muted">Academia, alongar, sol… Crie e o Tempus lembra.</div>}
    </section>
  );
}

// Resumo de uma linha para a tela Hoje: leva para a tela Cuidados.
export function CuidadosResumo() {
  const { agua, meta, doses } = useTudo();
  const agora = agoraHM();
  const pend = doses.filter((d) => !d.tomado && d.hora <= agora).length;
  return (
    <a href="#cuidados" className="card row cuidados-resumo" aria-label="Ver cuidados">
      <span><Ic e="💧" /> <strong>{(agua / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}</strong> de {(meta / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} L</span>
      {doses.length > 0 && <span><Ic e="💊" /> {pend ? <strong>{pend === 1 ? '1 remédio na hora' : `${pend} remédios na hora`}</strong> : 'remédios em dia'}</span>}
      <span className="grow" />
      <span className="small muted">Cuidados ›</span>
    </a>
  );
}
