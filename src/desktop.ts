// Ponte com o app de desktop (Tauri). No navegador comum, nada disso roda.
import type { Task } from './store';

type TauriWin = { __TAURI__?: { core: { invoke: (cmd: string, args?: Record<string, unknown>) => Promise<unknown> }; event: { listen: (ev: string, cb: (e: { payload: unknown }) => void) => Promise<() => void> } } };
const T = () => (window as unknown as TauriWin).__TAURI__;

export const isDesktop = () => !!T();

export function desktopNotify(title: string, body: string) {
  T()?.core.invoke('plugin:notification|notify', { options: { title, body } }).catch(() => {});
}

let last = '';
export function setTray(title: string, tooltip: string) {
  const t = T();
  if (!t) return;
  const key = title + '|' + tooltip;
  if (key === last) return;
  last = key;
  t.core.invoke('set_tray', { title, tooltip }).catch(() => {});
}

type Timer = { taskId: string | null; length: number; endAt: number | null; leftMs: number };

const mmss = (ms: number) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
const short = (s: string, n = 22) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

// Calcula o texto da barra de menus: timer do foco ou a próxima tarefa de hoje.
export function trayText(tasks: Task[], next: Task | null): { title: string; tooltip: string } {
  let timer: Timer | null = null;
  try { timer = JSON.parse(localStorage.getItem('tempus.foco') || 'null'); } catch { timer = null; }
  if (timer && timer.endAt) {
    const left = timer.endAt - Date.now();
    const task = tasks.find((x) => x.id === timer?.taskId);
    if (left <= 0) return { title: ' Tempo! ✓', tooltip: 'Foco terminado. Que tal uma pausa boa?' };
    return { title: ` ${mmss(left)}${task ? ' · ' + short(task.title, 18) : ''}`, tooltip: task ? `Focando: ${task.title}` : 'Focando' };
  }
  if (timer && timer.leftMs && timer.length && timer.leftMs < timer.length * 60000) {
    return { title: ` ⏸ ${mmss(timer.leftMs)}`, tooltip: 'Foco pausado' };
  }
  if (next) return { title: ` ${short(next.title)}`, tooltip: `Próxima: ${next.title}` };
  return { title: '', tooltip: 'Tempus' };
}

// Ações do menu do ícone (Abrir, Foco, Nova tarefa).
export function onTrayAction(cb: (action: string) => void) {
  const t = T();
  if (!t) return () => {};
  let off: (() => void) | null = null;
  t.event.listen('tray-action', (e) => cb(String(e.payload))).then((f) => { off = f; });
  return () => { if (off) off(); };
}
