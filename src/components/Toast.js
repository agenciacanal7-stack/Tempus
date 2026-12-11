import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useEffect, useState } from 'react';
export function toast(text, acao) { window.dispatchEvent(new CustomEvent('tempus-toast', { detail: { text, acao } })); }
export function Toaster() {
    const [msg, setMsg] = useState(null);
    useEffect(() => {
        let id;
        const on = (e) => {
            const m = e.detail;
            setMsg(m);
            clearTimeout(id);
            id = setTimeout(() => setMsg(null), m.acao ? 6000 : 2600);
        };
        window.addEventListener('tempus-toast', on);
        return () => window.removeEventListener('tempus-toast', on);
    }, []);
    if (!msg)
        return null;
    return (_jsxs("div", { className: "toast", role: "status", children: [msg.text, msg.acao && (_jsx("button", { type: "button", className: "toast-acao", onClick: () => { msg.acao?.run(); setMsg(null); }, children: msg.acao.label }))] }));
}
