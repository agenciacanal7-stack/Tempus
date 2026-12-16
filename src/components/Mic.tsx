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

const Ctor = (typeof window !== 'undefined' && (
  (window as unknown as { SpeechRecognition?: new () => SR; webkitSpeechRecognition?: new () => SR }).SpeechRecognition
  || (window as unknown as { webkitSpeechRecognition?: new () => SR }).webkitSpeechRecognition
)) || null;

const canRecord = typeof window !== 'undefined' && 'MediaRecorder' in window && !!navigator.mediaDevices?.getUserMedia;
export const dictationSupported = Boolean(Ctor) || canRecord;

// No Safari / WKWebView (iPhone e Mac Tauri), abrir SpeechRecognition junto com MediaRecorder
// faz o sistema silenciar ou corromper o áudio gravado. Nesses casos gravamos só com MediaRecorder
// (quando vamos mandar o áudio para a IA) para a transcrição ficar limpa e fiel.
const ehWebKitApple = typeof navigator !== 'undefined' && (
  /TempusIOS|TempusDesktop/i.test(navigator.userAgent)
  || (/AppleWebKit/i.test(navigator.userAgent) && !/Chrome|Chromium|Edg|OPR|Android/i.test(navigator.userAgent))
);

export type Ditado = { text: string; audio: Blob | null; arquivo?: File | null; duracaoMs?: number };

function pickMime(): string {
  const opts = ehWebKitApple
    ? ['audio/mp4', 'audio/aac', 'audio/webm;codecs=opus', 'audio/webm', 'audio/ogg']
    : ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4', 'audio/aac'];
  const MR = window.MediaRecorder as unknown as { isTypeSupported?: (m: string) => boolean };
  return opts.find((m) => MR.isTypeSupported?.(m)) || '';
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
  if (limpo.startsWith('audio/')) return limpo;
  return ehWebKitApple ? 'audio/mp4' : 'audio/webm';
}

