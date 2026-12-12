import { useEffect, useRef, useState } from 'react';
import { useTempus } from '../store';

// Puxar para atualizar: no iPhone, puxe a tela para baixo com o dedo quando ela já estiver no topo;
// no Mac, role para cima com dois dedos no trackpad mais um pouco depois de chegar ao topo.
// Não liga durante o arraste de tarefas (src/arrastar.ts), nem com janela, menu ou campo de texto aberto.
const LIMITE = 72; // quanto puxar (px) para atualizar
const MAX = 110;

type Fase = 'parado' | 'puxando' | 'atualizando' | 'pronto';

function bloqueado(alvo: EventTarget | null) {
  if (document.body.classList.contains('modo-arraste')) return true;
  if (document.querySelector('.overlay, [role="dialog"]')) return true;
  const el = alvo as HTMLElement | null;
  if (!el?.closest) return true;
  if (!el.closest('.main')) return true;
  if (el.closest('input, textarea, select, [contenteditable="true"], .alca, [data-sem-puxar]')) return true;
  // dentro de algo que rola sozinho e não está no topo (ex.: uma lista com rolagem própria)
  for (let n: HTMLElement | null = el; n && !n.classList.contains('main'); n = n.parentElement) {
    if (n.scrollTop > 0 && n.scrollHeight > n.clientHeight) return true;
  }
  return false;
}

const noTopo = () => (window.scrollY || document.documentElement.scrollTop) <= 0;

export function PuxarAtualizar() {
  const { recarregar } = useTempus();
  const [dist, setDist] = useState(0);
  const [fase, setFase] = useState<Fase>('parado');
  const faseRef = useRef<Fase>('parado');
  const distRef = useRef(0);
  const rec = useRef(recarregar);
  rec.current = recarregar;

  useEffect(() => {
    const mudar = (f: Fase) => { faseRef.current = f; setFase(f); };
    const mover = (d: number) => { distRef.current = d; setDist(d); };

    const atualizar = async () => {
      mudar('atualizando'); mover(LIMITE * 0.75);
      const inicio = Date.now();
      try { await Promise.race([rec.current(), new Promise((r) => setTimeout(r, 12000))]); } catch { /* segue */ }
      const falta = 600 - (Date.now() - inicio);
      if (falta > 0) await new Promise((r) => setTimeout(r, falta));
      mudar('pronto');
      setTimeout(() => { mover(0); mudar('parado'); }, 700);
    };
    const soltar = () => {
      if (faseRef.current !== 'puxando') return;
      if (distRef.current >= LIMITE) atualizar();
      else { mover(0); mudar('parado'); }
    };
    // resistência: quanto mais puxa, mais pesado fica
    const amortecer = (bruto: number) => Math.min(MAX, bruto < 0 ? 0 : bruto * 0.5);

    // ---- toque (iPhone) ----
    let y0: number | null = null; let x0 = 0; let decidido = false;
    const tStart = (e: TouchEvent) => {
      y0 = null; decidido = false;
      if (e.touches.length !== 1 || faseRef.current !== 'parado' || !noTopo() || bloqueado(e.target)) return;
      y0 = e.touches[0].clientY; x0 = e.touches[0].clientX;
    };
    const tMove = (e: TouchEvent) => {
      if (y0 === null || document.body.classList.contains('modo-arraste')) { if (faseRef.current === 'puxando') { mover(0); mudar('parado'); } y0 = null; return; }
      const dy = e.touches[0].clientY - y0, dx = e.touches[0].clientX - x0;
      if (!decidido) {
        if (Math.abs(dy) < 8 && Math.abs(dx) < 8) return;
        decidido = true;
        if (dy <= 0 || Math.abs(dx) > Math.abs(dy) || !noTopo()) { y0 = null; return; }
        mudar('puxando');
      }
      if (faseRef.current !== 'puxando') return;
      if (e.cancelable) e.preventDefault(); // segura o "elástico" da página enquanto puxa
      mover(amortecer(dy - 8));
    };
    const tEnd = () => { y0 = null; soltar(); };

    // ---- trackpad (Mac) ----
    // Só conta um gesto que COMEÇOU com a tela já no topo, para a inércia de uma rolagem longa não disparar.
    let ultimo = 0; let comecouNoTopo = false; let acumulado = 0; let timer: number | undefined;
    const roda = (e: WheelEvent) => {
      if (e.ctrlKey || e.deltaMode !== 0) return; // pinça/zoom ou mouse de "dentes"
      const agora = Date.now();
      if (agora - ultimo > 220) { comecouNoTopo = noTopo() && faseRef.current === 'parado' && !bloqueado(e.target); acumulado = 0; }
      ultimo = agora;
      if (!comecouNoTopo || faseRef.current === 'atualizando' || faseRef.current === 'pronto') return;
      if (!noTopo()) { comecouNoTopo = false; if (faseRef.current === 'puxando') { mover(0); mudar('parado'); } return; }
      acumulado = Math.max(0, acumulado - e.deltaY);
      if (acumulado > 6) { if (faseRef.current !== 'puxando') mudar('puxando'); mover(amortecer(acumulado * 0.9)); }
      window.clearTimeout(timer);
      timer = window.setTimeout(() => { comecouNoTopo = false; acumulado = 0; soltar(); }, 180);
    };

    window.addEventListener('touchstart', tStart, { passive: true });
    window.addEventListener('touchmove', tMove, { passive: false });
    window.addEventListener('touchend', tEnd);
    window.addEventListener('touchcancel', tEnd);
    window.addEventListener('wheel', roda, { passive: true });
    return () => {
      window.removeEventListener('touchstart', tStart);
      window.removeEventListener('touchmove', tMove);
      window.removeEventListener('touchend', tEnd);
      window.removeEventListener('touchcancel', tEnd);
      window.removeEventListener('wheel', roda);
      window.clearTimeout(timer);
    };
  }, []);

  if (fase === 'parado' && dist === 0) return null;
  const pronto = dist >= LIMITE;
  const texto = fase === 'atualizando' ? 'Atualizando' : fase === 'pronto' ? 'Atualizado' : pronto ? 'Solte para atualizar' : 'Puxe para atualizar';
  return (
    <div className={`puxar puxar-${fase}`} style={{ transform: `translate(-50%, ${dist - 52}px)`, opacity: Math.min(1, dist / 40) }} role="status" aria-live="polite">
      <span className={`puxar-bola ${pronto ? 'cheia' : ''}`}>
        {fase === 'pronto' ? '✓' : fase === 'atualizando' ? '' : '↓'}
      </span>
      <span className="puxar-texto">{texto}</span>
    </div>
  );
}
