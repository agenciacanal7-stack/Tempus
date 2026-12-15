// Atualiza o contador (bolinha com número) no ícone do Dito no Mac, iPhone e navegador/PWA.
import { isDesktop } from './desktop';
import { isIOSApp } from './ios';

type TauriWin = { __TAURI__?: { core: { invoke: (cmd: string, args?: Record<string, unknown>) => Promise<unknown> } } };
type CapWin = { Capacitor?: { nativePromise: (p: string, m: string, o?: Record<string, unknown>) => Promise<unknown> } };

let ultimoValor = -1;

export function atualizarBadge(n: number) {
  const count = Math.max(0, Math.floor(n));
  if (count === ultimoValor) return;
  ultimoValor = count;

  if (isDesktop()) {
    const t = (window as unknown as TauriWin).__TAURI__;
    t?.core.invoke('set_badge', { count }).catch(() => {});
    return;
  }

  if (isIOSApp()) {
    const c = (window as unknown as CapWin).Capacitor;
    c?.nativePromise('ContagemAoVivo', 'badge', { count }).catch(() => {});
    return;
  }

  const nav = navigator as Navigator & {
    setAppBadge?: (c?: number) => Promise<void>;
    clearAppBadge?: () => Promise<void>;
  };
  if (count > 0 && typeof nav.setAppBadge === 'function') {
    nav.setAppBadge(count).catch(() => {});
  } else if (count === 0 && typeof nav.clearAppBadge === 'function') {
    nav.clearAppBadge().catch(() => {});
  }
}
