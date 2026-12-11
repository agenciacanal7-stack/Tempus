import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import { useState } from 'react';
import { useTempus, openTasks, setAsideTasks } from '../store';
import { Dump } from '../components/Dump';
import { Help } from '../components/Help';
import { TaskRow } from '../components/TaskRow';
import { shortDate, today } from '../dates';
export function Tarefas() {
    const { tasks, setStatus, deleteTask } = useTempus();
    const guardadas = setAsideTasks(tasks);
    const [list, setList] = useState('Todas');
    const open = openTasks(tasks);
    const lists = ['Todas', ...Array.from(new Set(open.map((t) => t.list || 'Geral')))];
    const filtered = list === 'Todas' ? open : open.filter((t) => (t.list || 'Geral') === list);
    const inbox = filtered.filter((t) => !t.due_date);
    const dated = filtered.filter((t) => t.due_date).sort((a, b) => a.due_date.localeCompare(b.due_date) || (a.due_time || '99').localeCompare(b.due_time || '99'));
    const groups = {};
    for (const t of dated) {
        const k = t.due_date < today() ? 'atrasadas' : t.due_date;
        (groups[k] ||= []).push(t);
    }
    return (_jsxs(_Fragment, { children: [_jsx("h1", { className: "title", children: "Tarefas" }), _jsx(Dump, {}), _jsxs("div", { className: "row", style: { gap: 8 }, children: [lists.map((l) => _jsx("button", { className: `btn ${l === list ? 'primary' : ''}`, style: { minHeight: 40, padding: '8px 14px', borderRadius: 999 }, onClick: () => setList(l), children: l }, l)), _jsx(Help, { label: "Como funcionam as listas?", children: "Para p\u00F4r uma tarefa numa lista, toque nela e escreva o nome da lista. Ex.: Trabalho, Casa, Sa\u00FAde." })] }), _jsxs("section", { className: "card col", children: [_jsxs("div", { className: "row", style: { gap: 8 }, children: [_jsx("h2", { className: "h2 grow", children: "Caixa de entrada" }), _jsx(Help, { label: "O que \u00E9 a caixa de entrada?", children: "Tudo o que voc\u00EA anotou sem data cai aqui. Toque numa tarefa para dar um dia." })] }), _jsx("div", { children: inbox.length ? inbox.map((t) => _jsx(TaskRow, { task: t }, t.id)) : _jsx("div", { className: "muted", children: "Vazia. Que paz." }) })] }), Object.entries(groups).map(([k, ts]) => (_jsxs("section", { className: "card col", children: [_jsx("h2", { className: "h2", children: k === 'atrasadas' ? 'De outros dias' : shortDate(k) }), _jsx("div", { children: ts.map((t) => _jsx(TaskRow, { task: t, showDate: k === 'atrasadas' }, t.id)) })] }, k))), guardadas.length > 0 && (_jsxs("details", { className: "card col guardadas", children: [_jsxs("summary", { className: "h2", style: { cursor: 'pointer' }, children: ["Guardadas (", guardadas.length, ")"] }), _jsx("div", { className: "muted small", style: { margin: '6px 0 4px' }, children: "Tarefas que voc\u00EA arquivou ou decidiu n\u00E3o fazer. Nada se perde: d\u00E1 para trazer de volta." }), _jsx("div", { children: guardadas.map((t) => (_jsxs("div", { className: "task", children: [_jsxs("div", { className: "grow", style: { minWidth: 0 }, children: [_jsx("div", { style: { fontWeight: 700, opacity: 0.75 }, children: t.title }), _jsxs("div", { className: "small muted", children: [t.status === 'nao_farei' ? '🙅 Não farei' : '🗂️ Arquivada', t.due_date ? ` · era para ${shortDate(t.due_date)}` : ''] })] }), _jsx("button", { type: "button", className: "btn ghost", style: { minHeight: 40, padding: '8px 12px' }, onClick: () => setStatus(t, null), children: "Voltar para a lista" }), _jsx("button", { type: "button", className: "btn link", onClick: () => deleteTask(t.id), "aria-label": `Apagar ${t.title}`, children: "Apagar" })] }, t.id))) })] }))] }));
}
