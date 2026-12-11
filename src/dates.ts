// Datas no fuso do aparelho, no formato AAAA-MM-DD.
export function ymd(d: Date = new Date()): string {
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

export function addDays(base: Date, n: number): Date {
  const d = new Date(base);
  d.setDate(d.getDate() + n);
  return d;
}

export const today = () => ymd();
export const tomorrow = () => ymd(addDays(new Date(), 1));

const WEEKDAYS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

export function longDate(d: Date = new Date()): string {
  const w = WEEKDAYS[d.getDay()];
  return `${w.charAt(0).toUpperCase() + w.slice(1)}, ${d.getDate()} de ${MONTHS[d.getMonth()]}`;
}

export function shortDate(s: string): string {
  if (s === today()) return 'Hoje';
  if (s === tomorrow()) return 'Amanhã';
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return `${WEEKDAYS[dt.getDay()].slice(0, 3)}, ${d}/${m}`;
}

export function greeting(): string {
  const h = new Date().getHours();
  if (h < 12) return 'Bom dia';
  if (h < 18) return 'Boa tarde';
  return 'Boa noite';
}

export function minutesUntil(date: string, time: string): number {
  const [y, m, d] = date.split('-').map(Number);
  const [hh, mm] = time.split(':').map(Number);
  return Math.round((new Date(y, m - 1, d, hh, mm).getTime() - Date.now()) / 60000);
}

export function fmtDuration(min: number): string {
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const r = min % 60;
  return r ? `${h}h${String(r).padStart(2, '0')}` : `${h}h`;
}
