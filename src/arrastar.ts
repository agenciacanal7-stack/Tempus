// Arrastar com o dedo ou com o mouse (funciona no iPhone e no Mac).
// Cada lista se registra com uma chave; ao soltar, a lista de destino decide o que fazer.
export type Soltar = (id: string, antesDe: string | null) => void;
const listas = new Map<string, Soltar>();
export function registrarLista(chave: string, f: Soltar) { listas.set(chave, f); return () => { if (listas.get(chave) === f) listas.delete(chave); }; }

type Ponto = { clientX: number; clientY: number; preventDefault(): void; stopPropagation(): void };
export function iniciarArraste(e: Ponto, id: string, linha: HTMLElement) {
  e.preventDefault(); e.stopPropagation();
  const r = linha.getBoundingClientRect();
  const dx = e.clientX - r.left, dy = e.clientY - r.top;
  const fantasma = linha.cloneNode(true) as HTMLElement;
  fantasma.classList.add('arraste-fantasma');
  Object.assign(fantasma.style, { width: `${r.width}px`, left: `${r.left}px`, top: `${r.top}px` });
  document.body.appendChild(fantasma);
  linha.classList.add('arrastando');
  document.body.classList.add('modo-arraste');
  const travarRolagem = (ev: TouchEvent) => ev.preventDefault();
  window.addEventListener('touchmove', travarRolagem, { passive: false });
  let marca: HTMLElement | null = null; let lista: HTMLElement | null = null; let antes = true;
  const limpar = () => { marca?.classList.remove('marca-antes', 'marca-depois'); lista?.classList.remove('lista-sobre'); };
  const mover = (ev: { clientX: number; clientY: number }) => {
    fantasma.style.left = `${ev.clientX - dx}px`; fantasma.style.top = `${ev.clientY - dy}px`;
    const el = document.elementFromPoint(ev.clientX, ev.clientY);
    limpar();
    lista = (el?.closest('[data-lista]') as HTMLElement) || null;
    marca = (el?.closest('[data-linha]') as HTMLElement) || null;
    if (marca && (!lista || !lista.contains(marca))) marca = null;
    if (marca?.dataset.linha === id) marca = null;
    lista?.classList.add('lista-sobre');
    if (marca) { const m = marca.getBoundingClientRect(); antes = ev.clientY < m.top + m.height / 2; marca.classList.add(antes ? 'marca-antes' : 'marca-depois'); }
    // rolar a página perto das bordas
    if (ev.clientY < 70) window.scrollBy(0, -12); else if (ev.clientY > window.innerHeight - 70) window.scrollBy(0, 12);
  };
  const fim = (ev?: PointerEvent) => {
    if (ev && ev.type === 'pointerup') mover(ev);
    window.removeEventListener('pointermove', mover); window.removeEventListener('pointerup', fim); window.removeEventListener('pointercancel', cancelar); window.removeEventListener('touchmove', travarRolagem);
    fantasma.remove(); linha.classList.remove('arrastando'); document.body.classList.remove('modo-arraste');
    const chave = lista?.dataset.lista;
    let antesDe: string | null = null;
    if (marca) {
      if (antes) antesDe = marca.dataset.linha || null;
      else { let n = marca.nextElementSibling as HTMLElement | null; while (n && !n.dataset.linha) n = n.nextElementSibling as HTMLElement | null; antesDe = n?.dataset.linha || null; }
    }
    limpar();
    if (chave && listas.has(chave)) listas.get(chave)!(id, antesDe === id ? null : antesDe);
  };
  const cancelar = () => { lista = null; marca = null; fim(); };
  window.addEventListener('pointermove', mover); window.addEventListener('pointerup', fim); window.addEventListener('pointercancel', cancelar);
  mover(e);
}
