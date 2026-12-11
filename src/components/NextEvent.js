import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useEffect, useState } from 'react';
import { useTempus, openTasks } from '../store';
import { fmtDuration, minutesUntil, today } from '../dates';
import { Icon } from './Icon';
// "Faltam 42 min para: ..." Ajuda a sentir o tempo passar.
export function NextEvent() {
    const { tasks, events } = useTempus();
    const [, setT] = useState(0);
    useEffect(() => { const id = setInterval(() => setT((x) => x + 1), 30000); return () => clearInterval(id); }, []);
    const d = today();
    const items = [
        ...openTasks(tasks).filter((t) => t.due_date === d && t.due_time).map((t) => ({ title: t.title, time: t.due_time.slice(0, 5) })),
        ...events.filter((e) => e.date === d && e.time).map((e) => ({ title: e.title, time: e.time })),
    ];
    const next = items
        .map((t) => ({ t, m: minutesUntil(d, t.time) }))
        .filter((x) => x.m >= 0)
        .sort((a, b) => a.m - b.m)[0];
    if (!next)
        return null;
    return (_jsxs("div", { className: "row", style: { background: 'var(--card)', borderRadius: 999, padding: '10px 18px', alignSelf: 'flex-start', gap: 10 }, children: [_jsx(Icon, { name: "clock", size: 18, color: "var(--primary)" }), _jsxs("span", { children: ["Faltam ", _jsx("b", { children: fmtDuration(next.m) }), " para: ", next.t.title, " (", next.t.time, ")"] })] }));
}
