import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useState } from 'react';
import { useTempus } from '../store';
export function TaskEditor({ task, onClose }) {
    const { updateTask, deleteTask } = useTempus();
    const [f, setF] = useState({
        title: task.title, first_step: task.first_step || '', notes: task.notes || '', list: task.list || 'Geral',
        due_date: task.due_date || '', due_time: task.due_time?.slice(0, 5) || '', minutes: task.minutes ? String(task.minutes) : '', essential: task.essential,
    });
    const set = (k, v) => setF({ ...f, [k]: v });
    const save = async () => {
        await updateTask(task.id, {
            title: f.title.trim() || task.title, first_step: f.first_step || null, notes: f.notes || null, list: f.list || 'Geral',
            due_date: f.due_date || null, due_time: f.due_time || null, minutes: f.minutes ? Number(f.minutes) : null, essential: f.essential,
        });
        onClose();
    };
    return (_jsx("div", { className: "overlay", onClick: onClose, children: _jsxs("div", { className: "modal", role: "dialog", "aria-label": "Editar tarefa", onClick: (e) => e.stopPropagation(), children: [_jsx("h2", { className: "h2", children: "Editar tarefa" }), _jsxs("label", { className: "col small", children: ["O que \u00E9", _jsx("input", { className: "input", value: f.title, onChange: (e) => set('title', e.target.value) })] }), _jsxs("label", { className: "col small", children: ["Primeiro passo (bem pequeno)", _jsx("input", { className: "input", value: f.first_step, onChange: (e) => set('first_step', e.target.value), placeholder: "Ex.: abrir o arquivo" })] }), _jsxs("div", { className: "row", children: [_jsxs("label", { className: "col small grow", children: ["Dia", _jsx("input", { className: "input", type: "date", value: f.due_date, onChange: (e) => set('due_date', e.target.value) })] }), _jsxs("label", { className: "col small grow", children: ["Hora", _jsx("input", { className: "input", type: "time", value: f.due_time, onChange: (e) => set('due_time', e.target.value) })] })] }), _jsxs("div", { className: "row", children: [_jsxs("label", { className: "col small grow", children: ["Minutos", _jsx("input", { className: "input", type: "number", min: "1", value: f.minutes, onChange: (e) => set('minutes', e.target.value) })] }), _jsxs("label", { className: "col small grow", children: ["Lista", _jsx("input", { className: "input", value: f.list, onChange: (e) => set('list', e.target.value) })] })] }), _jsxs("label", { className: "row small", children: [_jsx("input", { type: "checkbox", checked: f.essential, onChange: (e) => set('essential', e.target.checked), style: { width: 22, height: 22 } }), "Essencial (fica vis\u00EDvel no Dia ruim)"] }), _jsxs("label", { className: "col small", children: ["Notas", _jsx("textarea", { className: "input", rows: 3, value: f.notes, onChange: (e) => set('notes', e.target.value) })] }), _jsxs("div", { className: "row", children: [_jsx("button", { className: "btn primary", onClick: save, children: "Salvar" }), _jsx("button", { className: "btn ghost", onClick: onClose, children: "Cancelar" }), _jsx("div", { className: "grow" }), _jsx("button", { className: "btn link", onClick: async () => { await deleteTask(task.id); onClose(); }, children: "Apagar" })] })] }) }));
}
