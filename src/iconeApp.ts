import { isIOSApp, trocarIconeIOS } from './ios';

export type CorIcone = 'grafite' | 'offwhite' | 'azul' | 'salvia' | 'lilas' | 'dourado';

export const CORES_ICONE: { id: CorIcone; nome: string; hex: string; ios: string | null }[] = [
  { id: 'grafite', nome: 'Grafite', hex: '#182425', ios: null },
  { id: 'offwhite', nome: 'Off-white', hex: '#F5F4EF', ios: 'DitoOffwhite' },
  { id: 'azul', nome: 'Azul', hex: '#6E8FB0', ios: 'DitoAzul' },
  { id: 'salvia', nome: 'Sálvia', hex: '#5E8C73', ios: 'DitoSalvia' },
  { id: 'lilas', nome: 'Lilás', hex: '#8C7AA8', ios: 'DitoLilas' },
  { id: 'dourado', nome: 'Dourado', hex: '#C99A3A', ios: 'DitoDourado' },
];

const CHAVE = 'tempus.iconeCor';

export function lerCorIcone(): CorIcone {
  const v = localStorage.getItem(CHAVE) as CorIcone | null;
  return v && CORES_ICONE.some((c) => c.id === v) ? v : 'grafite';
}

export function aplicarFavicon(cor: CorIcone) {
  const link = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
  if (link) link.href = `/icones/${cor}.png`;
}

export async function mudarCorIcone(cor: CorIcone): Promise<boolean> {
  localStorage.setItem(CHAVE, cor);
  aplicarFavicon(cor);
  const item = CORES_ICONE.find((c) => c.id === cor);
  if (isIOSApp() && item) return trocarIconeIOS(item.ios);
  return true;
}
