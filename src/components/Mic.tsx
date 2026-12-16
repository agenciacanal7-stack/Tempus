import { useEffect, useRef, useState } from 'react';
import { toast } from './Toast';

type SRResult = ArrayLike<{ transcript: string }> & { isFinal: boolean };
type SR = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  start: () => void;
  stop: () => void;
  abort?: () => void;
  onresult: ((e: { results: ArrayLike<SRResult> }) => void) | null;
  onend: (() => void) | null;
  onerror: ((e: { error: string }) => void) | null;
};
const Ctor = (window as unknown as { SpeechRecognition?: new () => SR; webkitSpeechRecognition?: new () => SR }).SpeechRecognition
  || (window as unknown as { webkitSpeechRecognition?: new () => SR }).webkitSpeechRecognition;

const canRecord = typeof window !== 'undefined' && 'MediaRecorder' in window && !!navigator.mediaDevices?.getUserMedia;
export const dictationSupported = Boolean(Ctor) || canRecord;

export type Ditado = { text: string; audio: Blob | null; arquivo?: File | null };

// No iPhone/Safari/WKWebView (iOS e Mac Tauri), ligar SpeechRecognition junto com MediaRecorder
// faz o sistema derrubar a captura de áudio ou gravar mudo. Nesses ambientes, priorizamos
// o áudio limpo do MediaRecorder (transcrito com alta precisão pelo Gemini).
function conflitaMicrofoneComSR(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const isIOS = /iPhone|iPad|iPod|TempusIOS/i.test(ua);
  const isSafari = /Safari/i.test(ua) && !/Chrome|Chromium|CriOS|Edg|Firefox/i.test(ua);
  const isTauri = Boolean((window as unknown as { __TAURI__?: unknown }).__TAURI__);
  return isIOS || isSafari || isTauri;
}

function pickMime(): string {
  const opts = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/aac', 'audio/ogg;codecs=opus', 'audio/ogg'];
  const MR = window.MediaRecorder as unknown as { isTypeSupported?: (m: string) => boolean };
  return opts.find((m) => MR.isTypeSupported?.(m)) || '';
}

function fallbackMime(): string {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  return /iPhone|iPad|iPod|Safari|TempusIOS/i.test(ua) && !/Chrome|Chromium/i.test(ua) ? 'audio/mp4' : 'audio/webm';
}

