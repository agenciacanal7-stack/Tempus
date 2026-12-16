import { useEffect, useRef, useState } from 'react';
import { toast } from './Toast';

type SRResult = ArrayLike<{ transcript: string }> & { isFinal: boolean };
type SR = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives?: number;
  start: () => void;
  stop: () => void;
  abort?: () => void;
  onresult: ((e: { results: ArrayLike<SRResult> }) => void) | null;
  onend: (() => void) | null;
  onerror: ((e: { error: string }) => void) | null;
};
const Ctor = (typeof window !== 'undefined' && (
  (window as unknown as { SpeechRecognition?: new () => SR; webkitSpeechRecognition?: new () => SR }).SpeechRecognition
  || (window as unknown as { webkitSpeechRecognition?: new () => SR }).webkitSpeechRecognition
)) || null;

const canRecord = typeof window !== 'undefined' && 'MediaRecorder' in window && !!navigator.mediaDevices?.getUserMedia;
export const dictationSupported = Boolean(Ctor) || canRecord;

export type Ditado = { text: string; audio: Blob | null; arquivo?: File | null; duracaoMs?: number };
export type StatusGravacao = { gravando: boolean; segundos: number; nivel: number; temVoz: boolean };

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
  const opts = conflitaMicrofoneComSR()
    ? ['audio/mp4', 'audio/aac', 'audio/webm;codecs=opus', 'audio/webm', 'audio/ogg']
    : ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4', 'audio/aac'];
  const MR = window.MediaRecorder as unknown as { isTypeSupported?: (m: string) => boolean };
  return opts.find((m) => MR.isTypeSupported?.(m)) || '';
}

function fallbackMime(): string {
  return conflitaMicrofoneComSR() ? 'audio/mp4' : 'audio/webm';
}

// Confere os primeiros bytes do áudio para enviar o mime_type exato ao Gemini (evita erro de container no iOS/Mac).
async function detectarMimeAudio(blob: Blob, fallback: string): Promise<string> {
  try {
    const head = new Uint8Array(await blob.slice(0, 16).arrayBuffer());
    if (head.length >= 4) {
      if (head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3) return 'audio/webm';
      if (head[0] === 0x4f && head[1] === 0x67 && head[2] === 0x67 && head[3] === 0x53) return 'audio/ogg';
      if (head[0] === 0x52 && head[1] === 0x49 && head[2] === 0x46 && head[3] === 0x46) return 'audio/wav';
      if (head[0] === 0x49 && head[1] === 0x44 && head[2] === 0x33) return 'audio/mpeg';
      if (head[0] === 0xff && (head[1] & 0xe0) === 0xe0) return 'audio/aac';
      if (head.length >= 8 && head[4] === 0x66 && head[5] === 0x74 && head[6] === 0x79 && head[7] === 0x70) return 'audio/mp4';
    }
  } catch { /* usa fallback */ }
  const limpo = (fallback || '').split(';')[0].trim();
  return limpo.startsWith('audio/') ? limpo : fallbackMime();
}

