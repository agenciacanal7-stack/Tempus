import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useRef, useState } from 'react';
import { toast } from './Toast';
const Ctor = window.SpeechRecognition
    || window.webkitSpeechRecognition;
const canRecord = typeof window !== 'undefined' && 'MediaRecorder' in window && !!navigator.mediaDevices?.getUserMedia;
export const dictationSupported = Boolean(Ctor) || canRecord;
function pickMime() {
    const opts = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/aac', 'audio/ogg'];
    const MR = window.MediaRecorder;
    return opts.find((m) => MR.isTypeSupported?.(m)) || '';
}
// Botão de ditado: grava o áudio (para a IA entender bem) e mostra uma prévia ao vivo,
// com uma linha por frase, para dar para acompanhar.
export function Mic({ onText, onFinal }) {
    const [on, setOn] = useState(false);
    const rec = useRef(null);
    const media = useRef(null);
    const chunks = useRef([]);
    const text = useRef('');
    const pending = useRef(0);
    if (!dictationSupported)
        return null;
    const finish = () => {
        pending.current -= 1;
        if (pending.current > 0)
            return;
        setOn(false);
        const audio = chunks.current.length ? new Blob(chunks.current, { type: media.current?.mimeType || 'audio/webm' }) : null;
        if (text.current || audio)
            onFinal({ text: text.current, audio });
    };
    const start = async () => {
        text.current = '';
        chunks.current = [];
        pending.current = 0;
        if (canRecord) {
            try {
                const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
                const mime = pickMime();
                const m = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
                m.ondataavailable = (e) => { if (e.data.size)
                    chunks.current.push(e.data); };
                m.onstop = () => { stream.getTracks().forEach((t) => t.stop()); finish(); };
                m.start(1000);
                media.current = m;
                pending.current += 1;
            }
            catch {
                alertMic();
            }
        }
        if (Ctor) {
            const r = new Ctor();
            r.lang = 'pt-BR';
            r.interimResults = true;
            r.continuous = true;
            r.onresult = (e) => {
                const lines = [];
                for (let i = 0; i < e.results.length; i++) {
                    const t = e.results[i][0].transcript.trim();
                    if (t)
                        lines.push(t.charAt(0).toUpperCase() + t.slice(1));
                }
                text.current = lines.join('\n');
                onText(text.current);
            };
            r.onend = () => finish();
            r.onerror = (e) => { if (e.error === 'not-allowed' && !media.current)
                alertMic(); };
            rec.current = r;
            pending.current += 1;
            try {
                r.start();
            }
            catch {
                pending.current -= 1;
            }
        }
        if (pending.current > 0)
            setOn(true);
    };
    const stop = () => {
        try {
            rec.current?.stop();
        }
        catch { /* já parou */ }
        if (media.current && media.current.state !== 'inactive')
            media.current.stop();
    };
    return (_jsx("button", { type: "button", onClick: () => (on ? stop() : start()), "aria-label": on ? 'Parar de gravar' : 'Ditar por voz', "aria-pressed": on, style: { width: 44, height: 44, borderRadius: 99, border: 0, flexShrink: 0, background: on ? 'var(--accent)' : 'var(--soft)', color: on ? '#fff' : 'var(--text)', display: 'flex', alignItems: 'center', justifyContent: 'center', animation: on ? 'pulse 1.2s infinite' : 'none' }, children: on
            ? _jsx("svg", { width: "18", height: "18", viewBox: "0 0 24 24", fill: "currentColor", "aria-hidden": "true", children: _jsx("rect", { x: "6", y: "6", width: "12", height: "12", rx: "2" }) })
            : _jsxs("svg", { width: "20", height: "20", viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: "2", strokeLinecap: "round", "aria-hidden": "true", children: [_jsx("rect", { x: "9", y: "3", width: "6", height: "11", rx: "3" }), _jsx("path", { d: "M5 11a7 7 0 0 0 14 0M12 18v3" })] }) }));
}
function alertMic() {
    toast('Libere o microfone para o Tempus nos ajustes do sistema.');
}
