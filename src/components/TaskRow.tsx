import { Ic, comIcone } from './Ic';
import { feitaNoMural } from '../mural';
import { BotaoMural } from './BotaoMural';
import { useEffect, useRef, useState } from 'react';
import { useTempus, PRIORIDADES, type Task } from '../store';
import { TaskEditor } from './TaskEditor';
import { TaskView } from './TaskView';
import { TimerTarefa } from './Timer';
import { toast } from './Toast';
import { fmtDuration, shortDate } from '../dates';
import { quebrarLinhas } from '../linhas';
import { listaVisual } from '../listas';
import { ContinuarDepois, useProgresso } from './ContinuarDepois';
import { EstenderTempo } from './EstenderTempo';
import { iniciarArraste } from '../arrastar';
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

export function TaskRow({ task, showDate = false, arrastavel = false }: { task: Task; showDate?: boolean; arrastavel?: boolean }) {
  const f = fator(useItensCompartilhado<Tempo>('tempo'), task.list);
  const { completeTask, reopenTask, updateTask } = useTempus();
  const [edit, setEdit] = useState(false);
  const [ver, setVer] = useState(false);
  const [continuar, setContinuar] = useState(false);
  const [estender, setEstender] = useState(false);
  const prog = useProgresso(task.id);
  // Deslizar no celular: direita conclui, esquerda abre "Continuar depois".
  const [dx, setDx] = useState(0);
  const toque = useRef<{ x: number; y: number; ativo: boolean } | null>(null);
  const concluir = async () => {
    const pts = await completeTask(task);
    toast(`Boa! +${pts} XP`, { label: 'Desfazer', run: () => reopenTask(task) });
    celebrarPremio();
  };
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
    <div className="task-deslize" data-linha={arrastavel ? task.id : undefined} data-dir={dx > 0 ? 'feito' : dx < 0 ? 'depois' : undefined}>
    <span className="deslize-fundo" aria-hidden="true">{dx > 0 ? '✓ Feito' : dx < 0 ? 'Continuar depois ◐' : ''}</span>
    <div
      className={`task ${task.priority === 'essencial' || task.essential ? 'essencial' : ''}`}
      style={{ ...(task.list && task.list !== 'Geral' ? { boxShadow: `inset 3px 0 0 ${listaVisual(task.list).cor}`, paddingLeft: 10 } : {}), ...(dx ? { transform: `translateX(${dx}px)`, transition: 'none' } : {}) }}
      onPointerDown={(e) => { if (e.pointerType === 'touch' && !done && task.kind !== 'nota') toque.current = { x: e.clientX, y: e.clientY, ativo: false }; }}
      onPointerMove={(e) => {
        const t = toque.current; if (!t) return;
        const mx = e.clientX - t.x, my = e.clientY - t.y;
        if (!t.ativo) { if (Math.abs(my) > 12) { toque.current = null; return; } if (Math.abs(mx) > 16) t.ativo = true; else return; }
        setDx(Math.max(-140, Math.min(140, mx)));
      }}
      onPointerUp={() => { const d = dx; toque.current = null; setDx(0); if (d > 90) concluir(); else if (d < -90) setContinuar(true); }}
      onPointerCancel={() => { toque.current = null; setDx(0); }}
    >
      {arrastavel && <button type="button" className="alca" aria-label={`Arrastar ${task.title}`} title="Arraste para reorganizar" onPointerDown={(e) => iniciarArraste(e, task.id, (e.currentTarget.closest('.task-deslize') as HTMLElement))}>⠿</button>}
      {task.kind === 'nota' ? <span className="nota-icone" aria-hidden="true"><Ic e="📝" /></span> : <button
        type="button"
        className={`check ${done ? 'done' : ''}`}
        aria-label={done ? 'Desmarcar' : 'Marcar como feita'}
        onClick={() => (done ? reopenTask(task) : concluir())}
      />}
      <div style={{ flex: 1, minWidth: 0 }}>
        <button type="button" onClick={() => setVer(true)} style={{ all: 'unset', cursor: 'pointer', display: 'block', width: '100%' }}>
          <div className="task-titulo" style={{ fontWeight: 700, textDecoration: done ? 'line-through' : 'none', opacity: done ? 0.6 : 1 }}>
            {prio && prio.id !== 'normal' && <span className="prio" style={{ background: prio.cor }} title={prio.nome} />}
            {task.title}
          </div>
          {meta && <div className="small muted">{comIcone(meta)}</div>}
        </button>
        {!done && feitaNoMural(task) && <BotaoMural taskId={task.id} />}
        {foto && <button type="button" className="tag add" onClick={() => setVerFoto(!verFoto)}><Ic e="📷" /> {verFoto ? 'esconder foto' : 'ver foto'}</button>}
        {foto && verFoto && <img src={foto.dados.foto} alt={`Foto de ${task.title}`} style={{ maxWidth: 260, borderRadius: 12, marginTop: 6, display: 'block' }} />}
        {task.kind === 'nota' && task.notes && (
          <ul className="nota-topicos">{topicos(task.notes).map((x, k) => <li key={k}>{x}</li>)}</ul>
        )}
        {(subs.length > 0 || (task.tags || []).length > 0 || (prio && prio.id !== 'normal') || (prog && !done)) && (
          <div className="task-meta">
            {prio && prio.id !== 'normal' && <span className="tag" style={{ background: prio.cor, color: '#fff' }}>{prio.nome}</span>}
            {(task.tags || []).map((g) => <span key={g} className="tag">#{g}</span>)}
            {prog && !done && <span className="tag progresso-chip" title="Quanto já foi feito">◐ {prog.dados.pct}% feito</span>}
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
      <MenuTarefa task={task} onEdit={() => setEdit(true)} onContinuar={done ? undefined : () => setContinuar(true)} onEstender={done ? undefined : () => setEstender(true)} />
      {ver && <TaskView task={task} onClose={() => setVer(false)} />}
      {edit && <TaskEditor task={task} onClose={() => setEdit(false)} />}
      {continuar && <ContinuarDepois task={task} onClose={() => setContinuar(false)} />}
      {estender && <EstenderTempo task={task} onClose={() => setEstender(false)} />}
    </div>
    </div>
  );
}

// Menu "⋯" curto: Continuar depois, Editar, Guardar (arquivar / não farei), Apagar.
export function MenuTarefa({ task, onEdit, onContinuar, onEstender }: { task: Task; onEdit: () => void; onContinuar?: () => void; onEstender?: () => void }) {
  const { setStatus, deleteTask, addTask } = useTempus();
  const [guardarAberto, setGuardarAberto] = useState(false);
  const [aberto, setAberto] = useState(false);
  const [confirmar, setConfirmar] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!aberto) { setConfirmar(false); setGuardarAberto(false); return; }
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
          {onContinuar && <button type="button" role="menuitem" onClick={() => { setAberto(false); onContinuar(); }}>◐ Continuar depois</button>}
          {onEstender && <button type="button" role="menuitem" onClick={() => { setAberto(false); onEstender(); }}><Ic e="⏱️" /> Estender o tempo</button>}
          <button type="button" role="menuitem" onClick={() => { setAberto(false); onEdit(); }}><Ic e="✏️" /> Editar</button>
          {!guardarAberto ? <button type="button" role="menuitem" onClick={() => setGuardarAberto(true)}><Ic e="🗂️" /> Guardar ▸</button> : <>
            <button type="button" role="menuitem" className="sub" onClick={() => guardar('arquivada')}><Ic e="🗂️" /> Arquivar (ver depois)</button>
            <button type="button" role="menuitem" className="sub" onClick={() => guardar('nao_farei')}><Ic e="🙅" /> Não vou fazer</button>
          </>}
          <button type="button" role="menuitem" className={confirmar ? 'perigo' : ''} onClick={apagar}><Ic e="🗑️" /> {confirmar ? 'Toque de novo para apagar' : 'Apagar'}</button>
        </div>
      )}
    </div>
  );
}
