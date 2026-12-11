import { useEffect, useRef, useState } from 'react';
import { useTempus, PRIORIDADES, type Task } from '../store';
import { TaskEditor } from './TaskEditor';
import { TimerTarefa } from './Timer';
import { toast } from './Toast';
import { fmtDuration, shortDate } from '../dates';
import { quebrarLinhas } from '../linhas';
import { listaVisual } from '../listas';
import { falar } from '../ia';
import { useItensCompartilhado } from '../itens';
import { fator, type Tempo } from '../estimativa';
import { ymd } from '../dates';

export type FotoTarefa = { task_id: string; foto: string };
function faltam(d: string) { const n = Math.round((new Date(d + 'T12:00').getTime() - new Date(ymd() + 'T12:00').getTime()) / 864e5); return n >= 2 && n <= 14 ? `⏳ em ${n} dias` : null; }

// Notas viram tópicos curtos: respeita as linhas; se for um bloco só, quebra nas frases.
export function topicos(txt: string): string[] {
  const linhas = txt.split(/\n+/).map((l) => l.replace(/^[-•*]\s*/, '').trim()).filter(Boolean);
  if (linhas.length > 1) return linhas;
  const frases = txt.split(/(?<=[.!?;])\s+/).map((f) => f.trim()).filter(Boolean);
  return frases.length > 1 ? frases : quebrarLinhas(txt);
}