// Botão de ditado: captura áudio em alta clareza para voz (48 kbps mono + redução de ruído),
// mede o nível de voz em tempo real e mostra prévia ao vivo sem perder frases em pausas.
export function Mic({
  onText,
  onFinal,
  onRecordingChange,
  onStatus,
  autoStart = false,
  somenteTexto = false,
}: {
  onText: (t: string) => void;
  onFinal: (d: Ditado) => void;
  onRecordingChange?: (gravando: boolean) => void;
  onStatus?: (s: StatusGravacao) => void;
  autoStart?: boolean;
  somenteTexto?: boolean;
}) {
  const [on, setOn] = useState(false);
  const gravandoRef = useRef(false);
  const finalizadoRef = useRef(false);
  const rec = useRef<SR | null>(null);
  const media = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const chunks = useRef<Blob[]>([]);
  const mimeUsado = useRef('');
  const committedLines = useRef<string[]>([]);
  const currentText = useRef('');
  const temVozRef = useRef(false);
  const inicioMsRef = useRef(0);
  const timerStatusRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const restartTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stopFallbackTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const iniciou = useRef(false);

  const onTextRef = useRef(onText);
  const onFinalRef = useRef(onFinal);
  const onRecChangeRef = useRef(onRecordingChange);
  const onStatusRef = useRef(onStatus);
  onTextRef.current = onText;
  onFinalRef.current = onFinal;
  onRecChangeRef.current = onRecordingChange;
  onStatusRef.current = onStatus;

  const montarTexto = (sessaoAtual: string) => {
    const partes = [...committedLines.current];
    if (sessaoAtual.trim()) partes.push(sessaoAtual.trim());
    return partes.join('\n').trim();
  };

  const limparMidia = () => {
    if (timerStatusRef.current) { clearInterval(timerStatusRef.current); timerStatusRef.current = null; }
    analyserRef.current = null;
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  };

  const ligarAnalisador = (stream: MediaStream) => {
    try {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      const ctx = new AC();
      const src = ctx.createMediaStreamSource(stream);
      const an = ctx.createAnalyser();
      an.fftSize = 512;
      an.smoothingTimeConstant = 0.45;
      src.connect(an);
      audioCtxRef.current = ctx;
      analyserRef.current = an;
    } catch { /* navegador sem Web Audio API */ }
  };

  const lerNivel = (): number => {
    const an = analyserRef.current;
    if (!an) return 0;
    const buf = new Uint8Array(an.fftSize);
    an.getByteTimeDomainData(buf);
    let soma = 0;
    for (let i = 0; i < buf.length; i++) {
      const v = (buf[i] - 128) / 128;
      soma += v * v;
    }
    const rms = Math.sqrt(soma / buf.length);
    if (rms > 0.012) temVozRef.current = true;
    return Math.min(100, Math.round(rms * 380));
  };

  const concluir = async (descartar = false) => {
    if (finalizadoRef.current) return;
    finalizadoRef.current = true;
    gravandoRef.current = false;
    if (restartTimer.current) { clearTimeout(restartTimer.current); restartTimer.current = null; }
    if (stopFallbackTimer.current) { clearTimeout(stopFallbackTimer.current); stopFallbackTimer.current = null; }

    const duracaoMs = inicioMsRef.current ? Date.now() - inicioMsRef.current : 0;
    const tinhaAnalisador = Boolean(analyserRef.current);
    const houveSom = temVozRef.current;
    const mimeBruto = media.current?.mimeType || mimeUsado.current || fallbackMime();
    const pedacos = chunks.current;
    limparMidia();
    setOn(false);
    onRecChangeRef.current?.(false);
    onStatusRef.current?.({ gravando: false, segundos: 0, nivel: 0, temVoz: false });

    if (descartar) return;
    let audio: Blob | null = null;
    if (pedacos.length) {
      const bruto = new Blob(pedacos, { type: mimeBruto });
      if (bruto.size >= 400) {
        const mimeReal = await detectarMimeAudio(bruto, mimeBruto);
        audio = bruto.type === mimeReal ? bruto : new Blob([bruto], { type: mimeReal });
      }
    }
    const textoFinal = currentText.current.trim();
    media.current = null;
    rec.current = null;

    if (!textoFinal && !audio) {
      toast('Não captei nenhum áudio. Tente falar um pouco mais perto do microfone.');
      return;
    }
    if (tinhaAnalisador && !houveSom && !textoFinal && duracaoMs > 900) {
      toast('O microfone não captou som. Confira o microfone escolhido e tente de novo.');
      return;
    }
    onFinalRef.current({ text: textoFinal, audio, duracaoMs });
  };

  const iniciarSR = () => {
    if (!Ctor || !gravandoRef.current) return;
    const r = new Ctor();
    r.lang = 'pt-BR';
    r.interimResults = true;
    r.continuous = true;
    r.maxAlternatives = 1;
    let ultimoDaSessao = '';
    r.onresult = (e) => {
      const finais: string[] = [];
      let parcial = '';
      for (let i = 0; i < e.results.length; i++) {
        const res = e.results[i];
        const t = res[0]?.transcript?.trim();
        if (!t) continue;
        temVozRef.current = true;
        const cap = t.charAt(0).toUpperCase() + t.slice(1);
        if (res.isFinal) {
          if (finais[finais.length - 1] !== cap) finais.push(cap);
        } else {
          parcial = cap;
        }
      }
      ultimoDaSessao = (parcial ? [...finais, parcial] : finais).join('\n');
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
        if (committedLines.current[committedLines.current.length - 1] !== ultimoDaSessao.trim()) {
          committedLines.current.push(ultimoDaSessao.trim());
        }
        currentText.current = committedLines.current.join('\n');
        ultimoDaSessao = '';
      }
      // Se o usuário ainda está gravando (pausa de respiro), reinicia a prévia suavemente sem parar o áudio.
      if (gravandoRef.current) {
        restartTimer.current = setTimeout(() => {
          if (gravandoRef.current) iniciarSR();
        }, 150);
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
    temVozRef.current = false;
    inicioMsRef.current = Date.now();
    finalizadoRef.current = false;
    gravandoRef.current = true;
    onTextRef.current('');

    let iniciouAlgo = false;
    if (canRecord && !somenteTexto) {
      try {
        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            audio: {
              channelCount: 1,
              sampleRate: 48000,
              echoCancellation: true,
              noiseSuppression: true,
              autoGainControl: true,
            },
          });
        } catch {
          try {
            stream = await navigator.mediaDevices.getUserMedia({
              audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
            });
          } catch {
            stream = await navigator.mediaDevices.getUserMedia({ audio: true });
          }
        }
        if (!gravandoRef.current) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        ligarAnalisador(stream);

        const mime = pickMime();
        mimeUsado.current = mime;
        const opts: MediaRecorderOptions = { audioBitsPerSecond: 48000 };
        if (mime) opts.mimeType = mime;
        let m: MediaRecorder;
        try {
          m = new MediaRecorder(stream, opts);
        } catch {
          m = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
        }
        m.ondataavailable = (e) => {
          if (e.data && e.data.size > 0) chunks.current.push(e.data);
        };
        m.onstop = () => { concluir(false); };
        m.onerror = () => { concluir(false); };
        // No Safari/MP4, start() sem timeslice garante container MP4 íntegro; em webm/ogg, timeslice de 500ms evita perda.
        if (mime.includes('webm') || mime.includes('ogg')) m.start(500);
        else m.start();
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
      onStatusRef.current?.({ gravando: true, segundos: 0, nivel: 0, temVoz: false });
      timerStatusRef.current = setInterval(() => {
        const seg = Math.floor((Date.now() - inicioMsRef.current) / 1000);
        onStatusRef.current?.({ gravando: true, segundos: seg, nivel: lerNivel(), temVoz: temVozRef.current });
        if (seg >= 180) stop();
      }, 150);
    } else {
      gravandoRef.current = false;
      limparMidia();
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
      gravandoRef.current = false;
      finalizadoRef.current = true;
      if (restartTimer.current) clearTimeout(restartTimer.current);
      if (stopFallbackTimer.current) clearTimeout(stopFallbackTimer.current);
      try { rec.current?.abort?.(); } catch { /* segue */ }
      try { rec.current?.stop(); } catch { /* segue */ }
      try { if (media.current && media.current.state !== 'inactive') media.current.stop(); } catch { /* segue */ }
      limparMidia();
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
