import { Ic, comIcone } from './Ic';
import { useState } from 'react';
import { useTempus, contarDiasPeriodo, PRIORIDADES, type Task } from '../store';
import { TaskEditor } from './TaskEditor';
import { ContinuarDepois, useProgresso } from './ContinuarDepois';
import { EstenderTempo } from './EstenderTempo';
import { toast } from './Toast';
import { fmtDuration, shortDate, today, tomorrow } from '../dates';
import { listaVisual } from '../listas';
import { useItensCompartilhado } from '../itens';
import { topicos, type FotoTarefa } from './TaskRow';
import { AvisosAoVivo } from './AvisosTarefa';
import { ehImagemAnexo, formatarTamanhoAnexo, type AnexoTarefa } from '../anexos';

const diaBonito = (d: string) => (d === today() ? 'Hoje' : d === tomorrow() ? 'Amanhã' : shortDate(d));

// Tocar numa tarefa abre só para ver: informações + Começar foco, Estender, Continuar depois e Feito.
// Editar e Apagar ficam no topo; o editor só abre quando a pessoa pede.
export function TaskView({ task: inicial, onClose }: { task: Task; onClose: () => void }) {
  const { tasks, completeTask, reopenTask, updateTask, deleteTask, addTask } = useTempus();
  const task = tasks.find((t) => t.id === inicial.id) || inicial;
  const [modo, setModo] = useState<'ver' | 'editar' | 'continuar' | 'estender'>('ver');
  const [confirmar, setConfirmar] = useState(false);
  const prog = useProgresso(task.id);
  const foto = useItensCompartilhado<FotoTarefa>('foto').find((f) => f.dados.task_id === task.id);
  const anexos = useItensCompartilhado<AnexoTarefa>('anexo').filter((a) => a.dados.task_id === task.id);
  const premio = useItensCompartilhado<{ task_id: string; texto: string }>('recompensa').find((r) => r.dados.task_id === task.id)?.dados.texto;
  const done = Boolean(task.done_at);
  const nota = task.kind === 'nota';
  const subs = task.subtasks || [];
  const feitas = subs.filter((x) => x.done).length;
  const prio = PRIORIDADES.find((p) => p.id === (task.priority || (task.essential ? 'essencial' : 'normal')));

  const marcarSub = (k: number) => updateTask(task.id, { subtasks: subs.map((x, i) => (i === k ? { ...x, done: !x.done } : x)) });
  const concluir = async () => {
    const pts = await completeTask(task);
    toast(`Boa! +${pts} XP`, { label: 'Desfazer', run: () => reopenTask(task) });
    if (premio) setTimeout(() => toast(`🎁 Sua recompensa: ${premio}. Aproveite!`), 2600);
    onClose();
  };
  const focar = () => { onClose(); window.location.hash = `foco/${task.id}`; window.scrollTo(0, 0); };
  const apagar = async () => {
    if (!confirmar) { setConfirmar(true); return; }
    onClose();
    await deleteTask(task.id);
    const { id: _id, created_at: _c, gcal_event_id: _g, ...resto } = task;
    toast('Tarefa apagada.', { label: 'Desfazer', run: () => { addTask(task.title, { ...resto, gcal_event_id: null }); } });
  };

  if (modo === 'editar') return <TaskEditor task={task} onClose={() => setModo('ver')} />;

  const multidia = Boolean(task.due_date && task.end_date && task.end_date > task.due_date);
  const diasPeriodo = multidia ? contarDiasPeriodo(task.due_date, task.end_date) : 1;
  const textoData = task.due_date
    ? multidia
      ? `${diaBonito(task.due_date)} até ${diaBonito(task.end_date!)} (${diasPeriodo} dias${task.all_day ? ' · dia inteiro' : ''})`
      : diaBonito(task.due_date) + (task.all_day ? ' · Dia inteiro' : task.due_time ? ` às ${task.due_time.slice(0, 5)}` : '')
    : task.due_time ? task.due_time.slice(0, 5) : '';

  const infos: [string, string][] = [
    textoData ? ['📅', textoData] : null,
    !task.all_day && task.minutes ? ['⏱️', fmtDuration(task.minutes)] : null,
    task.list && task.list !== 'Geral' ? [listaVisual(task.list).icone, task.list] : null,
    task.repeat ? ['↻', 'Repete'] : null,
    task.kind === 'compromisso' ? ['📅', 'Na agenda'] : null,
  ].filter(Boolean) as [string, string][];

  return (
    <>
      <div className="overlay painel-fundo" onClick={onClose} onKeyDown={(e) => { if (e.key === 'Escape') onClose(); }}>
        <div className="modal painel ver-tarefa" role="dialog" aria-label={`Tarefa: ${task.title}`} onClick={(e) => e.stopPropagation()}>
          <div className="row painel-topo ver-topo">
            <div className="grow" />
            <button type="button" className="btn ghost pequeno" onClick={() => setModo('editar')}><Ic e="✏️" /> Editar</button>
            <button type="button" className={`btn ghost pequeno ${confirmar ? 'perigo' : ''}`} onClick={apagar}><Ic e="🗑️" /> {confirmar ? 'Toque de novo para apagar' : 'Apagar'}</button>
            <button type="button" className="btn ghost pequeno" aria-label="Fechar" onClick={onClose}>✕</button>
          </div>

          <h2 className="h2 ver-titulo" style={{ textDecoration: done ? 'line-through' : 'none', opacity: done ? 0.6 : 1 }}>
            {prio && prio.id !== 'normal' && <span className="prio" style={{ background: prio.cor }} title={prio.nome} />}
            {task.title}
          </h2>

          {(infos.length > 0 || (prio && prio.id !== 'normal') || done || (prog && !done)) && (
            <div className="ver-infos">
              {done && <span className="tag">✓ Feita</span>}
              {prio && prio.id !== 'normal' && <span className="tag" style={{ background: prio.cor, color: '#fff' }}>{prio.nome}</span>}
              {infos.map(([i, t]) => <span key={i + t} className="tag">{comIcone(`${i} ${t}`)}</span>)}
              {prog && !done && <span className="tag progresso-chip">◐ {prog.dados.pct}% feito</span>}
              {(task.tags || []).map((g) => <span key={g} className="tag">#{g}</span>)}
            </div>
          )}

          {!nota && !done && <AvisosAoVivo task={task} />}

          {task.first_step && !done && (
            <div className="ver-bloco"><div className="small muted">Primeiro passo</div><div>{task.first_step}</div></div>
          )}

          {subs.length > 0 && (
            <div className="ver-bloco">
              <div className="small muted">Subtarefas · {feitas} de {subs.length}</div>
              <ul className="task-subs">
                {subs.map((x, k) => (
                  <li key={k} className={x.done ? 'feito' : ''}>
                    <button type="button" onClick={() => marcarSub(k)} aria-pressed={x.done}><span className={`caixinha ${x.done ? 'ok' : ''}`} /><span>{x.t}</span></button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {task.notes && (
            <div className="ver-bloco"><div className="small muted">Notas</div><ul className="nota-topicos">{topicos(task.notes).map((x, k) => <li key={k}>{x}</li>)}</ul></div>
          )}
          {premio && !done && <div className="ver-bloco small"><Ic e="🎁" /> Depois: {premio}</div>}
          {foto && <img src={foto.dados.foto} alt={`Foto de ${task.title}`} style={{ maxWidth: '100%', maxHeight: 240, objectFit: 'contain', borderRadius: 12, alignSelf: 'flex-start' }} />}
          {anexos.length > 0 && (
            <div className="ver-bloco col" style={{ gap: 8 }}>
              <div className="small muted">Anexos · {anexos.length}</div>
              <div className="col" style={{ gap: 6 }}>
                {anexos.map((ax) => (
                  <a key={ax.id} href={ax.dados.dataUrl} download={ax.dados.nome} className="row" style={{ gap: 8, alignItems: 'center', padding: '6px 10px', borderRadius: 10, background: 'var(--soft)', textDecoration: 'none', color: 'inherit' }}>
                    {ehImagemAnexo(ax.dados.mime)
                      ? <img src={ax.dados.dataUrl} alt={ax.dados.nome} style={{ width: 42, height: 42, objectFit: 'cover', borderRadius: 8, flex: 'none' }} />
                      : <Ic e="📄" size={18} />}
                    <span className="small grow" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{ax.dados.nome}</span>
                    <span className="small muted" style={{ fontSize: 11 }}>{formatarTamanhoAnexo(ax.dados.tamanho)}</span>
                  </a>
                ))}
              </div>
            </div>
          )}

          {!nota && (
            <div className="painel-rodape ver-acoes">
              {done ? (
                <button type="button" className="btn ghost" onClick={() => { reopenTask(task); toast('Voltou para a lista.'); }}>↺ Desmarcar como feita</button>
              ) : (
                <>
                  <button type="button" className="btn primary principal ver-foco" onClick={focar}>▶ Começar foco</button>
                  <button type="button" className="btn ghost" onClick={concluir}>✓ Feito</button>
                  <button type="button" className="btn ghost" onClick={() => setModo('estender')}><Ic e="⏱️" /> Estender o tempo</button>
                  <button type="button" className="btn ghost" onClick={() => setModo('continuar')}>◐ Continuar depois</button>
                </>
              )}
            </div>
          )}
        </div>
      </div>
      {modo === 'continuar' && <ContinuarDepois task={task} onClose={() => setModo('ver')} />}
      {modo === 'estender' && <EstenderTempo task={task} onClose={() => setModo('ver')} />}
    </>
  );
}
