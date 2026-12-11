import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useEffect, useRef, useState } from 'react';
import { useTempus } from '../store';
import { TaskEditor } from './TaskEditor';
import { toast } from './Toast';
import { fmtDuration, shortDate } from '../dates';
export function TaskRow({ task, showDate = false }) {
    const { completeTask, reopenTask } = useTempus();
    const [edit, setEdit] = useState(false);
    const done = Boolean(task.done_at);
    const meta = [
        showDate && task.due_date ? shortDate(task.due_date) : null,
        task.due_time ? task.due_time.slice(0, 5) : null,
        task.minutes ? fmtDuration(task.minutes) : null,
        task.list && task.list !== 'Geral' ? task.list : null,
        task.essential ? 'Essencial' : null,
        task.repeat ? '↻' : null,
        task.source === 'ia' ? '✦ pela IA' : null,
    ].filter(Boolean).join(' · ');
    return (_jsxs("div", { className: "task", children: [_jsx("button", { type: "button", className: `check ${done ? 'done' : ''}`, "aria-label": done ? 'Desmarcar' : 'Marcar como feita', onClick: async () => {
                    if (done)
                        return reopenTask(task);
                    const pts = await completeTask(task);
                    toast(`Boa! +${pts} XP`);
                } }), _jsxs("button", { type: "button", onClick: () => setEdit(true), style: { all: 'unset', cursor: 'pointer', flex: 1, minWidth: 0 }, children: [_jsx("div", { style: { fontSize: 17, fontWeight: 700, textDecoration: done ? 'line-through' : 'none', opacity: done ? 0.6 : 1 }, children: task.title }), meta && _jsx("div", { className: "small muted", children: meta })] }), _jsx(MenuTarefa, { task: task, onEdit: () => setEdit(true) }), edit && _jsx(TaskEditor, { task: task, onClose: () => setEdit(false) })] }));
}
// Menu "⋯" de cada tarefa: Editar, Arquivar, Não farei, Apagar.
export function MenuTarefa({ task, onEdit }) {
    const { setStatus, deleteTask, addTask } = useTempus();
    const [aberto, setAberto] = useState(false);
    const [confirmar, setConfirmar] = useState(false);
    const ref = useRef(null);
    useEffect(() => {
        if (!aberto) {
            setConfirmar(false);
            return;
        }
        const fora = (e) => { if (!ref.current?.contains(e.target))
            setAberto(false); };
        const esc = (e) => { if (e.key === 'Escape')
            setAberto(false); };
        document.addEventListener('pointerdown', fora);
        document.addEventListener('keydown', esc);
        return () => { document.removeEventListener('pointerdown', fora); document.removeEventListener('keydown', esc); };
    }, [aberto]);
    const guardar = async (status) => {
        setAberto(false);
        await setStatus(task, status);
        toast(status === 'arquivada' ? 'Arquivada. Está em Tarefas › Guardadas.' : 'Tudo bem não fazer. Tirei da lista.', { label: 'Desfazer', run: () => setStatus(task, null) });
    };
    const apagar = async () => {
        if (!confirmar) {
            setConfirmar(true);
            return;
        }
        setAberto(false);
        await deleteTask(task.id);
        const { id: _id, created_at: _c, gcal_event_id: _g, ...resto } = task;
        toast('Tarefa apagada.', { label: 'Desfazer', run: () => { addTask(task.title, { ...resto, gcal_event_id: null }); } });
    };
    return (_jsxs("div", { className: "menu-tarefa", ref: ref, children: [_jsx("button", { type: "button", className: "mais", "aria-label": "Mais op\u00E7\u00F5es", "aria-expanded": aberto, onClick: () => setAberto(!aberto), children: "\u22EF" }), aberto && (_jsxs("div", { className: "menu", role: "menu", children: [_jsx("button", { type: "button", role: "menuitem", onClick: () => { setAberto(false); onEdit(); }, children: "\u270F\uFE0F Editar" }), _jsx("button", { type: "button", role: "menuitem", onClick: () => guardar('arquivada'), children: "\uD83D\uDDC2\uFE0F Arquivar" }), _jsx("button", { type: "button", role: "menuitem", onClick: () => guardar('nao_farei'), children: "\uD83D\uDE45 N\u00E3o farei" }), _jsxs("button", { type: "button", role: "menuitem", className: confirmar ? 'perigo' : '', onClick: apagar, children: ["\uD83D\uDDD1\uFE0F ", confirmar ? 'Toque de novo para apagar' : 'Apagar'] })] }))] }));
}