// Botão de ditado: grava áudio limpo (para a IA transcrever com precisão) e mostra prévia/tempo ao vivo.
export function Mic({
  onText,
  onFinal,
  onStatus,
  autoStart = false,
  somenteTexto = false,
}: {
  onText: (t: string) => void;
  onFinal: (d: Ditado) => void;
  onStatus?: (s: { gravando: boolean; segundos: number }) => void;
  autoStart?: boolean;
  somenteTexto?: boolean;
}) {
  const [on, setOn] = useState(false);
  const rec = useRef<SR | null>(null);
  const media = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunks = useRef<Blob[]>([]);
  const text = useRef('');
  const mimeEscolhido = useRef('');
  const inicioMs = useRef(0);
  const finalizou = useRef(false);
  const parando = useRef(false);
  const iniciou = useRef(false);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const limparTimer = () => {
    if (timerRef.current) { clearInterval(timerRef.current); timerRef.current = null; }
  };

  const liberarMidia = () => {
    limparTimer();
    streamRef.current?.getTracks().forEach((t) => { try { t.stop(); } catch { /* ignora */ } });
    streamRef.current = null;
    media.current = null;
    rec.current = null;
  };

  const concluir = async (comAudio: boolean) => {
    if (finalizou.current) return;
    finalizou.current = true;
    setOn(false);
    onStatus?.({ gravando: false, segundos: 0 });
    const duracaoMs = inicioMs.current ? Date.now() - inicioMs.current : 0;

    let audio: Blob | null = null;
    if (comAudio && chunks.current.length) {
      const bruto = new Blob(chunks.current, { type: media.current?.mimeType || mimeEscolhido.current || '' });
      if (bruto.size >= 400) {
        const mimeReal = await detectarMimeAudio(bruto, media.current?.mimeType || mimeEscolhido.current);
        audio = bruto.type === mimeReal ? bruto : new Blob([bruto], { type: mimeReal });
      }
    }
    const falado = text.current.trim();
    liberarMidia();

    if (!falado && !audio) {
      if (duracaoMs > 300) toast('Não consegui captar o áudio. Fale perto do microfone e tente de novo.');
      return;
    }
    onFinal({ text: falado, audio, duracaoMs });
  };

  const start = async () => {
    text.current = '';
    chunks.current = [];
    finalizou.current = false;
    parando.current = false;
    inicioMs.current = Date.now();
    onText('');

    const usarAudio = canRecord && !somenteTexto;
    // Só liga SpeechRecognition junto quando NÃO conflita com MediaRecorder no WebKit Apple.
    const usarSR = Boolean(Ctor) && (!usarAudio || !ehWebKitApple);

    let gravadorAtivo = false;
    if (usarAudio) {
      try {
        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
          });
        } catch {
          stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        }
        streamRef.current = stream;
        const mime = pickMime();
        mimeEscolhido.current = mime;

        let m: MediaRecorder;
        try {
          const opts: MediaRecorderOptions = { audioBitsPerSecond: 32000 };
          if (mime) opts.mimeType = mime;
          m = new MediaRecorder(stream, opts);
        } catch {
          m = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
        }

        m.ondataavailable = (e) => { if (e.data && e.data.size > 0) chunks.current.push(e.data); };
        m.onstop = () => { concluir(true); };
        m.onerror = () => { concluir(true); };
        // No Safari/MP4, start() sem timeslice garante container MP4 íntegro; em webm/ogg, timeslice de 1s evita perda.
        if (mime.includes('webm') || mime.includes('ogg')) m.start(1000);
        else m.start();
        media.current = m;
        gravadorAtivo = true;
      } catch {
        if (!usarSR) { alertMic(); return; }
      }
    }

    let srAtivo = false;
    if (usarSR && Ctor) {
      const r = new Ctor();
      r.lang = 'pt-BR';
      r.interimResults = true;
      r.continuous = true;
      r.onresult = (e) => {
        // Evita duplicação de frases comuns no reconhecimento contínuo do navegador.
        const finais: string[] = [];
        let parcial = '';
        for (let i = 0; i < e.results.length; i++) {
          const res = e.results[i];
          const t = (res[0]?.transcript || '').trim();
          if (!t) continue;
          const cap = t.charAt(0).toUpperCase() + t.slice(1);
          if (res.isFinal) {
            if (finais[finais.length - 1] !== cap) finais.push(cap);
          } else {
            parcial = cap;
          }
        }
        const tudo = parcial ? [...finais, parcial] : finais;
        text.current = tudo.join('\n');
        onText(text.current);
      };
      r.onend = () => {
        // Se MediaRecorder está gravando, SpeechRecognition ter parado sozinho por pausa NÃO encerra o áudio!
        if (gravadorAtivo && media.current && media.current.state !== 'inactive' && !parando.current) {
          return;
        }
        if (!gravadorAtivo) concluir(false);
      };
      r.onerror = (e) => {
        if (e.error === 'not-allowed' && !gravadorAtivo) alertMic();
      };
      rec.current = r;
      try { r.start(); srAtivo = true; } catch { rec.current = null; }
    }

    if (gravadorAtivo || srAtivo) {
      setOn(true);
      onStatus?.({ gravando: true, segundos: 0 });
      timerRef.current = setInterval(() => {
        const seg = Math.floor((Date.now() - inicioMs.current) / 1000);
        onStatus?.({ gravando: true, segundos: seg });
        // Limite de segurança de 4 minutos para não estourar o limite de envio.
        if (seg >= 240) stop();
      }, 500);
    } else {
      liberarMidia();
    }
  };

  const stop = () => {
    if (parando.current) return;
    parando.current = true;
    try { rec.current?.stop(); } catch { /* já parou */ }
    if (media.current && media.current.state !== 'inactive') {
      try { media.current.stop(); } catch { concluir(true); }
    } else if (!rec.current) {
      concluir(false);
    }
  };

  // Garante que o microfone seja liberado caso o pop-up feche durante a gravação.
  useEffect(() => () => {
    finalizou.current = true;
    try { rec.current?.abort?.(); } catch { /* ignora */ }
    try { if (media.current && media.current.state !== 'inactive') media.current.stop(); } catch { /* ignora */ }
    liberarMidia();
  }, []);

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (autoStart && dictationSupported && !iniciou.current) { iniciou.current = true; start(); } }, []);
  if (!dictationSupported) return null;

  return (
    <button
      type="button"
      onClick={() => (on ? stop() : start())}
      aria-label={on ? 'Parar de gravar' : 'Ditar por voz'}
      aria-pressed={on}
      style={{
        width: 44, height: 44, borderRadius: 99, border: 0, flexShrink: 0,
        background: on ? 'var(--accent)' : 'var(--soft)',
        color: on ? '#fff' : 'var(--text)',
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
