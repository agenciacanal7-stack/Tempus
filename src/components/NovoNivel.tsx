import { useEffect, useRef, useState } from 'react';
import { levelInfo, useTempus } from '../store';
import { Ic } from './Ic';
import { textoAntes } from '../bonusAntes';

// Musiquinha de fliperama (onda quadrada), feita pelo navegador. Curta: ~1 s.
function fanfarra() {
  try {
    const c = new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
    const notas: [number, number, number][] = [[523, 0, 0.09], [659, 0.09, 0.09], [784, 0.18, 0.09], [1047, 0.27, 0.12], [784, 0.42, 0.08], [1047, 0.5, 0.45]];
    notas.forEach(([f, t0, d]) => {
      const o = c.createOscillator(); const g = c.createGain(); const t = c.currentTime + 0.02 + t0;
      o.type = 'square'; o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.06, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
      o.connect(g).connect(c.destination); o.start(t); o.stop(t + d + 0.02);
    });
    setTimeout(() => c.close().catch(() => {}), 1500);
  } catch { /* sem som */ }
}

function moedinha() {
  try {
    const c = new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
    [[988, 0, 0.07], [1319, 0.07, 0.22]].forEach(([f, t0, d]) => {
      const o = c.createOscillator(); const g = c.createGain(); const t = c.currentTime + 0.02 + t0;
      o.type = 'square'; o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.045, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
      o.connect(g).connect(c.destination); o.start(t); o.stop(t + d + 0.02);
    });
    setTimeout(() => c.close().catch(() => {}), 800);
  } catch { /* sem som */ }
}

const CORES = ['#FFD166', '#9BE7B4', '#7FC8F8', '#F78C6B', '#C9A7FF'];

/** Tela de "Novo nível!": aparece por cima de tudo, fecha com um toque, Esc ou sozinha em 6 s. */
export function NovoNivel() {
  const { settings, name, xp } = useTempus();
  const [festa, setFesta] = useState<{ de: number; para: number; n: number } | null>(null);
  const [antes, setAntes] = useState<{ pontos: number; antes: number; n: number } | null>(null);
  const botao = useRef<HTMLButtonElement>(null);
  const somOn = useRef(settings.sounds); somOn.current = settings.sounds;

  useEffect(() => {
    const nivel = (e: Event) => {
      const d = (e as CustomEvent).detail as { de: number; para: number };
      setAntes(null);
      setFesta({ ...d, n: Date.now() });
      if (somOn.current) fanfarra();
    };
    const bonus = (e: Event) => {
      const d = (e as CustomEvent).detail as { pontos: number; antes: number };
      setAntes({ ...d, n: Date.now() });
      if (somOn.current) setTimeout(moedinha, 250);
    };
    window.addEventListener('tempus-nivel', nivel);
    window.addEventListener('tempus-antes', bonus);
    return () => { window.removeEventListener('tempus-nivel', nivel); window.removeEventListener('tempus-antes', bonus); };
  }, []);

  useEffect(() => {
    if (!festa) return;
    botao.current?.focus();
    const fechar = (e: KeyboardEvent) => { if (e.key === 'Escape' || e.key === 'Enter') setFesta(null); };
    window.addEventListener('keydown', fechar);
    const id = setTimeout(() => setFesta(null), 6000);
    return () => { window.removeEventListener('keydown', fechar); clearTimeout(id); };
  }, [festa]);

  useEffect(() => {
    if (!antes) return;
    const id = setTimeout(() => setAntes(null), 3200);
    return () => clearTimeout(id);
  }, [antes]);

  const prox = levelInfo(xp);
  const primeiro = (name || '').trim().split(/\s+/)[0];

  return (
    <>
      {antes && !festa && (
        <div key={antes.n} className="antes-chip" role="status">
          <Ic e="⚡" cor="#FFD166" />
          <span className="pixel">ANTES DO PRAZO!</span>
          <b>+{antes.pontos} XP</b>
          <small>{textoAntes(antes.antes)} antes</small>
        </div>
      )}
      {festa && (
        <div key={festa.n} className="nivel-fundo" onClick={() => setFesta(null)} role="dialog" aria-modal="true" aria-label={`Novo nível: ${festa.para}`}>
          <div className="nivel-faiscas" aria-hidden="true">
            {Array.from({ length: 36 }, (_, i) => {
              const ang = (i / 36) * Math.PI * 2; const r = 180 + (i % 4) * 70;
              return <i key={i} style={{ background: CORES[i % CORES.length], ['--dx' as string]: `${Math.cos(ang) * r}px`, ['--dy' as string]: `${Math.sin(ang) * r}px`, animationDelay: `${(i % 6) * 40}ms` }} />;
            })}
          </div>
          <div className="nivel-card" onClick={(e) => e.stopPropagation()}>
            <div className="nivel-estrelas" aria-hidden="true"><Ic e="⭐" cor="#FFD166" /><Ic e="🏆" cor="#FFD166" /><Ic e="⭐" cor="#FFD166" /></div>
            <div className="pixel nivel-titulo">LEVEL UP!</div>
            <div className="nivel-lv">
              <span className="pixel nivel-de">LV {festa.de}</span>
              <span className="pixel nivel-seta" aria-hidden="true">▶</span>
              <span className="pixel nivel-para">LV {festa.para}</span>
            </div>
            <p className="nivel-frase">Parabéns{primeiro ? `, ${primeiro}` : ''}! A gente atingiu um novo nível.</p>
            <div className="nivel-barra" aria-hidden="true"><i /></div>
            <div className="nivel-prox">Próximo: LV {prox.level + 1} em {prox.need - prox.inLevel} XP</div>
            <button ref={botao} type="button" className="btn big primary principal nivel-ok" onClick={() => setFesta(null)}>Bora continuar</button>
          </div>
        </div>
      )}
    </>
  );
}
