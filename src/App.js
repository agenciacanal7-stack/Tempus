import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import { useEffect, useState } from 'react';
import { useTempus, openTasks } from './store';
import { Icon } from './components/Icon';
import { Dump } from './components/Dump';
import { Confetti } from './components/Confetti';
import { Toaster } from './components/Toast';
import { Login } from './screens/Login';
import { Agora } from './screens/Agora';
import { Hoje } from './screens/Hoje';
import { Tarefas } from './screens/Tarefas';
import { Agenda } from './screens/Agenda';
import { Foco } from './screens/Foco';
import { Arcade } from './screens/Arcade';
import { Ajustes } from './screens/Ajustes';
import { levelInfo } from './store';
import { minutesUntil, today } from './dates';
import { notify, once } from './notify';
import { pushOn } from './push';
import { toast } from './components/Toast';
import { isDesktop, setTray, trayText, onTrayAction } from './desktop';
import { todayTasks } from './store';
const SCREENS = [
    { id: 'agora', name: 'Agora' }, { id: 'hoje', name: 'Hoje' }, { id: 'tarefas', name: 'Tarefas' },
    { id: 'agenda', name: 'Agenda' }, { id: 'foco', name: 'Foco' }, { id: 'arcade', name: 'Arcade' }, { id: 'ajustes', name: 'Ajustes' },
];
function readHash() {
    const [s, param] = window.location.hash.replace('#', '').split('/');
    return { screen: SCREENS.some((x) => x.id === s) || s === 'mais' ? s : 'agora', param };
}
export function App() {
    const { session, loading, tasks, xp } = useTempus();
    const [route, setRoute] = useState(readHash);
    const [quick, setQuick] = useState(false);
    useEffect(() => { const on = () => setRoute(readHash()); window.addEventListener('hashchange', on); return () => window.removeEventListener('hashchange', on); }, []);
    const go = (s, param) => { window.location.hash = param ? `${s}/${param}` : s; window.scrollTo(0, 0); };
    // Atalho: tecla N abre o despejo mental.
    useEffect(() => {
        const on = (e) => {
            const tag = e.target.tagName;
            if (['INPUT', 'TEXTAREA', 'SELECT'].includes(tag) || e.metaKey || e.ctrlKey)
                return;
            if (e.key === 'n' || e.key === 'N') {
                e.preventDefault();
                setQuick(true);
            }
            if (e.key === 'Escape')
                setQuick(false);
        };
        window.addEventListener('keydown', on);
        return () => window.removeEventListener('keydown', on);
    }, []);
    // Avisos de horário: 10 min antes (para encerrar o que está fazendo) e na hora.
    useEffect(() => {
        const check = () => {
            const d = today();
            for (const t of openTasks(tasks)) {
                if (t.due_date !== d || !t.due_time)
                    continue;
                const m = minutesUntil(d, t.due_time);
                if (m <= 10 && m > 8 && once(`antes-${t.id}`)) {
                    toast(`Daqui a 10 min: ${t.title}`);
                    if (!pushOn())
                        notify('Daqui a 10 min', `${t.title}. Comece a encerrar o que está fazendo.`, `antes-${t.id}`);
                }
                if (m <= 0 && m > -3 && once(`hora-${t.id}`)) {
                    toast(`Agora: ${t.title}`);
                    if (!pushOn())
                        notify('Agora', t.title, `hora-${t.id}`);
                }
            }
        };
        check();
        const id = setInterval(check, 30000);
        return () => clearInterval(id);
    }, [tasks]);
    // App de desktop: texto ao lado do ícone na barra de menus + ações do menu.
    const { badDay } = useTempus();
    useEffect(() => {
        if (!isDesktop())
            return;
        const upd = () => { const list = todayTasks(tasks, badDay); const r = trayText(tasks, list[0] || null); setTray(r.title, r.tooltip); };
        upd();
        const id = setInterval(upd, 1000);
        return () => clearInterval(id);
    }, [tasks, badDay]);
    useEffect(() => onTrayAction((a) => {
        if (a === 'nova')
            setQuick(true);
        else if (a === 'foco')
            go('foco');
        else if (a === 'hoje')
            go('hoje');
    }), []);
    if (loading)
        return null;
    if (!session)
        return _jsx(Login, {});
    const { level, inLevel, need } = levelInfo(xp);
    const s = route.screen;
    return (_jsxs("div", { className: "app", children: [_jsxs("nav", { className: "side", "aria-label": "Menu", children: [_jsxs("div", { className: "brand", children: [_jsx(Icon, { name: "logo", size: 28, color: "var(--primary)" }), "Tempus"] }), SCREENS.map((x) => (_jsxs("button", { className: `nav ${s === x.id ? 'on' : ''}`, onClick: () => go(x.id), "aria-current": s === x.id ? 'page' : undefined, children: [_jsx(Icon, { name: x.id }), x.name] }, x.id))), _jsx("div", { style: { flex: 1 } }), _jsx("button", { className: "btn primary", onClick: () => setQuick(true), style: { marginBottom: 12 }, children: "+ Anotar (tecla N)" }), _jsxs("button", { className: "card col", onClick: () => go('arcade'), style: { border: 0, textAlign: 'left', gap: 8, padding: 14, borderRadius: 16 }, children: [_jsxs("span", { className: "row small", style: { justifyContent: 'space-between', fontWeight: 700 }, children: [_jsxs("span", { children: ["N\u00EDvel ", level] }), _jsxs("span", { className: "muted", children: [inLevel, " / ", need, " XP"] })] }), _jsx("span", { className: "bar", style: { display: 'block' }, children: _jsx("span", { style: { display: 'block', width: `${(inLevel / need) * 100}%`, height: '100%', background: 'var(--accent)', borderRadius: 99 } }) })] })] }), _jsxs("main", { className: "main", children: [s === 'agora' && _jsx(Agora, { go: go }), s === 'hoje' && _jsx(Hoje, {}), s === 'tarefas' && _jsx(Tarefas, {}), s === 'agenda' && _jsx(Agenda, {}), s === 'foco' && _jsx(Foco, { taskParam: route.param }), s === 'arcade' && _jsx(Arcade, {}), s === 'ajustes' && _jsx(Ajustes, {}), s === 'mais' && (_jsxs(_Fragment, { children: [_jsx("h1", { className: "title", children: "Mais" }), SCREENS.filter((x) => ['tarefas', 'agenda', 'arcade', 'ajustes'].includes(x.id)).map((x) => (_jsxs("button", { className: "card row", style: { border: 0, textAlign: 'left', fontSize: 18, fontWeight: 700 }, onClick: () => go(x.id), children: [_jsx(Icon, { name: x.id, size: 24, color: "var(--primary)" }), x.name] }, x.id)))] }))] }), _jsxs("nav", { className: "tabbar", "aria-label": "Menu", children: [[['agora', 'Agora'], ['hoje', 'Hoje']].map(([id, n]) => _jsxs("button", { className: `tab ${s === id ? 'on' : ''}`, onClick: () => go(id), children: [_jsx(Icon, { name: id, size: 22 }), n] }, id)), _jsx("button", { className: "tabplus", "aria-label": "Anotar algo", onClick: () => setQuick(true), children: _jsx(Icon, { name: "plus", size: 26, width: 2.6 }) }), [['foco', 'Foco'], ['ajustes', 'Mais']].map(([id, n]) => _jsxs("button", { className: `tab ${s === id || (id === 'ajustes' && ['mais', 'tarefas', 'agenda', 'arcade'].includes(s)) ? 'on' : ''}`, onClick: () => go(id === 'ajustes' ? 'mais' : id), children: [_jsx(Icon, { name: id, size: 22 }), n] }, id))] }), quick && (_jsx("div", { className: "overlay", onClick: () => setQuick(false), children: _jsxs("div", { className: "modal", role: "dialog", "aria-label": "Despejo mental", onClick: (e) => e.stopPropagation(), children: [_jsx("h2", { className: "h2", children: "O que est\u00E1 na sua cabe\u00E7a?" }), _jsx("div", { className: "small muted", children: "Pode escrever do seu jeito: \"ligar pro banco amanh\u00E3 \u00E0s 15h\"." }), _jsx(Dump, { autoFocus: true, onDone: () => setQuick(false) })] }) })), _jsx(Confetti, {}), _jsx(Toaster, {})] }));
}
