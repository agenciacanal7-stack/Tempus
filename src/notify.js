// Notificações enquanto o Tempus está aberto (em qualquer aba ou janela).
// As notificações com o app fechado chegam na versão 1.1, enviadas pelo servidor.
import { isDesktop, desktopNotify } from './desktop';
export async function askPermission() {
    if (isDesktop())
        return 'granted';
    if (!('Notification' in window))
        return 'denied';
    if (Notification.permission === 'granted')
        return 'granted';
    return Notification.requestPermission();
}
export function canNotify() { return isDesktop() || 'Notification' in window && Notification.permission === 'granted'; }
export async function notify(title, body, tag) {
    if (isDesktop()) {
        desktopNotify(title, body);
        return;
    }
    if (!canNotify())
        return;
    try {
        const reg = await navigator.serviceWorker?.getRegistration();
        if (reg) {
            await reg.showNotification(title, { body, tag, icon: '/icon-192.png' });
            return;
        }
    }
    catch { /* tenta do jeito simples */ }
    try {
        new Notification(title, { body, tag, icon: '/icon-192.png' });
    }
    catch { /* ignora */ }
}
// Guarda o que já foi avisado hoje, para não repetir.
export function once(key) {
    const k = `tempus.avisado.${new Date().toDateString()}`;
    const seen = JSON.parse(localStorage.getItem(k) || '[]');
    if (seen.includes(key))
        return false;
    seen.push(key);
    localStorage.setItem(k, JSON.stringify(seen));
    return true;
}
