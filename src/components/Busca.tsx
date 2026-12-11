import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTempus, type Task } from '../store';
import { TELAS, GRUPO_INFO } from '../navegacao';
import { TaskEditor } from './TaskEditor';
import { Icone } from './Icon';
import { shortDate } from '../dates';

const sem = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

// Busca rápida (⌘K ou a lupa): acha qualquer tarefa, anotação ou tela.
export function Busca({ onClose, go }: { onClose: () => void; go: (s: string) => void }) {
  const { tasks } = useTempus();
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(0);
  const [editar, setEditar] = useState<Task | null>(null);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { ref.current?.focus(); }, []);
  const res = useMemo(() => {
    const k = sem(q.trim());
    const telas = TELAS.filter((t) => !k || sem(`${t.name} ${t.desc}`).includes(k)).map((t) => ({ tipo: 'tela' as const, id: t.id, titulo: t.name, sub: t.desc, grupo: t.grupo }));
    const ts = k ? tasks.filter((t) => sem(`${t.title} ${t.notes || ''} ${(t.tags || []).join(' ')} ${t.list || ''}`).includes(k)).slice(0, 12).map((t) => ({ tipo: 'tarefa' as const, id: t.id, titulo: t.title, sub: [t.done_at ? '✓ feita' : t.status ? 'guardada' : t.kind === 'nota' ? 'anotação' : 'tarefa', t.due_date ? shortDate(t.due_date) : '', t.list && t.list !== 'Geral' ? t.list : ''].filter(Boolean).join(' · '), grupo: 'organizar' as const })) : [];
    return [...ts, ...telas].slice(0, 14);
  }, [q, tasks]);
  const abrir = (i: number) => {
    const r = res[i];
    if (!r) return;
    if (r.tipo === 'tela') { go(r.id); onClose(); } else setEditar(tasks.find((t) => t.id === r.id) || null);
  };
  if (editar) return <TaskEditor task={editar} onClose={onClose} />;
  return createPortal(
    <div className="overlay busca-fundo" onClick={onClose}>
      <div className="modal busca" role="dialog" aria-label="Busca rápida" onClick={(e) => e.stopPropagation()}>
        <input ref={ref} className="input" value={q} placeholder="Buscar tarefa, anotação ou tela…" aria-label="Buscar"
          onChange={(e) => { setQ(e.target.value); setSel(0); }}
          onKeyDown={(e) => { if (e.key === 'ArrowDown') { e.preventDefault(); setSel(Math.min(res.length - 1, sel + 1)); } if (e.key === 'ArrowUp') { e.preventDefault(); setSel(Math.max(0, sel - 1)); } if (e.key === 'Enter') abrir(sel); if (e.key === 'Escape') onClose(); }} />
        <div className="busca-lista" role="listbox">
          {res.map((r, i) => (
            <button key={r.tipo + r.id} role="option" aria-selected={i === sel} className={`busca-item ${i === sel ? 'on' : ''}`} onMouseEnter={() => setSel(i)} onClick={() => abrir(i)}>
              <span className="busca-icone" style={{ background: GRUPO_INFO[r.grupo].cor }}>{r.tipo === 'tela' ? <Icone nome={r.id} size={18} color="#fff" /> : <Icone nome="tarefas" size={18} color="#fff" />}</span>
              <span className="grow col" style={{ gap: 1 }}><b>{r.titulo}</b><span className="small muted">{r.sub}</span></span>
            </button>
          ))}
          {!res.length && <div className="muted small" style={{ padding: 12 }}>Nada encontrado.</div>}
        </div>
        <div className="small muted">↑ ↓ para escolher · Enter para abrir · Esc para fechar</div>
      </div>
    </div>,
    document.body,
  );
}
