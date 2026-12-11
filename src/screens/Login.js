import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useState } from 'react';
import { supabase, configured } from '../supabase';
import { Icon } from '../components/Icon';
export function Login() {
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [mode, setMode] = useState('entrar');
    const [msg, setMsg] = useState(null);
    const [busy, setBusy] = useState(false);
    const submit = async () => {
        setBusy(true);
        setMsg(null);
        const r = mode === 'entrar'
            ? await supabase.auth.signInWithPassword({ email, password })
            : await supabase.auth.signUp({ email, password, options: { emailRedirectTo: window.location.origin } });
        setBusy(false);
        if (r.error)
            setMsg(r.error.message === 'Invalid login credentials' ? 'E-mail ou senha não conferem.' : r.error.message);
        else if (mode === 'criar' && !r.data.session)
            setMsg('Conta criada! Confirme pelo link que chegou no seu e-mail e depois entre aqui.');
    };
    const google = async () => {
        setBusy(true);
        setMsg(null);
        const { error } = await supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: `${window.location.origin}/?google=1`, scopes: 'https://www.googleapis.com/auth/calendar', queryParams: { access_type: 'offline', prompt: 'consent' } } });
        if (error) {
            setBusy(false);
            setMsg(error.message);
        }
    };
    return (_jsx("div", { style: { minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }, children: _jsxs("form", { className: "card col", style: { width: '100%', maxWidth: 400, gap: 14, padding: 30 }, onSubmit: (e) => { e.preventDefault(); submit(); }, children: [_jsxs("div", { className: "row", style: { gap: 10 }, children: [_jsx(Icon, { name: "logo", size: 30, color: "var(--primary)" }), _jsx("span", { style: { fontSize: 26, fontWeight: 800 }, children: "Tempus" })] }), _jsx("div", { className: "muted", children: "Uma coisa de cada vez." }), _jsxs("button", { type: "button", className: "btn big", onClick: google, disabled: busy, style: { gap: 10 }, children: [_jsxs("svg", { width: "20", height: "20", viewBox: "0 0 48 48", "aria-hidden": "true", children: [_jsx("path", { fill: "#FFC107", d: "M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" }), _jsx("path", { fill: "#FF3D00", d: "M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" }), _jsx("path", { fill: "#4CAF50", d: "M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z" }), _jsx("path", { fill: "#1976D2", d: "M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" })] }), "Entrar com Google"] }), _jsxs("div", { className: "row small muted", style: { gap: 8 }, children: [_jsx("span", { style: { flex: 1, height: 1, background: 'var(--line)' } }), "ou com e-mail", _jsx("span", { style: { flex: 1, height: 1, background: 'var(--line)' } })] }), !configured && _jsx("div", { className: "helpbox", children: "Falta ligar o banco de dados (vari\u00E1veis VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY)." }), _jsxs("label", { className: "col small", children: ["E-mail", _jsx("input", { className: "input", type: "email", autoComplete: "email", required: true, value: email, onChange: (e) => setEmail(e.target.value) })] }), _jsxs("label", { className: "col small", children: ["Senha", _jsx("input", { className: "input", type: "password", autoComplete: mode === 'entrar' ? 'current-password' : 'new-password', minLength: 6, required: true, value: password, onChange: (e) => setPassword(e.target.value) })] }), msg && _jsx("div", { className: "helpbox", children: msg }), _jsx("button", { className: "btn big primary", disabled: busy, children: mode === 'entrar' ? 'Entrar' : 'Criar conta' }), _jsx("button", { type: "button", className: "btn link", onClick: () => setMode(mode === 'entrar' ? 'criar' : 'entrar'), children: mode === 'entrar' ? 'Primeira vez? Criar conta' : 'Já tenho conta' })] }) }));
}
