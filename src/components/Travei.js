import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useState } from 'react';
import { useTempus } from '../store';
import { toast } from './Toast';
const IDEIAS = [
    'Abrir o arquivo ou o site',
    'Escrever só o título',
    'Separar o material na mesa',
    'Escrever 3 tópicos soltos',
    'Mandar mensagem pedindo uma informação',
    'Fazer só por 2 minutos e parar',
];
// Empacou? Escolhe um passo de 2 minutos.
export function Travei({ task, onClose, onStart }) {
    const { updateTask, addXp } = useTempus();
    const [custom, setCustom] = useState('');
    const pick = async (step) => {
        if (task)
            await updateTask(task.id, { first_step: step });
        await addXp(3, 'Destravei');
        toast('Só 2 minutos. Você consegue.');
        onClose();
        onStart();
    };
    return (_jsx("div", { className: "overlay", onClick: onClose, children: _jsxs("div", { className: "modal", role: "dialog", "aria-label": "Travei", onClick: (e) => e.stopPropagation(), children: [_jsx("h2", { className: "h2", children: "Tudo bem travar." }), _jsx("div", { className: "muted", children: "Escolha um passo bem pequeno. S\u00F3 2 minutos." }), _jsx("div", { className: "col", style: { gap: 8 }, children: IDEIAS.map((i) => _jsx("button", { className: "btn", style: { textAlign: 'left' }, onClick: () => pick(i), children: i }, i)) }), _jsxs("form", { className: "row", onSubmit: (e) => { e.preventDefault(); if (custom.trim())
                        pick(custom.trim()); }, children: [_jsx("input", { className: "input grow", placeholder: "Ou escreva o seu passo", value: custom, onChange: (e) => setCustom(e.target.value) }), _jsx("button", { className: "btn primary", children: "Ir" })] }), _jsx("button", { className: "btn link", onClick: onClose, children: "Fechar" })] }) }));
}
