import { jsx as _jsx, Fragment as _Fragment, jsxs as _jsxs } from "react/jsx-runtime";
import { useState } from 'react';
// O "?" que abre uma caixinha explicando a função.
export function Help({ label, children }) {
    const [open, setOpen] = useState(false);
    return (_jsxs(_Fragment, { children: [_jsx("button", { type: "button", className: "help", "aria-label": label, "aria-expanded": open, onClick: () => setOpen(!open), children: "?" }), open && _jsx("div", { role: "note", className: "helpbox", style: { flexBasis: '100%' }, children: children })] }));
}
