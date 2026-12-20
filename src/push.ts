import { supabase } from './supabase';
import { askPermission } from './notify';
import { estaOffline } from './offline';
import { lerItemConta, removerItemConta, salvarItemConta } from './storageConta';
import {
  limparRotacaoPushObrigatoria,
  precisaRotacionarPush,
  registrarDispositivoNoServidor,
} from './notificacoesSeguras';

const VAPID = import.meta.env.VITE_VAPID_PUBLIC_KEY as string | undefined;

function key(b64: string) {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

export const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && Boolean(VAPID);

export async function pushActive(): Promise<boolean> {
  if (!pushSupported()) return false;
  const reg = await navigator.serviceWorker.getRegistration();
  return Boolean(await reg?.pushManager.getSubscription()) && pushOn();
}

async function obterOuRotacionarSub(reg: ServiceWorkerRegistration, forcarRotacao: boolean): Promise<PushSubscription> {
  let sub = await reg.pushManager.getSubscription();
  if (sub && forcarRotacao) {
    await sub.unsubscribe().catch(() => {});
    sub = null;
  }
  if (!sub) {
    sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: key(VAPID as string),
    });
  }
  return sub;
}

let enablePushEmCurso: Promise<string> | null = null;

// Liga as notificações deste aparelho com registro autenticado no servidor, rotação segura em A→B
// e proteção contra concorrência, colisão de endpoint e modo offline.
export async function enablePush(): Promise<string> {
  if (enablePushEmCurso) return enablePushEmCurso;

  enablePushEmCurso = (async () => {
    const p = await askPermission();
    if (p !== 'granted') {
      removerItemConta('tempus.push');
      return 'O navegador bloqueou as notificações. Libere nos ajustes do sistema e tente de novo.';
    }
    if (!pushSupported()) {
      removerItemConta('tempus.push');
      return 'Neste navegador, os avisos chegam só com o Dito aberto.';
    }
    if (estaOffline()) {
      removerItemConta('tempus.push');
      return 'Sem internet. Conecte-se para ativar as notificações com segurança.';
    }

    const { data: sessaoData } = await supabase.auth.getSession();
    const accessToken = sessaoData.session?.access_token || '';
    const uid = sessaoData.session?.user?.id || '';
    if (!accessToken || !uid) {
      removerItemConta('tempus.push');
      return 'Entre novamente no Dito para ativar as notificações.';
    }

    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/Sao_Paulo';
    const reg = await navigator.serviceWorker.ready;
    const forcar = precisaRotacionarPush();

    let sub: PushSubscription;
    try {
      sub = await obterOuRotacionarSub(reg, forcar);
    } catch {
      removerItemConta('tempus.push');
      return 'Não consegui criar uma nova inscrição segura de notificações neste navegador.';
    }

    const registrar = async (alvo: PushSubscription) => {
      const j = alvo.toJSON();
      return registrarDispositivoNoServidor(
        { endpoint: j.endpoint || '', p256dh: j.keys?.p256dh || '', auth: j.keys?.auth || '', tz },
        accessToken,
      );
    };

    let res = await registrar(sub);
    // Se o endpoint ainda estava vinculado a outra conta (ex.: logout offline anterior), rotaciona e tenta 1x.
    if (!res.ok && res.code === 'ENDPOINT_COLLISION') {
      try {
        sub = await obterOuRotacionarSub(reg, true);
        res = await registrar(sub);
      } catch {
        removerItemConta('tempus.push');
        return 'Não foi possível renovar a inscrição deste aparelho. Tente novamente.';
      }
    }

    if (!res.ok) {
      removerItemConta('tempus.push');
      return res.erro || 'Não consegui ativar as notificações com segurança agora. Tente novamente ao reconectar.';
    }

    limparRotacaoPushObrigatoria();
    salvarItemConta('tempus.push', '1', uid);
    return 'ok';
  })().finally(() => {
    enablePushEmCurso = null;
  });

  return enablePushEmCurso;
}

// Desinscreve o PushManager local no navegador/PWA e devolve o endpoint para remoção segura no servidor.
export async function desinscreverWebPushLocal(): Promise<string | null> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return null;
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    const sub = await reg?.pushManager?.getSubscription();
    if (!sub) return null;
    const ep = sub.endpoint || null;
    await sub.unsubscribe().catch(() => {});
    return ep;
  } catch {
    return null;
  }
}

export async function fecharNotificacoesWebAbertas(): Promise<void> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    const abertas = await reg?.getNotifications?.();
    if (abertas) abertas.forEach((n) => n.close());
  } catch {
    // Sem Service Worker ativo.
  }
}

export async function testPush(): Promise<string> {
  const { data } = await supabase.auth.getSession();
  const r = await fetch('/api/push-test', { method: 'POST', headers: { Authorization: `Bearer ${data.session?.access_token}` } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) return j.erro || 'O servidor não respondeu.';
  return j.enviados ? `Enviado para ${j.enviados} aparelho(s).` : 'Nenhum aparelho inscrito ainda.';
}

export const pushOn = () => lerItemConta('tempus.push') === '1';
