// Notificações enquanto o Dito está aberto (em qualquer aba ou janela).
// As notificações com o app fechado chegam na versão 1.1, enviadas pelo servidor.
import { isDesktop, desktopNotify } from './desktop';
import { isIOSApp, iosNotify, permissaoIOS, agendadoNoIOS } from './ios';
import { prefsLocais, type NotifPrefs } from './prefs';
import { tocarSomAviso } from './sons';
import { obterContaAtivaNotificacoes, sanitizarTextoNotificacao } from './notificacoesSeguras';
import { lerItemConta, obterUidStorageConta, salvarItemConta } from './storageConta';

const hm = () => { const d = new Date(); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
// Diz se o tipo de aviso (pelo tag) está ligado nas preferências e fora do horário de silêncio.
export function permitido(tag?: string): boolean {
  if (!tag) return true;
  const n = prefsLocais().notif;
  const regra: [RegExp, keyof NotifPrefs][] = [[/^antes-/, 'tarefa_antes'], [/^hora-/, 'tarefa_agora'], [/^remedio/, 'remedio'], [/^comida/, 'comida'], [/^agua/, 'agua'], [/^timer-|^foco$/, 'timer'], [/^hiperfoco$/, 'hiperfoco']];
  const r = regra.find(([re]) => re.test(tag));
  if (r && !n[r[1]]) return false;
  if (n.silencio && !/^remedio/.test(tag)) {
    const h = hm(), de = n.silencio_de, ate = n.silencio_ate;
    const dentro = de <= ate ? h >= de && h < ate : h >= de || h < ate;
    if (dentro) return false;
  }
  return true;
}

export async function askPermission(): Promise<NotificationPermission> {
  if (isDesktop()) return 'granted';
  if (isIOSApp()) return (await permissaoIOS()) ? 'granted' : 'denied';
  if (!('Notification' in window)) return 'denied';
  if (Notification.permission === 'granted') return 'granted';
  return Notification.requestPermission();
}

export function canNotify() { return isDesktop() || isIOSApp() || 'Notification' in window && Notification.permission === 'granted'; }

export async function notify(title: string, body: string, tag?: string) {
  if (!permitido(tag)) return;
  const tituloSeguro = sanitizarTextoNotificacao(title, 120) || 'Dito';
  const corpoSeguro = sanitizarTextoNotificacao(body, 280);
  if (isDesktop()) { desktopNotify(tituloSeguro, corpoSeguro); return; }
  tocarSomAviso(prefsLocais().notif.som);
  if (isIOSApp()) { if (!agendadoNoIOS(tag)) iosNotify(tituloSeguro, corpoSeguro); return; }
  if (!canNotify()) return;
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    if (reg) { await reg.showNotification(tituloSeguro, { body: corpoSeguro, tag, icon: '/icon-192.png' }); return; }
  } catch { /* tenta do jeito simples */ }
  try { new Notification(tituloSeguro, { body: corpoSeguro, tag, icon: '/icon-192.png' }); } catch { /* ignora */ }
}

// Guarda o que já foi avisado hoje, estritamente isolado por conta validada (sem fallback 'anon').
export function once(key: string): boolean {
  const uid = obterContaAtivaNotificacoes() || obterUidStorageConta();
  if (!uid) return false;
  const k = `tempus.avisado.${new Date().toDateString()}`;
  let seen: string[] = [];
  try {
    seen = JSON.parse(lerItemConta(k, uid) || '[]');
  } catch {
    seen = [];
  }
  if (seen.includes(key)) return false;
  seen.push(key);
  salvarItemConta(k, JSON.stringify(seen), uid);
  return true;
}
