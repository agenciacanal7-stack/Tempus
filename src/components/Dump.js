import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useState } from 'react';
import { useTempus } from '../store';
import { Icon } from './Icon';
import { Mic } from './Mic';
import { Organizar } from './Organizar';
import { toast } from './Toast';
import { parseTask } from '../parse';
import { shortDate } from '../dates';
import { quebrarLinhas } from '../linhas';
// Separa um ditado em várias tarefas: "ligar pro banco e também comprar pão amanhã".
function split(text) {
    return text.split(/\s*(?:;|\n|\be também\b|\be depois\b(?!\s+de\s+amanh)|\balém disso\b|\boutra coisa\b)\s*/i).map((x) => x.trim()).filter((x) => x.length > 1);
}
// Despejo mental: escreve ou fala, e vira tarefa. Entende "amanhã às 15h", "sexta", "30 min".
export function Dump({ autoFocus = false, onDone }) {
    const { addTask } = useTempus();
    const [text, setText] = useState('');
    const [ditado, setDitado] = useState(null);
    const [ouvindo, setOuvindo] = useState('');
    const save = async (raw, many = false) => {
        const parts = many ? split(raw) : [raw.trim()];
        if (!parts[0])
            return;
        setText('');
        try {
            for (const p of parts)
                await addTask(p);
            if (parts.length > 1)
                toast(`${parts.length} tarefas anotadas`);
            else {
                const p = parseTask(parts[0]);
                toast(p.due_date ? `Anotado para ${shortDate(p.due_date).toLowerCase()}${p.due_time ? ' às ' + p.due_time : ''}` : 'Anotado na caixa de entrada');
            }
            onDone?.();
        }
        catch (e) {
            setText(raw);
            toast(`Não consegui salvar: ${e.message}`);
        }
    };
    return (_jsxs("form", { className: "dump", onSubmit: (e) => { e.preventDefault(); save(text); }, children: [_jsx(Icon, { name: "plus", size: 22, color: "var(--primary)", width: 2.4 }), _jsx("label", { style: { position: 'absolute', left: -9999 }, htmlFor: "dump", children: "Despejo mental" }), _jsx("textarea", { id: "dump", rows: 1, autoFocus: autoFocus, value: text, placeholder: "O que est\u00E1 na sua cabe\u00E7a? Escreva ou fale.", autoComplete: "off", onChange: (e) => { setText(e.target.value); e.target.style.height = 'auto'; e.target.style.height = `${Math.min(e.target.scrollHeight, 200)}px`; }, onKeyDown: (e) => { if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    const t = text;
                    save(t, t.includes('\n'));
                    e.target.style.height = 'auto';
                } } }), _jsx(Mic, { onText: setOuvindo, onFinal: (d) => { setOuvindo(''); setDitado(d); } }), ouvindo && (_jsxs("div", { className: "ouvindo", "aria-live": "polite", children: [_jsx("div", { className: "small muted", children: "Ouvindo\u2026 toque no quadrado para terminar." }), _jsx("ul", { children: quebrarLinhas(ouvindo).map((l, i) => _jsx("li", { children: l }, i)) })] })), ditado && _jsx(Organizar, { ditado: ditado, onClose: () => setDitado(null), fallback: (t) => save(t, true) })] }));
}
