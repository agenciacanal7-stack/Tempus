import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import { useTempus, levelInfo, streak } from '../store';
import { Help } from '../components/Help';
export function Arcade() {
    const { tasks, xp, xpEvents } = useTempus();
    const { level, inLevel, need } = levelInfo(xp);
    const doneCount = tasks.filter((t) => t.done_at).length;
    const s = streak(tasks);
    const has = (r) => xpEvents.some((e) => e.reason === r);
    const conquistas = [
        { nome: 'Primeiro passo', desc: 'Concluir a primeira tarefa', ok: doneCount >= 1 },
        { nome: 'Pegando ritmo', desc: '10 tarefas feitas', ok: doneCount >= 10 },
        { nome: 'Máquina', desc: '50 tarefas feitas', ok: doneCount >= 50 },
        { nome: 'Centenária', desc: '100 tarefas feitas', ok: doneCount >= 100 },
        { nome: 'Semana firme', desc: '5 dias seguidos', ok: s >= 5 },
        { nome: 'Domou a chata', desc: 'Fazer uma tarefa que vinha adiando', ok: has('Tarefa que vinha adiando') },
        { nome: 'Destravei', desc: 'Usar o botão Travei', ok: has('Destravei') },
        { nome: 'Pausa de respeito', desc: 'Fazer uma pausa boa', ok: has('Pausa boa') },
        { nome: 'Autocuidado', desc: 'Marcar água, remédio ou comida', ok: has('Me cuidei') },
    ];
    return (_jsxs(_Fragment, { children: [_jsx("h1", { className: "title", children: "Arcade" }), _jsxs("div", { className: "grid3", children: [_jsxs("section", { className: "card col", children: [_jsxs("div", { className: "row", style: { gap: 8 }, children: [_jsx("div", { className: "label grow", children: "N\u00EDvel" }), _jsx(Help, { label: "Como ganho XP?", children: "Tarefa feita: +10. Tarefa que voc\u00EA vinha adiando: +5 de b\u00F4nus. Cada 5 min de foco: +2. Pausa boa: +5. Cuidar de voc\u00EA: +2. Fazer algo fora do plano: +5." })] }), _jsx("div", { style: { fontSize: 48, fontWeight: 800, color: 'var(--primary)' }, children: level }), _jsx("div", { className: "bar", children: _jsx("div", { style: { width: `${(inLevel / need) * 100}%` } }) }), _jsxs("div", { className: "small muted", children: [inLevel, " / ", need, " XP para o n\u00EDvel ", level + 1] })] }), _jsxs("section", { className: "card col", children: [_jsx("div", { className: "label", children: "Sequ\u00EAncia" }), _jsxs("div", { style: { fontSize: 48, fontWeight: 800 }, children: [s, " ", s === 1 ? 'dia' : 'dias'] }), _jsx("div", { className: "small muted", children: "Dias seguidos com pelo menos uma tarefa feita." })] }), _jsxs("section", { className: "card col", children: [_jsx("div", { className: "label", children: "Total" }), _jsxs("div", { style: { fontSize: 48, fontWeight: 800 }, children: [xp, " XP"] }), _jsxs("div", { className: "small muted", children: [doneCount, " tarefas feitas desde o come\u00E7o."] })] })] }), _jsxs("section", { className: "card col", children: [_jsx("h2", { className: "h2", children: "Conquistas" }), _jsx("div", { className: "grid3", children: conquistas.map((c) => (_jsxs("div", { className: c.ok ? 'soft' : '', style: { borderRadius: 16, padding: 14, border: '1px solid var(--line)', opacity: c.ok ? 1 : 0.6 }, children: [_jsxs("div", { style: { fontWeight: 800 }, children: [c.ok ? '★ ' : '', c.nome] }), _jsx("div", { className: "small muted", children: c.desc })] }, c.nome))) })] }), _jsxs("section", { className: "card col", children: [_jsx("h2", { className: "h2", children: "\u00DAltimos pontos" }), xpEvents.slice(0, 8).map((e, i) => _jsxs("div", { className: "row small", children: [_jsx("span", { className: "grow", children: e.reason }), _jsxs("b", { children: ["+", e.points] })] }, i)), !xpEvents.length && _jsx("div", { className: "muted", children: "Conclua uma tarefa para ganhar os primeiros pontos." }), _jsx("div", { className: "small muted", children: "Em breve: miss\u00F5es do dia, loja de recompensas e o chef\u00E3o da semana." })] })] }));
}
