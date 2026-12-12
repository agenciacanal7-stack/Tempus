// Sons do Dito, todos gerados na hora (sem arquivos): curtos ao concluir e ambientes para o foco.

export type SomConcluir = 'gota' | 'passaro' | 'sino' | 'ding';
export type Ambiente = 'chuva' | 'cafe' | 'marrom' | 'lareira';
export const SONS_CONCLUIR: { id: SomConcluir; nome: string }[] = [
  { id: 'gota', nome: '💧 Gota' }, { id: 'passaro', nome: '🐦 Pássaro' }, { id: 'sino', nome: '🔔 Sino' }, { id: 'ding', nome: '✨ Ding' },
];
export const AMBIENTES: { id: Ambiente; nome: string }[] = [
  { id: 'chuva', nome: '🌧️ Chuva' }, { id: 'cafe', nome: '☕ Café' }, { id: 'marrom', nome: '🟤 Ruído marrom' }, { id: 'lareira', nome: '🔥 Lareira' },
];

let ctxGlobal: AudioContext | null = null;
function ctx() {
  if (!ctxGlobal || ctxGlobal.state === 'closed') ctxGlobal = new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
  if (ctxGlobal.state === 'suspended') ctxGlobal.resume();
  return ctxGlobal;
}

export function lerSom(): SomConcluir { const v = localStorage.getItem('tempus.som') as SomConcluir | null; return v && SONS_CONCLUIR.some((s) => s.id === v) ? v : 'gota'; }
export function mudarSom(s: SomConcluir) { localStorage.setItem('tempus.som', s); tocar(s); }

function env(c: AudioContext, g: GainNode, t: number, pico: number, dur: number) {
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(pico, t + 0.015);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
}

export function tocar(s: SomConcluir = lerSom()) {
  try {
    const c = ctx();
    const t = c.currentTime + 0.01;
    if (s === 'gota') {
      const o = c.createOscillator(); const g = c.createGain();
      o.type = 'sine'; o.frequency.setValueAtTime(1300, t); o.frequency.exponentialRampToValueAtTime(420, t + 0.18);
      env(c, g, t, 0.22, 0.32); o.connect(g).connect(c.destination); o.start(t); o.stop(t + 0.35);
    } else if (s === 'passaro') {
      for (let i = 0; i < 3; i++) {
        const o = c.createOscillator(); const g = c.createGain(); const st = t + i * 0.13;
        o.type = 'sine'; o.frequency.setValueAtTime(2600, st); o.frequency.exponentialRampToValueAtTime(3900, st + 0.05); o.frequency.exponentialRampToValueAtTime(2900, st + 0.09);
        env(c, g, st, 0.08, 0.11); o.connect(g).connect(c.destination); o.start(st); o.stop(st + 0.12);
      }
    } else if (s === 'sino') {
      [[523, 0.16], [1046, 0.07], [1570, 0.04], [2093, 0.02]].forEach(([f, a]) => {
        const o = c.createOscillator(); const g = c.createGain();
        o.type = 'sine'; o.frequency.value = f; env(c, g, t, a, 2.2); o.connect(g).connect(c.destination); o.start(t); o.stop(t + 2.3);
      });
    } else {
      [660, 880].forEach((f, i) => {
        const o = c.createOscillator(); const g = c.createGain(); const st = t + i * 0.12;
        o.type = 'sine'; o.frequency.value = f; env(c, g, st, 0.15, 0.5); o.connect(g).connect(c.destination); o.start(st); o.stop(st + 0.55);
      });
    }
  } catch { /* sem som */ }
}

// Ambiente contínuo para o foco e o modo ninho.
let atual: { para: () => void; tipo: Ambiente } | null = null;
export function ambienteAtual() { return atual?.tipo || null; }
export function pararAmbiente() { atual?.para(); atual = null; window.dispatchEvent(new Event('tempus-ambiente')); }
export function tocarAmbiente(tipo: Ambiente) {
  pararAmbiente();
  const c = ctx();
  const seg = 6;
  const buf = c.createBuffer(1, c.sampleRate * seg, c.sampleRate);
  const d = buf.getChannelData(0);
  let ultimo = 0;
  for (let i = 0; i < d.length; i++) {
    const w = Math.random() * 2 - 1;
    if (tipo === 'marrom' || tipo === 'lareira') { ultimo = (ultimo + 0.02 * w) / 1.02; d[i] = ultimo * 3.5; } else d[i] = w * 0.5;
  }
  if (tipo === 'lareira') for (let k = 0; k < seg * 9; k++) { const p = Math.floor(Math.random() * (d.length - 400)); for (let j = 0; j < 300; j++) d[p + j] += (Math.random() * 2 - 1) * (1 - j / 300) * 0.9; }
  const src = c.createBufferSource(); src.buffer = buf; src.loop = true;
  const filtro = c.createBiquadFilter();
  const g = c.createGain();
  if (tipo === 'chuva') { filtro.type = 'highpass'; filtro.frequency.value = 900; g.gain.value = 0.22; }
  else if (tipo === 'cafe') { filtro.type = 'bandpass'; filtro.frequency.value = 500; filtro.Q.value = 0.6; g.gain.value = 0.5; }
  else if (tipo === 'lareira') { filtro.type = 'lowpass'; filtro.frequency.value = 2500; g.gain.value = 0.35; }
  else { filtro.type = 'lowpass'; filtro.frequency.value = 1200; g.gain.value = 0.4; }
  src.connect(filtro).connect(g).connect(c.destination);
  src.start();
  // Café: um murmúrio que sobe e desce devagar.
  let lfo: OscillatorNode | null = null;
  if (tipo === 'cafe') { lfo = c.createOscillator(); const lg = c.createGain(); lfo.frequency.value = 0.15; lg.gain.value = 0.15; lfo.connect(lg).connect(g.gain); lfo.start(); }
  atual = { tipo, para: () => { try { src.stop(); lfo?.stop(); } catch { /* já parou */ } } };
  window.dispatchEvent(new Event('tempus-ambiente'));
}

// Sons exclusivos de notificação (Dito Sounds 01..04).
const MAPA_SOM_AVISO: Record<string, string> = {
  'dito-01': '/sons/dito-01.mp3',
  'dito-02': '/sons/dito-02.mp3',
  'dito-03': '/sons/dito-03.mp3',
  'dito-04': '/sons/dito-04.mp3',
};
let audioAviso: HTMLAudioElement | null = null;
export function tocarSomAviso(id: string) {
  if (!id || id === 'nenhum') return;
  const src = MAPA_SOM_AVISO[id] || MAPA_SOM_AVISO['dito-01'];
  try {
    if (audioAviso) { audioAviso.pause(); audioAviso.currentTime = 0; }
    audioAviso = new Audio(src);
    audioAviso.play().catch(() => {});
  } catch { /* sem som */ }
}

