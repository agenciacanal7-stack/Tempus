import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import { useEffect, useState } from 'react';
import { supabase } from '../supabase';
import { Help } from './Help';
import { toast } from './Toast';
const BASE = 'https://tempus-mu-three.vercel.app';
function novaChave() {
    const b = new Uint8Array(24);
    crypto.getRandomValues(b);
    return 'tps_' + Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
}
function Copiar({ label, value }) {
    return (_jsxs("div", { className: "col", style: { gap: 4 }, children: [_jsx("div", { className: "small muted", children: label }), _jsxs("div", { className: "row", style: { gap: 8, flexWrap: 'nowrap' }, children: [_jsx("input", { readOnly: true, value: value, onFocus: (e) => e.target.select(), style: { flex: 1, minWidth: 0, fontFamily: 'monospace', fontSize: 13 } }), _jsx("button", { className: "btn", onClick: () => navigator.clipboard.writeText(value).then(() => toast('Copiado!')), children: "Copiar" })] })] }));
}
export function IAs() {
    const [key, setKey] = useState(null);
    const [loaded, setLoaded] = useState(false);
    const [aba, setAba] = useState('claude');
    useEffect(() => {
        supabase.from('ai_keys').select('key').maybeSingle().then(({ data }) => { setKey(data?.key || null); setLoaded(true); });
    }, []);
    const gerar = async () => {
        const k = novaChave();
        const { data: u } = await supabase.auth.getUser();
        const { error } = await supabase.from('ai_keys').upsert({ user_id: u.user?.id, key: k, created_at: new Date().toISOString() });
        if (error)
            return toast(`Não deu: ${error.message}`);
        setKey(k);
        toast('Chave pronta!');
    };
    const mcpUrl = key ? `${BASE}/api/mcp?k=${key}` : '';
    return (_jsxs("section", { className: "card col", children: [_jsxs("div", { className: "row", style: { gap: 8 }, children: [_jsx("h2", { className: "h2 grow", children: "Conectar IAs" }), _jsx(Help, { label: "Como as IAs entram no Tempus?", children: "Voc\u00EA fala com o Claude ou o ChatGPT do seu jeito (\"anota pra mim: ligar pro banco sexta \u00E0s 10h e pagar a luz amanh\u00E3\") e eles criam as tarefas aqui. Elas aparecem no site, no Mac e no iPhone, com a marca \"\u2726 pela IA\". As que t\u00EAm hor\u00E1rio tamb\u00E9m v\u00E3o para o Google Agenda. A chave \u00E9 s\u00F3 sua: n\u00E3o mostre para ningu\u00E9m." })] }), !loaded ? _jsx("div", { className: "small muted", children: "Carregando\u2026" }) : !key ? (_jsxs(_Fragment, { children: [_jsx("div", { className: "small muted", children: "Primeiro, gere a sua chave pessoal. Leva 1 segundo." }), _jsx("button", { className: "btn primary", style: { alignSelf: 'flex-start' }, onClick: gerar, children: "Gerar minha chave" })] })) : (_jsxs(_Fragment, { children: [_jsx("div", { className: "row", style: { gap: 6 }, children: ['claude', 'chatgpt', 'gemini'].map((a) => (_jsx("button", { className: `btn ${aba === a ? 'primary' : 'ghost'}`, style: { minHeight: 38, padding: '6px 14px', borderRadius: 999 }, onClick: () => setAba(a), children: a === 'claude' ? 'Claude' : a === 'chatgpt' ? 'ChatGPT' : 'Gemini' }, a))) }), aba === 'claude' && (_jsxs("div", { className: "col", style: { gap: 10 }, children: [_jsxs("ol", { className: "small", style: { margin: 0, paddingLeft: 20, lineHeight: 1.7 }, children: [_jsxs("li", { children: ["No Claude (site ou app), abra ", _jsx("b", { children: "Configura\u00E7\u00F5es \u203A Conectores" }), "."] }), _jsxs("li", { children: ["Clique em ", _jsx("b", { children: "Adicionar conector personalizado" }), "."] }), _jsxs("li", { children: ["Nome: ", _jsx("b", { children: "Tempus" }), ". Cole o link abaixo e clique em ", _jsx("b", { children: "Adicionar" }), "."] }), _jsx("li", { children: "Numa conversa, pe\u00E7a: \"anota no Tempus: \u2026\"." })] }), _jsx(Copiar, { label: "Link do conector (MCP)", value: mcpUrl })] })), aba === 'chatgpt' && (_jsxs("div", { className: "col", style: { gap: 10 }, children: [_jsxs("div", { className: "small", children: [_jsx("b", { children: "Jeito 1 (se aparecer \"Conectores\" no seu ChatGPT):" }), " Configura\u00E7\u00F5es \u203A Aplicativos e conectores \u203A Modo desenvolvedor \u203A Criar. Cole o mesmo link do Claude, sem autentica\u00E7\u00E3o."] }), _jsx(Copiar, { label: "Link do conector (MCP)", value: mcpUrl }), _jsx("div", { className: "small", style: { marginTop: 6 }, children: _jsx("b", { children: "Jeito 2 (GPT pr\u00F3prio, funciona no Plus):" }) }), _jsxs("ol", { className: "small", style: { margin: 0, paddingLeft: 20, lineHeight: 1.7 }, children: [_jsxs("li", { children: ["Em chatgpt.com, v\u00E1 em ", _jsx("b", { children: "Explorar GPTs \u203A Criar" }), " \u203A aba ", _jsx("b", { children: "Configurar" }), "."] }), _jsxs("li", { children: ["Nome: ", _jsx("b", { children: "Tempus" }), ". Em Instru\u00E7\u00F5es, cole: \"Quando eu pedir para anotar ou agendar algo, use criarTarefas. Fale em portugu\u00EAs.\""] }), _jsxs("li", { children: ["Em ", _jsx("b", { children: "A\u00E7\u00F5es \u203A Criar nova a\u00E7\u00E3o \u203A Importar de URL" }), ", cole o link do esquema abaixo."] }), _jsxs("li", { children: ["Em ", _jsx("b", { children: "Autentica\u00E7\u00E3o" }), ": Chave de API \u203A Bearer \u203A cole a sua chave."] }), _jsxs("li", { children: ["Salve como ", _jsx("b", { children: "Somente eu" }), "."] })] }), _jsx(Copiar, { label: "Link do esquema", value: `${BASE}/openapi.json` }), _jsx(Copiar, { label: "Sua chave", value: key })] })), aba === 'gemini' && (_jsxs("div", { className: "small", style: { lineHeight: 1.7 }, children: ["O Gemini n\u00E3o aceita conectores pr\u00F3prios, mas ele mexe no seu ", _jsx("b", { children: "Google Agenda" }), ". Ent\u00E3o \u00E9 s\u00F3 pedir: \"Gemini, coloca na minha agenda ligar pro banco sexta \u00E0s 10h\". O evento aparece no Tempus (Hoje e Agenda) em poucos minutos, porque o Google Agenda j\u00E1 est\u00E1 conectado."] })), _jsx("button", { className: "btn ghost small", style: { alignSelf: 'flex-start' }, onClick: () => { if (confirm('Gerar uma chave nova? As IAs conectadas vão precisar do link novo.'))
                            gerar(); }, children: "Trocar chave" })] }))] }));
}
