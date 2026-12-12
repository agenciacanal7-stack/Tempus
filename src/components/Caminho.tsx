import { Ic, comIcone } from './Ic';
// Progresso do dia como um caminho: a paisagem vai aparecendo conforme você conclui.
export function Caminho({ feitas, total }: { feitas: number; total: number }) {
  if (total === 0) return null;
  const p = Math.min(1, feitas / total);
  const W = 600, H = 90;
  const pts = [[10, 70], [110, 52], [210, 66], [310, 40], [410, 58], [510, 34], [590, 46]];
  const d = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x} ${y}`).join(' ');
  const comp = 640;
  const vis = (lim: number) => ({ opacity: p >= lim ? 1 : 0.12, transition: 'opacity 1.2s ease' });
  const [px, py] = (() => { const f = p * (pts.length - 1); const i = Math.min(pts.length - 2, Math.floor(f)); const k = f - i; return [pts[i][0] + (pts[i + 1][0] - pts[i][0]) * k, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * k]; })();
  return (
    <section className="card caminho" aria-label={`Caminho do dia: ${feitas} de ${total}`}>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" height="90" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
        <g style={vis(0.25)}><path d="M60 40l14-22 14 22z" fill="#8FB49A" /><rect x="71" y="40" width="5" height="9" fill="#9A7B5C" /></g>
        <g style={vis(0.5)}><path d="M240 30l24-26 24 26z" fill="#A9BFCF" /><path d="M262 30l18-18 18 18z" fill="#C3D3DE" /></g>
        <g style={vis(0.75)}><circle cx="440" cy="22" r="11" fill="#F2C94C" /><path d="M370 30c6-6 14-6 20 0" stroke="#8FB49A" strokeWidth="3" fill="none" /></g>
        <g style={vis(1)}><path d="M560 26l10-14 10 14z" fill="#C88B8B" /><rect x="565" y="26" width="10" height="10" fill="#E8D6B5" /></g>
        <path d={d} fill="none" stroke="var(--line)" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" strokeDasharray="2 10" />
        <path d={d} fill="none" stroke="var(--primary)" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" strokeDasharray={comp} strokeDashoffset={comp * (1 - p)} style={{ transition: 'stroke-dashoffset 1.2s ease' }} />
        <circle cx={px} cy={py} r="8" fill="var(--card)" stroke="var(--primary)" strokeWidth="3" />
      </svg>
      <div className="small muted" style={{ textAlign: 'center' }}>{p >= 1 ? comIcone('Você chegou! 🏡 Caminho do dia completo.') : p === 0 ? 'O caminho de hoje começa no primeiro passo.' : 'A paisagem vai aparecendo a cada coisa feita.'}</div>
    </section>
  );
}
