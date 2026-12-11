import { useState } from 'react';
import { useTempus, openTasks } from '../store';
import { useCuidados } from '../cuidados';
import { TaskRow } from './TaskRow';
import { Help } from './Help';
import { toast } from './Toast';
import { today } from '../dates';

const agoraHM = () => { const d = new Date(); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
const hm = (iso: string) => new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

// Cartão de cuidados do dia: água com meta, remédios com horário e tarefas de cuidado (academia, alongar…).
export function Cuidados() {
  const { tasks, addTask } = useTempus();
  const { agua, meta, copo, doses, beber, desbeber, tomar } = useCuidados();
  const [novo, setNovo] = useState(false);
  const [f, setF] = useState({ nome: '', hora: '', repetir: 'diario' });
  const copos = Math.ceil(meta / copo);
  const bebidos = Math.floor(agua / copo);
  const pct = Math.min(100, Math.round((agua / meta) * 100));
  const agora = agoraHM();
  const deCuidado = openTasks(tasks).filter((t) => (t.tags || []).includes('cuidado') && t.due_date === today());

  const criar = async () => {
    if (!f.nome.trim()) return;
    await addTask(f.nome.trim(), { title: f.nome.trim(), due_date: today(), due_time: f.hora || null, repeat: f.repetir || null, tags: ['cuidado'], kind: 'tarefa' });
    toast('Cuidado criado');
    setF({ nome: '', hora: '', repetir: 'diario' }); setNovo(false);
  };

  return (
    <section className="card col cuidados" aria-label="Cuidados de hoje">
      <div className="row" style={{ gap: 8 }}>
        <h2 className="h2 grow">Cuidados</h2>
        <Help label="Como funcionam os cuidados?">Água com meta do dia, remédios com horário e cuidados como academia ou alongar. O Tempus avisa na hora certa. Você ajusta tudo em Ajustes › Rotina e cuidados.</Help>
      </div>

      <div className="cuidado-bloco">
        <div className="row" style={{ gap: 8, alignItems: 'baseline' }}>
          <span className="cuidado-titulo">💧 Água</span>
          <span className="grow" />
          <strong style={{ fontSize: 20 }}>{(agua / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 2 })} L</strong>
          <span className="muted small">de {(meta / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 2 })} L</span>
        </div>
        <div className="copos" role="img" aria-label={`${bebidos} de ${copos} copos`}>
          {Array.from({ length: copos }, (_, i) => <span key={i} className={i < bebidos ? 'cheio' : ''} />)}
        </div>
        <div className="row" style={{ gap: 8 }}>
          <button type="button" className="btn primary" onClick={beber}>+ 1 copo ({copo} ml)</button>
          {agua > 0 && <button type="button" className="btn link" onClick={desbeber} aria-label="Desfazer o último copo">Desfazer</button>}
          {pct >= 100 && <span className="ok small">Meta batida! 🎉</span>}
        </div>
      </div>

      <div className="cuidado-bloco">
        <span className="cuidado-titulo">💊 Remédios</span>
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
      </div>

      <div className="cuidado-bloco">
        <div className="row" style={{ gap: 8 }}>
          <span className="cuidado-titulo grow">🏃 Outros cuidados</span>
          <button type="button" className="tag add" onClick={() => setNovo(!novo)}>+ cuidado</button>
        </div>
        {novo && (
          <div className="col" style={{ gap: 8 }}>
            <input className="input" value={f.nome} onChange={(e) => setF({ ...f, nome: e.target.value })} placeholder="Ex.: Academia, alongar, meditar" aria-label="Nome do cuidado" />
            <div className="row" style={{ gap: 8 }}>
              <input className="input" type="time" value={f.hora} onChange={(e) => setF({ ...f, hora: e.target.value })} style={{ width: 120 }} aria-label="Horário" />
              <select className="input" value={f.repetir} onChange={(e) => setF({ ...f, repetir: e.target.value })} style={{ width: 'auto' }} aria-label="Repetir">
                <option value="diario">Todo dia</option><option value="dias_uteis">Dias úteis</option><option value="semanal">Toda semana</option><option value="">Só hoje</option>
              </select>
              <button type="button" className="btn primary" onClick={criar}>Criar</button>
            </div>
          </div>
        )}
        {deCuidado.length ? <div>{deCuidado.map((t) => <TaskRow key={t.id} task={t} />)}</div> : !novo && <div className="small muted">Academia, alongar, sol… Crie e o Tempus lembra.</div>}
      </div>
    </section>
  );
}
