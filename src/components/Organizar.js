import { jsx as _jsx, Fragment as _Fragment, jsxs as _jsxs } from "react/jsx-runtime";
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTempus, openTasks, PRIORIDADES } from '../store';
import { supabase } from '../supabase';
import { toast } from './Toast';
import { shortDate, today } from '../dates';
const TIPOS = [{ id: 'tarefa', nome: '✓ Tarefa' }, { id: 'compromisso', nome: '📅 Agenda' }, { id: 'nota', nome: '📝 Anotação' }];
const REP = { diario: 'Todo dia', dias_uteis: 'Dias úteis', semanal: 'Toda semana' };
async function toBase64(b) {
    const buf = new Uint8Array(await b.arrayBuffer());
    let s = '';
    for (let i = 0; i < buf.length; i += 0x8000)
        s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
    return btoa(s);
}
// Pede para a IA transcrever, separar e encaixar na agenda. Depois a pessoa revisa.
export function Organizar({ ditado, onClose, fallback }) {
    const { tasks, events, settings, addTask } = useTempus();
    const [estado, setEstado] = useState('pensando');
    const [erro, setErro] = useState('');
    const [transcricao, setTranscricao] = useState('');
    const [plano, setPlano] = useState('');
    const [itens, setItens] = useState([]);
    const [salvando, setSalvando] = useState(false);
    useEffect(() => {
        (async () => {
            try {
                const d0 = today();
                const busy = [
                    ...openTasks(tasks).filter((t) => t.due_date && t.due_date >= d0).map((t) => `${t.due_date} ${t.due_time ? t.due_time.slice(0, 5) : '(sem hora)'} ${t.minutes ? t.minutes + 'min' : ''} tarefa: ${t.title}${t.essential ? ' [essencial]' : ''}`),
                    ...events.map((e) => `${e.date} ${e.time || '(dia todo)'}${e.end ? '-' + e.end : ''} compromisso: ${e.title}`),
                ].sort().slice(0, 150).join('\n');
                const { data } = await supabase.auth.getSession();
                const body = { texto: ditado.text, agenda: busy, limite: settings.daily_limit };
                if (ditado.audio && ditado.audio.size > 1000 && ditado.audio.size < 15_000_000) {
                    body.audio = await toBase64(ditado.audio);
                    body.mime = ditado.audio.type;
                }
                const r = await fetch('/api/organizar', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${data.session?.access_token}` }, body: JSON.stringify(body) });
                const j = await r.json().catch(() => ({}));
                if (!r.ok)
                    throw new Error(j.erro || `Erro ${r.status}`);
                setTranscricao(j.transcricao || ditado.text);
                setPlano(j.plano || '');
                setItens((j.tarefas || []).map((t) => ({ ...t, tipo: t.tipo || 'tarefa', prioridade: t.prioridade || (t.essencial ? 'essencial' : 'normal'), tags: t.tags || [], subtarefas: t.subtarefas || [], on: true })));
                setEstado('pronto');
            }
            catch (e) {
                setErro(e.message);
                setEstado('erro');
            }
        })();
    }, []);
    const set = (i, p) => setItens((xs) => xs.map((x, k) => (k === i ? { ...x, ...p } : x)));
    const salvar = async () => {
        const escolhidas = itens.filter((x) => x.on && x.titulo.trim());
        if (!escolhidas.length)
            return onClose();
        setSalvando(true);
        try {
            for (const t of escolhidas) {
                await addTask(t.titulo, {
                    title: t.titulo.trim(), due_date: t.data || null, due_time: t.hora || null, minutes: t.duracao_min || null,
                    essential: t.prioridade === 'essencial', priority: t.prioridade, notes: t.notas || null, repeat: t.repetir || null, source: 'voz',
                    kind: t.tipo, tags: t.tags.filter(Boolean), subtasks: t.subtarefas.filter((x) => x.trim()).map((x) => ({ t: x.trim(), done: false })),
                });
            }
            toast(`${escolhidas.length} ${escolhidas.length === 1 ? 'item salvo' : 'itens salvos'}`);
            onClose();
        }
        catch (e) {
            toast(`Não consegui salvar: ${e.message}`);
        }
        finally {
            setSalvando(false);
        }
    };
    return createPortal(_jsx("div", { className: "overlay", onClick: onClose, children: _jsxs("div", { className: "modal", role: "dialog", "aria-label": "Organizar o que voc\u00EA falou", style: { maxWidth: 640 }, onClick: (e) => e.stopPropagation(), children: [estado === 'pensando' && (_jsxs(_Fragment, { children: [_jsx("h2", { className: "h2", children: "Organizando o que voc\u00EA falou\u2026" }), _jsx("div", { className: "small muted", children: "Separando tarefas, compromissos e anota\u00E7\u00F5es e encaixando na sua agenda. Leva poucos segundos." }), ditado.text && _jsx("div", { className: "helpbox", style: { whiteSpace: 'pre-line', maxWidth: 'none', maxHeight: 200, overflow: 'auto' }, children: ditado.text }), _jsx("div", { className: "bar", style: { display: 'block', overflow: 'hidden' }, children: _jsx("span", { style: { display: 'block', width: '40%', height: '100%', background: 'var(--primary)', borderRadius: 99, animation: 'load 1.2s ease-in-out infinite' } }) })] })), estado === 'erro' && (_jsxs(_Fragment, { children: [_jsx("h2", { className: "h2", children: "A IA n\u00E3o conseguiu agora" }), _jsx("div", { className: "small muted", children: erro }), ditado.text && _jsx("div", { className: "helpbox", style: { whiteSpace: 'pre-line', maxWidth: 'none' }, children: ditado.text }), _jsxs("div", { className: "row", children: [ditado.text && _jsx("button", { type: "button", className: "btn primary", onClick: async () => { await fallback(ditado.text); onClose(); }, children: "Separar do jeito simples" }), _jsx("button", { type: "button", className: "btn ghost", onClick: onClose, children: "Cancelar" })] })] })), estado === 'pronto' && (_jsxs(_Fragment, { children: [_jsxs("h2", { className: "h2", children: [itens.length, " ", itens.length === 1 ? 'item' : 'itens', " para revisar"] }), plano && _jsxs("div", { className: "helpbox", style: { maxWidth: 'none' }, children: ["\u2726 ", plano] }), _jsx("div", { className: "col", style: { gap: 10 }, children: itens.map((t, i) => (_jsxs("div", { className: `proposta ${t.on ? '' : 'off'}`, children: [_jsxs("div", { className: "row", style: { gap: 8, flexWrap: 'nowrap' }, children: [_jsx("input", { type: "checkbox", checked: t.on, onChange: (e) => set(i, { on: e.target.checked }), style: { width: 22, height: 22, flexShrink: 0 }, "aria-label": "Incluir" }), _jsx("input", { className: "input", value: t.titulo, onChange: (e) => set(i, { titulo: e.target.value }), style: { fontWeight: 700 }, "aria-label": "T\u00EDtulo" })] }), _jsx("div", { className: "segmentos", role: "group", "aria-label": "Tipo", children: TIPOS.map((x) => _jsx("button", { type: "button", className: t.tipo === x.id ? 'on' : '', onClick: () => set(i, { tipo: x.id }), children: x.nome }, x.id)) }), t.tipo !== 'nota' && (_jsxs("div", { className: "row small", style: { gap: 8 }, children: [_jsx("input", { className: "input", type: "date", value: t.data, onChange: (e) => set(i, { data: e.target.value }), style: { width: 160, minHeight: 38, padding: '6px 10px' }, "aria-label": "Dia" }), _jsx("input", { className: "input", type: "time", value: t.hora, onChange: (e) => set(i, { hora: e.target.value }), style: { width: 110, minHeight: 38, padding: '6px 10px' }, "aria-label": "Hora" }), t.duracao_min ? _jsxs("span", { className: "muted", children: [t.duracao_min, " min"] }) : null, t.repetir && REP[t.repetir] ? _jsxs("span", { className: "muted", children: ["\u21BB ", REP[t.repetir]] }) : null, t.sugerido && t.data ? _jsxs("span", { className: "muted", children: ["\u2726 sugerido para ", shortDate(t.data).toLowerCase()] }) : null] })), t.tipo !== 'nota' && (_jsx("div", { className: "segmentos prioridade", role: "group", "aria-label": "Prioridade", children: PRIORIDADES.map((p) => _jsx("button", { type: "button", className: t.prioridade === p.id ? 'on' : '', style: { ['--cor']: p.cor }, onClick: () => set(i, { prioridade: p.id }), children: p.nome }, p.id)) })), t.subtarefas.length > 0 && (_jsx("ul", { className: "subs", children: t.subtarefas.map((x, k) => (_jsxs("li", { children: [_jsx("span", { className: "caixinha", "aria-hidden": "true" }), _jsx("input", { value: x, onChange: (e) => set(i, { subtarefas: t.subtarefas.map((y, z) => (z === k ? e.target.value : y)) }), "aria-label": "Subtarefa" }), _jsx("button", { type: "button", "aria-label": "Tirar subtarefa", onClick: () => set(i, { subtarefas: t.subtarefas.filter((_, z) => z !== k) }), children: "\u00D7" })] }, k))) })), _jsxs("div", { className: "row small", style: { gap: 6 }, children: [t.tags.map((g, k) => _jsxs("span", { className: "tag", children: ["#", g, _jsx("button", { type: "button", "aria-label": `Tirar ${g}`, onClick: () => set(i, { tags: t.tags.filter((_, z) => z !== k) }), children: "\u00D7" })] }, k)), _jsx("button", { type: "button", className: "tag add", onClick: () => set(i, { subtarefas: [...t.subtarefas, ''] }), children: "+ subtarefa" })] }), t.notas && _jsx("div", { className: "small muted", children: t.notas })] }, i))) }), _jsxs("details", { children: [_jsx("summary", { className: "small muted", style: { cursor: 'pointer' }, children: "Ver o que voc\u00EA falou (texto corrigido)" }), _jsx("div", { className: "helpbox", style: { whiteSpace: 'pre-line', maxWidth: 'none', marginTop: 8 }, children: transcricao })] }), _jsxs("div", { className: "row", children: [_jsxs("button", { type: "button", className: "btn big primary", onClick: salvar, disabled: salvando, children: ["Salvar ", itens.filter((x) => x.on).length] }), _jsx("button", { type: "button", className: "btn ghost", onClick: onClose, children: "Cancelar" })] })] }))] }) }), document.body);
}
