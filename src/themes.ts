export type ThemeId = 'sereno' | 'calma' | 'noite' | 'arcade' | 'baixo';
export type Mode = 'claro' | 'escuro';

export type Palette = {
  bg: string; side: string; card: string; text: string; muted: string;
  primary: string; onP: string; accent: string; soft: string; line: string;
};

export const THEME_NAMES: Record<ThemeId, string> = {
  sereno: 'Sereno (sálvia, azul e creme)',
  calma: 'Calma natural',
  noite: 'Noite aconchegante',
  arcade: 'Arcade suave',
  baixo: 'Baixo estímulo (para dias difíceis)',
};

export const PALETTES: Record<ThemeId, Record<Mode, Palette>> = {
  sereno: {
    claro: { bg: '#F7F3EA', side: '#EEE8DA', card: '#FFFDF8', text: '#2C3430', muted: '#5E6A64', primary: '#5E8C73', onP: '#FFFFFF', accent: '#6E9BBF', soft: '#E4EEE6', line: '#DDD5C4' },
    escuro: { bg: '#1A2120', side: '#202927', card: '#27302E', text: '#EAF0EC', muted: '#A9B8B1', primary: '#9CC8AE', onP: '#132019', accent: '#9DC0DE', soft: '#2F3C38', line: '#37443F' },
  },
  calma: {
    claro: { bg: '#F6F3EC', side: '#ECE7DB', card: '#FFFFFF', text: '#2B2F2A', muted: '#5B6359', primary: '#4F7A5E', onP: '#FFFFFF', accent: '#C8664C', soft: '#E3ECE2', line: '#D9D3C5' },
    escuro: { bg: '#1B201D', side: '#222824', card: '#29302B', text: '#ECEFE9', muted: '#AEB8AC', primary: '#8DBE9C', onP: '#14201A', accent: '#EE9F86', soft: '#33403A', line: '#3A443D' },
  },
  noite: {
    claro: { bg: '#F3F1F8', side: '#E8E4F3', card: '#FFFFFF', text: '#262338', muted: '#5C5775', primary: '#6650B0', onP: '#FFFFFF', accent: '#B8643E', soft: '#ECE7F8', line: '#DCD6EA' },
    escuro: { bg: '#161928', side: '#1D2133', card: '#23283D', text: '#EDEBF5', muted: '#A9A7C2', primary: '#BBA6F2', onP: '#1B1630', accent: '#F4B393', soft: '#2E3352', line: '#343A57' },
  },
  arcade: {
    claro: { bg: '#FBF8F1', side: '#F1ECFB', card: '#FFFFFF', text: '#26233A', muted: '#5B5770', primary: '#6A4FD6', onP: '#FFFFFF', accent: '#E0A100', soft: '#EFEAFD', line: '#E2DCF2' },
    escuro: { bg: '#1D1A2D', side: '#24203A', card: '#2B2742', text: '#F3F0FF', muted: '#B6B0D2', primary: '#B6A0FF', onP: '#1D1636', accent: '#FFD66B', soft: '#3A3460', line: '#3D3760' },
  },
  baixo: {
    claro: { bg: '#F2F0EC', side: '#EAE7E1', card: '#F8F7F4', text: '#3A3A38', muted: '#6B6A66', primary: '#6F7A72', onP: '#FFFFFF', accent: '#8C8578', soft: '#E6E4DF', line: '#DAD7D0' },
    escuro: { bg: '#1E1E1D', side: '#232322', card: '#292928', text: '#D9D8D4', muted: '#9C9B96', primary: '#A3ADA5', onP: '#1E1E1D', accent: '#A8A196', soft: '#323230', line: '#383836' },
  },
};

export function applyTheme(theme: ThemeId, mode: Mode) {
  const p = (PALETTES[theme] || PALETTES.sereno)[mode];
  document.documentElement.dataset.tema = theme;
  const root = document.documentElement;
  Object.entries(p).forEach(([k, v]) => root.style.setProperty(`--${k}`, v));
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', p.bg);
}
