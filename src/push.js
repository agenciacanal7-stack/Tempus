import { supabase } from './supabase';
import { askPermission } from './notify';
const VAPID = import.meta.env.VITE_VAPID_PUBLIC_KEY;
function key(b64) {
    const pad = '='.repeat((4 - (b64.length % 4)) % 4);
    const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
    return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}
export const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && Boolean(VAPID);
export async function pushActive() {
    if (!pushSupported())
        return false;
    const reg = await navigator.serviceWorker.getRegistration();
    return Boolean(await reg?.pushManager.getSubscription());
}
// Liga as notificações deste aparelho, inclusive com o app fechado.
export async function enablePush() {
    const p = await askPermission();
    if (p !== 'granted')
        return 'O navegador bloqueou as notificações. Libere nos ajustes do sistema e tente de novo.';
    if (!pushSupported()) {
        localStorage.removeItem('tempus.push');
        return 'Neste navegador, os avisos chegam só com o Tempus aberto.';
    }
    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (!sub)
        sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key(VAPID) });
    const j = sub.toJSON();
    const { error } = await supabase.from('push_subscriptions').upsert({
        endpoint: j.endpoint, p256dh: j.keys?.p256dh, auth: j.keys?.auth, tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
    }, { onConflict: 'endpoint' });
    if (error)
        return `Não consegui salvar: ${error.message}`;
    localStorage.setItem('tempus.push', '1');
    return 'ok';
}
export async function testPush() {
    const { data } = await supabase.auth.getSession();
    const r = await fetch('/api/push-test', { method: 'POST', headers: { Authorization: `Bearer ${data.session?.access_token}` } });
    const j = await r.json().catch(() => ({}));
    if (!r.ok)
        return j.erro || 'O servidor não respondeu.';
    return j.enviados ? `Enviado para ${j.enviados} aparelho(s).` : 'Nenhum aparelho inscrito ainda.';
}
export const pushOn = () => localStorage.getItem('tempus.push') === '1';
