import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import { useTempus, openTasks } from '../store';
import { TaskRow } from '../components/TaskRow';
import { addDays, shortDate, ymd } from '../dates';
export function Agenda() {
    const { tasks, events, google } = useTempus();
    const open = openTasks(tasks);
    const days = Array.from({ length: 7 }, (_, i) => ymd(addDays(new Date(), i)));
    return (_jsxs(_Fragment, { children: [_jsxs("div", { children: [_jsx("h1", { className: "title", children: "Agenda" }), _jsxs("div", { className: "muted", children: ["Os pr\u00F3ximos 7 dias. ", google.connected ? 'Com os eventos do seu Google Agenda.' : 'Conecte o Google Agenda em Ajustes para ver seus eventos aqui.'] })] }), _jsx("div", { className: "grid3", children: days.map((d) => {
                    const ts = open.filter((t) => t.due_date === d).sort((a, b) => (a.due_time || '99').localeCompare(b.due_time || '99'));
                    return (_jsxs("section", { className: "card col", style: { gap: 4 }, children: [_jsx("h2", { className: "h2", children: shortDate(d) }), events.filter((e) => e.date === d).map((e) => (_jsxs("div", { className: "row small", style: { gap: 8, padding: '6px 0' }, children: [_jsx("span", { className: "muted", style: { width: 52, fontWeight: 700 }, children: e.time || 'Dia' }), _jsx("span", { className: "grow", children: e.title })] }, e.id))), ts.map((t) => _jsx(TaskRow, { task: t }, t.id)), !ts.length && !events.some((e) => e.date === d) && _jsx("div", { className: "muted small", children: "Livre" })] }, d));
                }) })] }));
}
