// Cliente frontend da integração Google Agenda.
// Nenhuma credencial privada (refresh_token ou access_token) trafega ou é armazenada no cliente.
import { supabase } from './supabase';
import type { Task } from './store';
import { isIOSApp } from './ios';
import { isDesktop } from './desktop';

export type GEvent = { id: string; title: string; date: string; endDate?: string | null; time: string | null; end: string | null; calendar: string };

export type StatusConexaoGoogle = {
  connected: boolean;
  email: string | null;
  calendarId: string | null;
  needsReconnect: boolean;
};

export type ResultadoConexaoGoogle = 'renovado' | 'conectado' | 'cancelado' | 'redirecionado';

const tz = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/Sao_Paulo';
const CHAVE_HASH_RETORNO = 'dito.google.retorno_hash';
const MSG_OAUTH_TIPO = 'dito-google-oauth';
const NOME_POPUP_OAUTH = 'dito_google_oauth';

let conexaoEmAndamento: Promise<ResultadoConexaoGoogle> | null = null;

function ehAppNativoOuStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  if (isIOSApp() || isDesktop()) return true;
  const cap = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
  if (cap?.isNativePlatform?.()) return true;
  const standalone = window.matchMedia?.('(display-mode: standalone)').matches
    || (navigator as unknown as { standalone?: boolean }).standalone === true;
  return standalone;
}

/**
 * Executa antes da montagem do app quando a janela atual é o popup de retorno do OAuth.
 * Suporta COOP do Google (quando window.opener é zerado) usando window.name + BroadcastChannel.
 */
export function tratarRetornoPopupGoogle(): boolean {
  if (typeof window === 'undefined') return false;
  if (!window.location.search.includes('google=')) return false;
  const temOpener = Boolean(window.opener && window.opener !== window);
  const ehNomePopup = window.name === NOME_POPUP_OAUTH;
  if (!temOpener && !ehNomePopup) return false;
  try {
    const params = new URLSearchParams(window.location.search);
    const status = params.get('google') || 'erro';
    if (temOpener) {
      try {
        window.opener.postMessage({ type: MSG_OAUTH_TIPO, status }, window.location.origin);
      } catch { /* fallback abaixo */ }
    }
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        const ch = new BroadcastChannel(MSG_OAUTH_TIPO);
        ch.postMessage({ type: MSG_OAUTH_TIPO, status });
        ch.close();
      } catch { /* ignora */ }
    }
    window.close();
    return true;
  } catch {
    return false;
  }
}

export function lerHashRetornoGoogle(): string {
  try {
    const h = sessionStorage.getItem(CHAVE_HASH_RETORNO) || '';
    sessionStorage.removeItem(CHAVE_HASH_RETORNO);
    if (h && h.startsWith('#')) return h;
  } catch { /* ignora */ }
  return '#ajustes/agenda';
}

export type ErroGoogleBackend = Error & {
  code?: string;
  needsReconnect?: boolean;
  needsCalendarConfirm?: boolean;
};

async function chamarGoogleBackend<T>(body: Record<string, unknown>): Promise<T> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error('Sessão expirada. Entre novamente.');
  const r = await fetch('/api/google-token', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  const j = (await r.json().catch(() => ({}))) as {
    erro?: string;
    code?: string;
    needsReconnect?: boolean;
    needsCalendarConfirm?: boolean;
  } & T;
  if (!r.ok) {
    const err = new Error(j.erro || 'Não foi possível comunicar com o Google Agenda.') as ErroGoogleBackend;
    err.code = j.code;
    err.needsReconnect = Boolean(j.needsReconnect);
    err.needsCalendarConfirm = Boolean(j.needsCalendarConfirm);
    throw err;
  }
  return j;
}

function aguardarPopupOAuth(popup: Window): Promise<string> {
  return new Promise((resolve) => {
    let concluido = false;
    let canal: BroadcastChannel | null = null;
    const finalizar = (status: string) => {
      if (concluido) return;
      concluido = true;
      window.removeEventListener('message', onMsg);
      try { canal?.close(); } catch { /* ignora */ }
      clearInterval(timerFechado);
      clearTimeout(timerLimite);
      resolve(status);
    };
    const onMsg = (ev: MessageEvent) => {
      if (ev.origin !== window.location.origin) return;
      const d = ev.data as { type?: string; status?: string } | null;
      if (d?.type === MSG_OAUTH_TIPO && typeof d.status === 'string') {
        finalizar(d.status);
      }
    };
    window.addEventListener('message', onMsg);
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        canal = new BroadcastChannel(MSG_OAUTH_TIPO);
        canal.onmessage = (ev) => {
          const d = ev.data as { type?: string; status?: string } | null;
          if (d?.type === MSG_OAUTH_TIPO && typeof d.status === 'string') {
            finalizar(d.status);
          }
        };
      } catch { /* ignora */ }
    }
    const timerFechado = setInterval(() => {
      try {
        if (popup.closed) finalizar('cancelado');
      } catch {
        // Ignora erro cross-origin enquanto está em accounts.google.com
      }
    }, 600);
    const timerLimite = setTimeout(() => finalizar('timeout'), 5 * 60 * 1000);
  });
}

