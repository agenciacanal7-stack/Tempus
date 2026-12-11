import { useRef, useState } from 'react';

type SR = { lang: string; interimResults: boolean; continuous: boolean; start: () => void; stop: () => void; onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null; onend: (() => void) | null; onerror: ((e: { error: string }) => void) | null };
const Ctor = (window as unknown as { SpeechRecognition?: new () => SR; webkitSpeechRecognition?: new () => SR }).SpeechRecognition
  || (window as unknown as { webkitSpeechRecognition?: new () => SR }).webkitSpeechRecognition;

export const dictationSupported = Boolean(Ctor);

// Botão de ditado: fala, o texto aparece, e ao parar vira tarefa.
export function Mic({ onText, onFinal }: { onText: (t: string) => void; onFinal: (t: string) => void }) {
  const [on, setOn] = useState(false);
  const rec = useRef<SR | null>(null);
  const last = useRef('');
  if (!Ctor) return null;
  const toggle = () => {
    if (on) { rec.current?.stop(); return; }
    const r = new Ctor();
    r.lang = 'pt-BR'; r.interimResults = true; r.continuous = true;
    last.current = '';
    r.onresult = (e) => {
      let t = '';
      for (let i = 0; i < e.results.length; i++) t += e.results[i][0].transcript;
      last.current = t.trim();
      onText(last.current);
    };
    r.onend = () => { setOn(false); if (last.current) onFinal(last.current); };
    r.onerror = (e) => { setOn(false); if (e.error === 'not-allowed') alertMic(); };
    rec.current = r;
    r.start();
    setOn(true);
  };
  return (
    <button type="button" onClick={toggle} aria-label={on ? 'Parar de gravar' : 'Ditar por voz'} aria-pressed={on}
      style={{ width: 44, height: 44, borderRadius: 99, border: 0, flexShrink: 0, background: on ? 'var(--accent)' : 'var(--soft)', color: on ? '#fff' : 'var(--text)', display: 'flex', alignItems: 'center', justifyContent: 'center', animation: on ? 'pulse 1.2s infinite' : 'none' }}>
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></svg>
    </button>
  );
}

function alertMic() {
  window.dispatchEvent(new CustomEvent('tempus-toast', { detail: 'Libere o microfone para o Tempus nos ajustes do navegador.' }));
}