// Botão de ditado: grava áudio limpo (fonte principal para a IA) e, quando o navegador suporta sem conflito,
// mostra uma prévia ao vivo em tempo real. Nunca trava ao parar e sempre libera o microfone ao desmontar.
export function Mic({
  onText,
  onFinal,
  onRecordingChange,
  autoStart = false,
}: {
  onText: (t: string) => void;
  onFinal: (d: Ditado) => void;
  onRecordingChange?: (gravando: boolean) => void;
  autoStart?: boolean;
}) {
  const [on, setOn] = useState(false);
  const gravandoRef = useRef(false);
  const finalizadoRef = useRef(false);
  const rec = useRef<SR | null>(null);
  const media = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunks = useRef<Blob[]>([]);
  const mimeUsado = useRef('');
  const committedLines = useRef<string[]>([]);
  const currentText = useRef('');
  const restartTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stopFallbackTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const iniciou = useRef(false);

  const onTextRef = useRef(onText);
  const onFinalRef = useRef(onFinal);
  const onRecChangeRef = useRef(onRecordingChange);
  onTextRef.current = onText;
  onFinalRef.current = onFinal;
  onRecChangeRef.current = onRecordingChange;

  const montarTexto = (sessaoAtual: string) => {
    const partes = [...committedLines.current];
    if (sessaoAtual.trim()) partes.push(sessaoAtual.trim());
    return partes.join('\n').trim();
  };

  const limparStream = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  };

  const concluir = (descartar = false) => {
    if (finalizadoRef.current) return;
    finalizadoRef.current = true;
    gravandoRef.current = false;
    if (restartTimer.current) { clearTimeout(restartTimer.current); restartTimer.current = null; }
    if (stopFallbackTimer.current) { clearTimeout(stopFallbackTimer.current); stopFallbackTimer.current = null; }
    limparStream();
    setOn(false);
    onRecChangeRef.current?.(false);

    if (descartar) return;
    const mime = media.current?.mimeType || mimeUsado.current || fallbackMime();
    const audio = chunks.current.length ? new Blob(chunks.current, { type: mime }) : null;
    const textoFinal = currentText.current.trim();
    media.current = null;
    rec.current = null;
    if (textoFinal || (audio && audio.size > 0)) {
      onFinalRef.current({ text: textoFinal, audio });
    } else {
      toast('Não captei nenhum áudio. Tente falar um pouco mais perto do microfone.');
    }
  };

  const iniciarSR = () => {
    if (!Ctor || !gravandoRef.current) return;
    const r = new Ctor();
    r.lang = 'pt-BR';
    r.interimResults = true;
    r.continuous = true;
    let ultimoDaSessao = '';
    r.onresult = (e) => {
      const lines: string[] = [];
      for (let i = 0; i < e.results.length; i++) {
        const t = e.results[i][0]?.transcript?.trim();
        if (t) lines.push(t.charAt(0).toUpperCase() + t.slice(1));
      }
      ultimoDaSessao = lines.join('\n');
      currentText.current = montarTexto(ultimoDaSessao);
      onTextRef.current(currentText.current);
    };
    r.onerror = (e) => {
      if (e.error === 'not-allowed' && !media.current) {
        alertMic();
        concluir(true);
      }
    };
    r.onend = () => {
      if (ultimoDaSessao.trim()) {
        committedLines.current.push(ultimoDaSessao.trim());
        currentText.current = committedLines.current.join('\n');
        ultimoDaSessao = '';
      }
      // Se o usuário ainda está gravando (pausa de respiro), reinicia a prévia suavemente sem parar o áudio.
      if (gravandoRef.current) {
        restartTimer.current = setTimeout(() => {
          if (gravandoRef.current) iniciarSR();
        }, 180);
        return;
      }
      // Só encerra pelo SR se não houver MediaRecorder ativo (senão o onstop do MediaRecorder encerra).
      if (!media.current || media.current.state === 'inactive') {
        concluir(false);
      }
    };
    rec.current = r;
    try {
      r.start();
    } catch {
      rec.current = null;
      if (!media.current) concluir(true);
    }
  };

  const start = async () => {
    committedLines.current = [];
    currentText.current = '';
    chunks.current = [];
    mimeUsado.current = '';
    finalizadoRef.current = false;
    gravandoRef.current = true;

    let iniciouAlgo = false;
    if (canRecord) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        });
        if (!gravandoRef.current) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        const mime = pickMime();
        mimeUsado.current = mime;
        const opts: MediaRecorderOptions = {};
        if (mime) opts.mimeType = mime;
        // 32 kbps Opus/AAC: voz cristalina, ~240 KB/min, upload instantâneo e seguro no limite da Vercel.
        opts.audioBitsPerSecond = 32000;
        let m: MediaRecorder;
        try {
          m = new MediaRecorder(stream, opts);
        } catch {
          m = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
        }
        m.ondataavailable = (e) => {
          if (e.data && e.data.size > 0) chunks.current.push(e.data);
        };
        m.onstop = () => {
          concluir(false);
        };
        m.onerror = () => {
          concluir(false);
        };
        m.start(500);
        media.current = m;
        iniciouAlgo = true;
      } catch {
        alertMic();
      }
    }

    // Só roda prévia ao vivo junto com MediaRecorder em navegadores onde não há conflito de microfone.
    const usarSR = Boolean(Ctor) && (!iniciouAlgo || !conflitaMicrofoneComSR());
    if (usarSR) {
      iniciarSR();
      iniciouAlgo = true;
    }

    if (iniciouAlgo) {
      setOn(true);
      onRecChangeRef.current?.(true);
    } else {
      gravandoRef.current = false;
    }
  };

  const stop = () => {
    if (!gravandoRef.current) return;
    gravandoRef.current = false;
    if (restartTimer.current) { clearTimeout(restartTimer.current); restartTimer.current = null; }
    try { rec.current?.stop(); } catch { /* já parou */ }

    if (media.current && media.current.state !== 'inactive') {
      try { media.current.requestData(); } catch { /* alguns navegadores ignoram */ }
      try { media.current.stop(); } catch { concluir(false); return; }
      // Garantia absoluta de que onFinal dispara mesmo se o navegador atrasar/omitir onstop.
      stopFallbackTimer.current = setTimeout(() => concluir(false), 1200);
    } else {
      stopFallbackTimer.current = setTimeout(() => concluir(false), 350);
    }
  };

  useEffect(() => {
    if (autoStart && dictationSupported && !iniciou.current) {
      iniciou.current = true;
      start();
    }
    return () => {
      // Se o modal fechar enquanto grava, sempre libera o microfone imediatamente.
      gravandoRef.current = false;
      finalizadoRef.current = true;
      if (restartTimer.current) clearTimeout(restartTimer.current);
      if (stopFallbackTimer.current) clearTimeout(stopFallbackTimer.current);
      try { rec.current?.abort?.(); } catch { /* segue */ }
      try { rec.current?.stop(); } catch { /* segue */ }
      try { if (media.current && media.current.state !== 'inactive') media.current.stop(); } catch { /* segue */ }
      limparStream();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!dictationSupported) return null;

  return (
    <button
      type="button"
      onClick={() => (on ? stop() : start())}
      aria-label={on ? 'Parar de gravar' : 'Ditar por voz'}
      aria-pressed={on}
      style={{
        width: 44, height: 44, borderRadius: 99, border: 0, flexShrink: 0,
        background: on ? 'var(--accent)' : 'var(--soft)', color: on ? '#fff' : 'var(--text)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        animation: on ? 'pulse 2.4s ease-in-out infinite' : 'none',
      }}
    >
      {on
        ? <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="2" /></svg>
        : <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></svg>}
    </button>
  );
}

function alertMic() {
  toast('Libere o microfone para o Dito nos ajustes do sistema.');
}