export async function connectGoogle(opcoes?: { forcarConsentimento?: boolean }): Promise<ResultadoConexaoGoogle> {
  if (conexaoEmAndamento) return conexaoEmAndamento;
  conexaoEmAndamento = (async (): Promise<ResultadoConexaoGoogle> => {
    // 1. Tenta renovação automática silenciosa no servidor antes de pedir novo consentimento.
    if (!opcoes?.forcarConsentimento) {
      try {
        const renov = await chamarGoogleBackend<{ ok: boolean; needsReconnect?: boolean }>({
          acao: 'renovar_ou_verificar',
        });
        if (renov.ok) {
          window.dispatchEvent(new Event('tempus-google'));
          return 'renovado';
        }
      } catch {
        // Segue para iniciar novo consentimento se a renovação silenciosa não estiver disponível.
      }
    }

    // 2. Inicia fluxo OAuth seguro no servidor (PKCE + state de uso único).
    const { authUrl } = await chamarGoogleBackend<{ authUrl: string }>({
      acao: 'iniciar_oauth',
      origin: window.location.origin,
      reconectar: true,
    });
    if (!authUrl) throw new Error('Não foi possível iniciar a conexão com o Google Agenda.');

    // 3. Web e Desktop: abre popup centralizado para evitar reinício ou perda de estado do app.
    if (!ehAppNativoOuStandalone()) {
      const w = 520;
      const h = 680;
      const left = Math.max(0, Math.round(window.screenX + (window.outerWidth - w) / 2));
      const top = Math.max(0, Math.round(window.screenY + (window.outerHeight - h) / 2));
      const popup = window.open(
        authUrl,
        'dito_google_oauth',
        `width=${w},height=${h},left=${left},top=${top},menubar=no,toolbar=no,status=no,resizable=yes,scrollbars=yes`
      );
      if (popup) {
        const status = await aguardarPopupOAuth(popup);
        if (status === 'ok' || status === '1') {
          window.dispatchEvent(new Event('tempus-google'));
          return 'conectado';
        }
        if (status === 'cancelado') return 'cancelado';
        if (status === 'escopo_parcial') {
          throw new Error('Faltou autorizar todas as permissões do Google Agenda. Conecte novamente e confirme os 3 acessos.');
        }
        if (status === 'sem_refresh') {
          throw new Error('O Google não liberou uma nova permissão permanente. Tente reconectar e confirme o acesso.');
        }
        if (status === 'bloqueado') {
          throw new Error('Integração com Google Agenda indisponível para esta conta.');
        }
        throw new Error('Não foi possível concluir a conexão com o Google Agenda. Tente novamente.');
      }
    }

    // 4. iOS, futuro Android, PWA standalone ou popup bloqueado: redirecionamento limpo preservando rota e sessão.
    try {
      sessionStorage.setItem(CHAVE_HASH_RETORNO, window.location.hash || '#ajustes/agenda');
    } catch { /* ignora */ }
    window.location.assign(authUrl);
    return 'redirecionado';
  })();

  try {
    return await conexaoEmAndamento;
  } finally {
    conexaoEmAndamento = null;
  }
}

export async function obterStatusGoogle(): Promise<StatusConexaoGoogle> {
  return chamarGoogleBackend<StatusConexaoGoogle>({ acao: 'status' });
}

export async function desconectarGoogle(): Promise<void> {
  await chamarGoogleBackend<{ ok: boolean }>({ acao: 'desconectar' });
}

export async function vincularNovaAgendaDito(): Promise<{ ok: boolean; calendarId: string }> {
  return chamarGoogleBackend<{ ok: boolean; calendarId: string }>({
    acao: 'vincular_nova_agenda_dito',
    confirmar: true,
    timeZone: tz(),
  });
}

// Eventos de todas as agendas marcadas no Google, consultados exclusivamente via servidor.
export async function listEvents(from: Date, days: number, _ditoCalendarId?: string | null): Promise<GEvent[]> {
  const res = await chamarGoogleBackend<{ events: GEvent[] }>({
    acao: 'listar_eventos',
    from: from.toISOString(),
    days,
    timeZone: tz(),
  });
  return res.events || [];
}

// Leva a tarefa com horário para a agenda "Dito" no Google via servidor (com validação de titularidade).
export async function syncTask(task: Task, deleted = false): Promise<string | null> {
  const res = await chamarGoogleBackend<{ gcal_event_id: string | null }>({
    acao: 'sincronizar_tarefa',
    taskId: task.id,
    deleted,
    gcalEventId: deleted ? task.gcal_event_id || null : undefined,
    timeZone: tz(),
  });
  return res.gcal_event_id ?? null;
}

// Aniversário: evento de dia inteiro que se repete todo ano, criado via servidor.
export async function criarAniversarioGoogle(nome: string, data: string): Promise<string | null> {
  const res = await chamarGoogleBackend<{ gcal_event_id: string | null }>({
    acao: 'criar_aniversario',
    nome,
    data,
    timeZone: tz(),
  });
  return res.gcal_event_id ?? null;
}
