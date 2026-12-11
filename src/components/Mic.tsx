import { useEffect, useRef, useState } from 'react';
import { toast } from './Toast';

type SRResult = ArrayLike<{ transcript: string }> & { isFinal: boolean };
type SR = { lang: string; interimResults: boolean; continuous: boolean; start: () => void; stop: () => void; onresult: ((e: { results: ArrayLike<SRResult> }) => void) | null; onend: (() => void) | null; onerror: ((e: { error: string }) => void) | null };
const Ctor = (window as unknown as { SpeechRecognition?: new () => SR; webkitSpeechRecognition?: new () => SR }).SpeechRecognition
  || (window as unknown as { webkitSpeechRecognition?: new () => SR }).webkitSpeechRecognition;

const canRecord = typeof window !== 'undefined' && 'MediaRecorder' in window && !!navigator.mediaDevices?.getUserMedia;
export const dictationSupported = Boolean(Ctor) || canRecord;

export type Ditado = { text: string; audio: Blob | null; arquivo?: File | null };

function pickMime() {
  const opts = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/aac', 'audio/ogg'];
  const MR = window.MediaRecorder as unknown as { isTypeSupported?: (m: string) => boolean };
  return opts.find((m) => MR.isTypeSupported?.(m)) || '';
}

// Botão de ditado: grava o áudio (para a IA entender bem) e mostra uma prévia ao vivo,
// com uma linha por frase, para dar para acompanhar.
export function Mic({ onText, onFinal, autoStart = false }: { onText: (t: string) => void; onFinal: (d: Ditado) => void; autoStart?: boolean }) {
  const [on, setOn] = useState(false);
  const rec = useRef<SR | null>(null);
  const media = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const text = useRef('');
  const pending = useRef(0);
  const iniciou = useRef(false);

  const finish = () => {
    pending.current -= 1;
    if (pending.current > 0) return;
    setOn(false);
    const audio = chunks.current.length ? new Blob(chunks.current, { type: media.current?.mimeType || 'audio/webm' }) : null;
    if (text.current || audio) onFinal({ text: text.current, audio });
  };

  const start = async () => {
    text.current = ''; chunks.current = []; pending.current = 0;
    if (canRecord) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        const mime = pickMime();
        const m = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
        m.ondataavailable = (e) => { if (e.data.size) chunks.current.push(e.data); };
        m.onstop = () => { stream.getTracks().forEach((t) => t.stop()); finish(); };
        m.start(1000);
        media.current = m; pending.current += 1;
      } catch { alertMic(); }
    }
    if (Ctor) {
      const r = new Ctor();
      r.lang = 'pt-BR'; r.interimResults = true; r.continuous = true;
      r.onresult = (e) => {
        const lines: string[] = [];
        for (let i = 0; i < e.results.length; i++) {
          const t = e.results[i][0].transcript.trim();
          if (t) lines.push(t.charAt(0).toUpperCase() + t.slice(1));
        }
        text.current = lines.join('\n');
        onText(text.current);
      };
      r.onend = () => finish();
      r.onerror = (e) => { if (e.error === 'not-allowed' && !media.current) alertMic(); };
      rec.current = r; pending.current += 1;
      try { r.start(); } catch { pending.current -= 1; }
    }
    if (pending.current > 0) setOn(true);
  };

  const stop = () => {
    try { rec.current?.stop(); } catch { /* já parou */ }
    if (media.current && media.current.state !== 'inactive') media.current.stop();
  };

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (autoStart && dictationSupported && !iniciou.current) { iniciou.current = true; start(); } }, []);
  if (!dictationSupported) return null;

  return (
    <button type="button" onClick={() => (on ? stop() : start())} aria-label={on ? 'Parar de gravar' : 'Ditar por voz'} aria-pressed={on}
      style={{ width: 44, height: 44, borderRadius: 99, border: 0, flexShrink: 0, background: on ? 'var(--accent)' : 'var(--soft)', color: on ? '#fff' : 'var(--text)', display: 'flex', alignItems: 'center', justifyContent: 'center', animation: on ? "pulse 2.4s ease-in-out infinite" : "none" }}>
      {on
        ? <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="2" /></svg>
        : <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></svg>}
    </button>
  );
}

function alertMic() {
  toast('Libere o microfone para o Tempus nos ajustes do sistema.');
}