export function TaskRow({ task, showDate = false }: { task: Task; showDate?: boolean }) {
  const f = fator(useItensCompartilhado<Tempo>('tempo'), task.list);
  const { completeTask, reopenTask, updateTask } = useTempus();
  const [edit, setEdit] = useState(false);
  const [abrirSubs, setAbrirSubs] = useState(false);
  const subs = task.subtasks || [];
  const foto = useItensCompartilhado<FotoTarefa>('foto').find((f) => f.dados.task_id === task.id);
  const [verFoto, setVerFoto] = useState(false);
  const premio = useItensCompartilhado<{ task_id: string; texto: string }>('recompensa').find((r) => r.dados.task_id === task.id)?.dados.texto;
  const celebrarPremio = () => { if (premio) setTimeout(() => toast(`🎁 Sua recompensa: ${premio}. Aproveite!`), 2600); };
  const feitas = subs.filter((x) => x.done).length;
  const prio = PRIORIDADES.find((p) => p.id === (task.priority || (task.essential ? 'essencial' : 'normal')));
  const marcarSub = (k: number) => updateTask(task.id, { subtasks: subs.map((x, i) => (i === k ? { ...x, done: !x.done } : x)) });
  const done = Boolean(task.done_at);
  const meta = [
    showDate && task.due_date ? shortDate(task.due_date) : null,
    task.due_time ? task.due_time.slice(0, 5) : null,
    !done && task.due_date ? faltam(task.due_date) : null,
    task.minutes ? fmtDuration(task.minutes) + (f && Math.abs(f - 1) >= 0.2 ? ` (≈${fmtDuration(Math.round(task.minutes * f / 5) * 5 || 5)} no seu ritmo)` : '') : null,
    (task.tags || []).includes('chata') ? '🗝️ tesouro +15 XP' : null,
    premio && !done ? `🎁 depois: ${premio}` : null,
    task.list && task.list !== 'Geral' ? `${listaVisual(task.list).icone} ${task.list}` : null,
    task.kind === 'compromisso' ? '📅 Agenda' : null,
    task.repeat ? '↻' : null,
    task.source === 'ia' ? '✦ pela IA' : null,
  ].filter(Boolean).join(' · ');
  return (
    <div className={`task ${task.priority === 'essencial' || task.essential ? 'essencial' : ''}`} style={task.list && task.list !== 'Geral' ? { boxShadow: `inset 3px 0 0 ${listaVisual(task.list).cor}`, paddingLeft: 10 } : undefined}>
      {task.kind === 'nota' ? <span className="nota-icone" aria-hidden="true">📝</span> : <button
        type="button"
        className={`check ${done ? 'done' : ''}`}
        aria-label={done ? 'Desmarcar' : 'Marcar como feita'}
        onClick={async () => {
          if (done) return reopenTask(task);
          const pts = await completeTask(task);
          toast(`Boa! +${pts} XP`, { label: 'Desfazer', run: () => reopenTask(task) });
          celebrarPremio();
        }}
      />}
      <div style={{ flex: 1, minWidth: 0 }}>
        <button type="button" onClick={() => setEdit(true)} style={{ all: 'unset', cursor: 'pointer', display: 'block', width: '100%' }}>
          <div className="task-titulo" style={{ fontWeight: 700, textDecoration: done ? 'line-through' : 'none', opacity: done ? 0.6 : 1 }}>
            {prio && prio.id !== 'normal' && <span className="prio" style={{ background: prio.cor }} title={prio.nome} />}
            {task.title}
          </div>
          {meta && <div className="small muted">{meta}</div>}
        </button>
        {foto && <button type="button" className="tag add" onClick={() => setVerFoto(!verFoto)}>📷 {verFoto ? 'esconder foto' : 'ver foto'}</button>}
        {foto && verFoto && <img src={foto.dados.foto} alt={`Foto de ${task.title}`} style={{ maxWidth: 260, borderRadius: 12, marginTop: 6, display: 'block' }} />}
        {task.kind === 'nota' && task.notes && (
          <ul className="nota-topicos">{topicos(task.notes).map((x, k) => <li key={k}>{x}</li>)}</ul>
        )}
        {(subs.length > 0 || (task.tags || []).length > 0 || (prio && prio.id !== 'normal')) && (
          <div className="task-meta">
            {prio && prio.id !== 'normal' && <span className="tag" style={{ background: prio.cor, color: '#fff' }}>{prio.nome}</span>}
            {(task.tags || []).map((g) => <span key={g} className="tag">#{g}</span>)}
            {subs.length > 0 && <button type="button" className="subs-toggle" aria-expanded={abrirSubs} onClick={() => setAbrirSubs(!abrirSubs)}>☑ {feitas}/{subs.length} {abrirSubs ? '▴' : '▾'}</button>}
          </div>
        )}
        {abrirSubs && subs.length > 0 && (
          <ul className="task-subs">
            {subs.map((x, k) => (
              <li key={k} className={x.done ? 'feito' : ''}>
                <button type="button" onClick={() => marcarSub(k)} aria-pressed={x.done}><span className={`caixinha ${x.done ? 'ok' : ''}`} /><span>{x.t}</span></button>
              </li>
            ))}
          </ul>
        )}
      </div>
      {!done && task.kind !== 'nota' && <TimerTarefa task={task} onFim={async () => { const pts = await completeTask(task); toast(`Boa! +${pts} XP`, { label: 'Desfazer', run: () => reopenTask(task) }); }} />}
      <MenuTarefa task={task} onEdit={() => setEdit(true)} />
      {edit && <TaskEditor task={task} onClose={() => setEdit(false)} />}
    </div>
  );
}

// Menu "⋯" de cada tarefa: Editar, Arquivar, Não farei, Apagar.
export function MenuTarefa({ task, onEdit }: { task: Task; onEdit: () => void }) {
  const { setStatus, deleteTask, addTask, updateTask } = useTempus();
  const [aberto, setAberto] = useState(false);
  const [confirmar, setConfirmar] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!aberto) { setConfirmar(false); return; }
    const fora = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) setAberto(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setAberto(false); };
    document.addEventListener('pointerdown', fora); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', fora); document.removeEventListener('keydown', esc); };
  }, [aberto]);

  const guardar = async (status: 'arquivada' | 'nao_farei') => {
    setAberto(false);
    await setStatus(task, status);
    toast(status === 'arquivada' ? 'Arquivada. Está em Tarefas › Guardadas.' : 'Tudo bem não fazer. Tirei da lista.', { label: 'Desfazer', run: () => setStatus(task, null) });
  };
  const apagar = async () => {
    if (!confirmar) { setConfirmar(true); return; }
    setAberto(false);
    await deleteTask(task.id);
    const { id: _id, created_at: _c, gcal_event_id: _g, ...resto } = task;
    toast('Tarefa apagada.', { label: 'Desfazer', run: () => { addTask(task.title, { ...resto, gcal_event_id: null }); } });
  };

  return (
    <div className="menu-tarefa" ref={ref}>
      <button type="button" className="mais" aria-label="Mais opções" aria-expanded={aberto} onClick={() => setAberto(!aberto)}>⋯</button>
      {aberto && (
        <div className="menu" role="menu">
          <button type="button" role="menuitem" onClick={() => { setAberto(false); onEdit(); }}>✏️ Editar</button>
          <button type="button" role="menuitem" onClick={() => { setAberto(false); falar([task.title, task.first_step ? `Primeiro passo: ${task.first_step}` : '', task.notes || ''].filter(Boolean).join('. ')); }}>🔊 Ouvir</button>
          <button type="button" role="menuitem" onClick={() => { setAberto(false); const tem = (task.tags || []).includes('chata'); updateTask(task.id, { tags: tem ? (task.tags || []).filter((g) => g !== 'chata') : [...(task.tags || []), 'chata'] }); toast(tem ? 'Não é mais tesouro' : '🗝️ Virou tesouro: vale +15 XP'); }}>🗝️ {(task.tags || []).includes('chata') ? 'Não é chata' : 'É chata (vira tesouro)'}</button>
          <button type="button" role="menuitem" onClick={() => guardar('arquivada')}>🗂️ Arquivar</button>
          <button type="button" role="menuitem" onClick={() => guardar('nao_farei')}>🙅 Não farei</button>
          <button type="button" role="menuitem" className={confirmar ? 'perigo' : ''} onClick={apagar}>🗑️ {confirmar ? 'Toque de novo para apagar' : 'Apagar'}</button>
        </div>
      )}
    </div>
  );
}
