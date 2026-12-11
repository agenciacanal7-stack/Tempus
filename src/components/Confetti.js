import { jsx as _jsx } from "react/jsx-runtime";
import { useEffect, useState } from 'react';
import { useTempus } from '../store';
const COLORS = ['var(--primary)', 'var(--accent)', 'var(--soft)', '#F2C94C', '#7FC8A9'];
export function Confetti() {
    const { celebrate, settings } = useTempus();
    const [show, setShow] = useState(0);
    useEffect(() => {
        if (!celebrate)
            return;
        setShow(celebrate);
        if (settings.sounds)
            ding();
        const id = setTimeout(() => setShow(0), 1100);
        return () => clearTimeout(id);
    }, [celebrate]);
    if (!show)
        return null;
    return (_jsx("div", { className: "confetti", "aria-hidden": "true", children: Array.from({ length: 28 }).map((_, i) => (_jsx("i", { style: { left: `${45 + Math.random() * 10}%`, background: COLORS[i % COLORS.length], ['--dx']: `${(Math.random() - 0.5) * 600}px`, ['--dy']: `${(Math.random() - 0.7) * 500}px` } }, `${show}-${i}`))) }));
}
// Um "ding" suave feito pelo próprio navegador, sem arquivo de som.
export function ding() {
    try {
        const ctx = new (window.AudioContext || window.webkitAudioContext)();
        [660, 880].forEach((f, i) => {
            const o = ctx.createOscillator();
            const g = ctx.createGain();
            o.type = 'sine';
            o.frequency.value = f;
            g.gain.setValueAtTime(0.0001, ctx.currentTime + i * 0.12);
            g.gain.exponentialRampToValueAtTime(0.15, ctx.currentTime + i * 0.12 + 0.02);
            g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + i * 0.12 + 0.5);
            o.connect(g).connect(ctx.destination);
            o.start(ctx.currentTime + i * 0.12);
            o.stop(ctx.currentTime + i * 0.12 + 0.55);
        });
    }
    catch { /* sem som */ }
}
