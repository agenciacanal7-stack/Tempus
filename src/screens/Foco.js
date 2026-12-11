import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import { useEffect, useRef, useState } from 'react';
import { useTempus, openTasks } from '../store';
import { Help } from '../components/Help';
import { toast } from '../components/Toast';
import { ding } from '../components/Confetti';
import { notify } from '../notify';
const KEY = 'tempus.foco';
const load = () => { try {
    return JSON.parse(localStorage.getItem(KEY) || '');
}
catch {
    return { taskId: null, length: 25, endAt: null, leftMs: 25 * 60000, sessionStart: null, lastActive: null };
} };
const PAUSAS_PADRAO = ['Beber água', 'Alongar', 'Uma música', 'Respirar 1 min', 'Olhar pela janela', 'Um lanchinho'];
let noise = null;
function startRain() {
    stopRain();
    const ctx = new AudioContext();
    const buf = ctx.createBuffer(1, ctx.sampleRate * 4, ctx.sampleRate);
    const d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < d.length; i++) {
        const w = Math.random() * 2 - 1;
        last = (last + 0.02 * w) / 1.02;
        d[i] = last * 3.2;
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const g = ctx.createGain();
    g.gain.value = 0.35;
    src.connect(g).connect(ctx.destination);
    src.start();
    noise = { ctx, src };
}
function stopRain() { if (noise) {
    noise.src.stop();
    noise.ctx.close();
    noise = null;
} }
export function Foco({ taskParam }) {
    const { tasks, settings, addXp } = useTempus();
    const [t, setT] = useState(load);
    const [, tick] = useState(0);
    const [rain, setRain] = useState(false);
    const [pausas, setPausas] = useState(() => JSON.parse(localStorage.getItem('tempus.pausas') || 'null') || PAUSAS_PADRAO);
    const [nova, setNova] = useState('');
    const alerted = useRef(false);
    const save = (n) => { setT(n); localStorage.setItem(KEY, JSON.stringify(n)); };
    useEffect(() => {
        if (!taskParam)
            return;
        const [id, mins] = taskParam.split(':');
        const len = mins ? Number(mins) : 25;
        if (id !== t.taskId || mins)
            save({ ...t, taskId: id, length: len, leftMs: len * 60000, endAt: null });
    }, [taskParam]);
    useEffect(() => { const id = setInterval(() => tick((x) => x + 1), 1000); return () => { clearInterval(id); }; }, []);
    useEffect(() => () => stopRain(), []);
    const running = t.endAt !== null;
    const left = running ? Math.max(0, t.endAt - Date.now()) : t.leftMs;
    const task = tasks.find((x) => x.id === t.taskId) || null;
    // Fim do tempo.
    useEffect(() => {
        if (running && left <= 0) {
            const pts = Math.max(1, Math.round(t.length / 5)) * 2;
            save({ ...t, endAt: null, leftMs: t.length * 60000, lastActive: Date.now() });
            addXp(pts, 'Foco');
            if (settings.sounds)
                ding();
            notify('Tempus', `Tempo! Você focou ${t.length} min. +${pts} XP`, 'foco');
            toast(`Tempo! +${pts} XP. Que tal uma pausa boa?`);
        }
    });
    const sessionMin = t.sessionStart ? Math.floor((Date.now() - t.sessionStart) / 60000) : 0;
    const hyper = sessionMin >= settings.hyperfocus_min;
    useEffect(() => {
        if (hyper && !alerted.current) {
            alerted.current = true;
            notify('Tempus', `Você está há ${Math.floor(sessionMin / 60)}h nisso. Que tal uma pausa?`, 'hiperfoco');
        }
    }, [hyper]);
    const start = () => {
        const now = Date.now();
        const fresh = !t.sessionStart || !t.lastActive || now - t.lastActive > 10 * 60000;
        if (fresh)
            alerted.current = false;
        save({ ...t, endAt: now + t.leftMs, sessionStart: fresh ? now : t.sessionStart, lastActive: now });
    };
    const pause = () => save({ ...t, endAt: null, leftMs: left, lastActive: Date.now() });
    const finish = () => {
        const usedMin = Math.round((t.length * 60000 - left) / 60000);
        if (usedMin >= 1)
            addXp(Math.max(1, Math.round(usedMin / 5)) * 2, 'Foco');
        save({ ...t, endAt: null, leftMs: t.length * 60000, lastActive: Date.now() });
        toast('Sessão encerrada. Bom trabalho!');
    };
    const setLen = (m) => save({ ...t, length: m, leftMs: m * 60000, endAt: null });
    const pausaBoa = async (p) => { await addXp(5, 'Pausa boa'); save({ ...t, sessionStart: null, lastActive: null }); alerted.current = false; toast(`${p}. Boa pausa! +5 XP`); };
    const total = t.length * 60000;
    const frac = left / total;
    const mm = String(Math.floor(left / 60000)).padStart(2, '0');
    const ss = String(Math.floor((left % 60000) / 1000)).padStart(2, '0');
    const C = 2 * Math.PI * 112;
    return (_jsxs(_Fragment, { children: [_jsx("h1", { className: "title", children: "Foco" }), _jsxs("div", { className: "row", style: { alignItems: 'stretch', gap: 20 }, children: [_jsxs("section", { className: "card col", style: { flex: '3 1 380px', alignItems: 'center', gap: 16, padding: 30, borderRadius: 28 }, "aria-label": "Timer", children: [_jsx("div", { className: "muted", children: "Focando em" }), _jsxs("select", { className: "input", style: { maxWidth: 420, textAlign: 'center', fontWeight: 800, fontSize: 18 }, value: t.taskId || '', onChange: (e) => save({ ...t, taskId: e.target.value || null }), "aria-label": "Tarefa do foco", children: [_jsx("option", { value: "", children: "Sem tarefa (foco livre)" }), openTasks(tasks).map((x) => _jsx("option", { value: x.id, children: x.title }, x.id))] }), task?.first_step && _jsxs("div", { className: "muted", children: ["Passo: ", task.first_step] }), _jsxs("div", { style: { position: 'relative', width: 260, height: 260 }, children: [_jsxs("svg", { width: "260", height: "260", viewBox: "0 0 260 260", role: "img", "aria-label": `Faltam ${mm} minutos`, children: [_jsx("circle", { cx: "130", cy: "130", r: "112", fill: "none", stroke: "var(--soft)", strokeWidth: "22" }), _jsx("circle", { cx: "130", cy: "130", r: "112", fill: "none", stroke: "var(--primary)", strokeWidth: "22", strokeLinecap: "round", strokeDasharray: C, strokeDashoffset: C * (1 - frac), transform: "rotate(-90 130 130)", style: { transition: 'stroke-dashoffset 1s linear' } })] }), _jsxs("div", { style: { position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }, children: [_jsxs("div", { style: { fontSize: 54, fontWeight: 800 }, children: [mm, ":", ss] }), _jsxs("div", { className: "muted small", children: ["de ", t.length, " min"] })] })] }), _jsxs("div", { className: "row", style: { justifyContent: 'center' }, children: [running ? _jsx("button", { className: "btn big primary", onClick: pause, children: "Pausar" }) : _jsx("button", { className: "btn big primary", onClick: start, children: "Come\u00E7ar" }), _jsx("button", { className: "btn big", onClick: finish, children: "Terminei" })] }), _jsxs("div", { className: "row small", style: { justifyContent: 'center', gap: 8 }, children: [_jsx("span", { className: "muted", children: "Tempo:" }), [2, 5, 15, 25, 50].map((m) => _jsx("button", { className: `btn ${m === t.length ? 'primary' : 'ghost'}`, style: { minHeight: 40, padding: '6px 12px', borderRadius: 999 }, onClick: () => setLen(m), disabled: running, children: m }, m))] }), _jsxs("div", { className: "row small", style: { justifyContent: 'center', gap: 8 }, children: [_jsx("span", { className: "muted", children: "Som:" }), _jsx("button", { className: `btn ${rain ? 'primary' : 'ghost'}`, style: { minHeight: 40, padding: '6px 14px', borderRadius: 999 }, onClick: () => { if (rain) {
                                            stopRain();
                                            setRain(false);
                                        }
                                        else {
                                            startRain();
                                            setRain(true);
                                        } }, children: "Chuva" }), _jsx("button", { className: `btn ${!rain ? 'primary' : 'ghost'}`, style: { minHeight: 40, padding: '6px 14px', borderRadius: 999 }, onClick: () => { stopRain(); setRain(false); }, children: "Sil\u00EAncio" })] })] }), _jsxs("div", { className: "col", style: { flex: '2 1 280px', minWidth: 0, gap: 20 }, children: [_jsxs("section", { className: `card col ${hyper ? 'soft' : ''}`, "aria-label": "Alerta de hiperfoco", children: [_jsxs("div", { className: "row", style: { gap: 8 }, children: [_jsx("h2", { className: "h2 grow", children: hyper ? `Você está há ${Math.floor(sessionMin / 60)}h${String(sessionMin % 60).padStart(2, '0')} nisso` : 'Hiperfoco' }), _jsxs(Help, { label: "O que \u00E9 o alerta de hiperfoco?", children: ["Quando voc\u00EA fica muito tempo numa coisa s\u00F3, o Tempus lembra de parar um pouco. Hoje o aviso vem depois de ", settings.hyperfocus_min, " min. Voc\u00EA muda em Ajustes."] })] }), hyper ? (_jsxs(_Fragment, { children: [_jsx("div", { children: "Que tal uma pausa curta? Escolha uma pausa boa aqui embaixo." }), _jsx("button", { className: "btn", style: { alignSelf: 'flex-start', background: 'var(--card)' }, onClick: () => { save({ ...t, sessionStart: Date.now() }); alerted.current = false; }, children: "Mais um pouco" })] })) : _jsx("div", { className: "muted", children: t.sessionStart ? `Sessão de ${sessionMin} min até agora.` : 'Tudo tranquilo.' })] }), _jsxs("section", { className: "card col", "aria-label": "Pausas boas", children: [_jsxs("div", { className: "row", style: { gap: 8 }, children: [_jsx("h2", { className: "h2 grow", children: "Pausas boas" }), _jsx(Help, { label: "O que s\u00E3o pausas boas?", children: "Pausas que recarregam de verdade. Escolha uma, fa\u00E7a, e ganhe +5 XP. Voc\u00EA pode criar as suas." })] }), _jsx("div", { className: "row", style: { gap: 8 }, children: pausas.map((p) => _jsx("button", { className: "btn", style: { borderRadius: 999 }, onClick: () => pausaBoa(p), children: p }, p)) }), _jsx("form", { className: "row", style: { gap: 6 }, onSubmit: (e) => { e.preventDefault(); if (!nova.trim())
                                            return; const n = [...pausas, nova.trim()]; setPausas(n); localStorage.setItem('tempus.pausas', JSON.stringify(n)); setNova(''); }, children: _jsx("input", { className: "input grow", style: { minHeight: 40 }, placeholder: "Criar uma pausa sua", value: nova, onChange: (e) => setNova(e.target.value) }) })] })] })] })] }));
}
