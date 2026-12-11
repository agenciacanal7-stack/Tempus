export type ThemeId = 'calma' | 'noite' | 'arcade';
export type Mode = 'claro' | 'escuro';

export type Palette = {
  bg: string; side: string; card: string; text: string; muted: string;
  primary: string; onP: string; accent: string; soft: string; line: string;
};

export const THEME_NAMES: Record<ThemeId, string> = {
  calma: 'Calma natural',
  noite: 'Noite aconchegante',
  arcade: 'Arcade suave',
};

export const PALETTES: Record<ThemeId, Record<Mode, Palette>> = {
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
};

export function applyTheme(theme: ThemeId, mode: Mode) {
  const p = PALETTES[theme][mode];
  const root = document.documentElement;
  Object.entries(p).forEach(([k, v]) => root.style.setProperty(`--${k}`, v));
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', p.bg);
}
