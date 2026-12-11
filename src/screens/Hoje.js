import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import { useTempus, todayTasks, lateTasks, doneToday, openTasks } from '../store';
import { Dump } from '../components/Dump';
import { Help } from '../components/Help';
import { TaskRow } from '../components/TaskRow';
import { toast } from '../components/Toast';
import { longDate, today, tomorrow } from '../dates';
export function Hoje() {
    const { tasks, settings, badDay, postpone, events, google } = useTempus();
    const list = todayTasks(tasks, badDay);
    const late = lateTasks(tasks);
    const done = doneToday(tasks);
    const limit = settings.daily_limit;
    const total = list.length + done.filter((t) => t.planned).length;
    const timed = [
        ...openTasks(tasks).filter((t) => t.due_date === today() && t.due_time).map((t) => ({ id: t.id, title: t.title, time: t.due_time.slice(0, 5), google: false })),
        ...events.filter((e) => e.date === today()).map((e) => ({ id: e.id, title: e.title, time: e.time || 'Dia todo', google: true })),
    ].sort((a, b) => a.time.localeCompare(b.time));
    const moveExtra = async () => {
        const extra = list.filter((t) => !t.essential).slice(Math.max(0, limit - (total - list.length)));
        for (const t of extra)
            await postpone(t, tomorrow());
        toast(`${extra.length} ${extra.length === 1 ? 'tarefa foi' : 'tarefas foram'} para amanhã`);
    };
    return (_jsxs(_Fragment, { children: [_jsxs("div", { children: [_jsx("h1", { className: "title", children: "Hoje" }), _jsx("div", { className: "muted", children: longDate() })] }), _jsx(Dump, {}), late.length > 0 && !badDay && (_jsxs("div", { className: "row soft", style: { borderRadius: 18, padding: '12px 18px' }, children: [_jsxs("span", { className: "grow", style: { minWidth: 220 }, children: [late.length === 1 ? '1 tarefa ficou para trás.' : `${late.length} tarefas ficaram para trás.`, " Vamos remarcar?"] }), _jsx("button", { className: "btn", style: { background: 'var(--card)' }, onClick: async () => { for (const t of late)
                            await postpone(t, today()); toast('Trouxe para hoje'); }, children: "Hoje" }), _jsx("button", { className: "btn", style: { background: 'var(--card)' }, onClick: async () => { for (const t of late)
                            await postpone(t, tomorrow()); toast('Remarcado para amanhã'); }, children: "Amanh\u00E3" })] })), _jsxs("div", { className: "row", style: { alignItems: 'flex-start', gap: 20 }, children: [_jsxs("section", { className: "card col", style: { flex: '3 1 380px', minWidth: 0 }, "aria-label": "Tarefas de hoje", children: [_jsxs("div", { className: "row", style: { gap: 8 }, children: [_jsx("h2", { className: "h2 grow", children: badDay ? 'Só o essencial' : `${list.length} para hoje` }), _jsxs("span", { className: "small muted", children: ["Limite: ", limit] }), _jsx(Help, { label: "O que \u00E9 o limite do dia?", children: "Dia cheio cansa. Quando passar do limite, o Tempus avisa e ajuda a mover o resto para amanh\u00E3. Voc\u00EA muda o limite em Ajustes." })] }), _jsx("div", { className: "bar", children: _jsx("div", { style: { width: `${Math.min(100, (total / limit) * 100)}%`, background: total > limit ? 'var(--accent)' : 'var(--primary)' } }) }), total > limit && !badDay && (_jsxs("div", { className: "row soft", style: { borderRadius: 14, padding: '10px 14px' }, children: [_jsx("span", { className: "grow", children: "Hoje passou do limite. Quer aliviar?" }), _jsx("button", { className: "btn", style: { background: 'var(--card)' }, onClick: moveExtra, children: "Mover o resto para amanh\u00E3" })] })), _jsx("div", { children: list.length ? list.map((t) => _jsx(TaskRow, { task: t }, t.id)) : _jsx("div", { className: "muted", style: { padding: '8px 0' }, children: "Nada para hoje. Anote acima ou aproveite." }) })] }), _jsxs("section", { className: "card col", style: { flex: '2 1 260px', minWidth: 0 }, "aria-label": "Hor\u00E1rios de hoje", children: [_jsx("h2", { className: "h2", children: "Hor\u00E1rios" }), _jsx("div", { className: "small", children: google.connected ? (google.error ? _jsx("span", { className: "warn", children: "Google Agenda com problema. Veja em Ajustes." }) : _jsx("span", { className: "ok", children: "\u25CF Google Agenda conectado" })) : _jsx("span", { className: "muted", children: "Conecte o Google Agenda em Ajustes." }) }), timed.length ? timed.map((t) => (_jsxs("div", { className: "row", style: { gap: 12, flexWrap: 'nowrap' }, children: [_jsx("span", { className: "small muted", style: { width: 56, fontWeight: 700 }, children: t.time }), _jsxs("div", { className: t.google ? 'grow' : 'soft grow', style: { borderRadius: 12, padding: '10px 12px', border: t.google ? '1px solid var(--line)' : 0 }, children: [t.title, t.google ? _jsx("span", { className: "small muted", children: " \u00B7 Google" }) : null] })] }, t.id))) : _jsx("div", { className: "muted", children: "Nada com hor\u00E1rio hoje." })] })] }), _jsxs("section", { className: "card row", "aria-label": "Feito hoje", children: [_jsx("h2", { className: "h2", style: { marginRight: 6 }, children: "Feito hoje" }), done.length ? done.map((t) => _jsx("span", { className: "chip", style: { fontWeight: 600 }, children: t.title }, t.id)) : _jsx("span", { className: "muted", children: "Ainda nada. Tudo bem." })] })] }));
}
