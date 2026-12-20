// Isolamento e segurança de notificações para Web, PWA, Desktop (macOS), iOS e futuro Android.
// Garante vinculação exclusiva à conta ativa, limpeza em logout/troca (inclusive offline),
// rotação obrigatória de inscrição PushManager em A→B, validação estrita de payload (M4) e sanitização segura.

import { lerItemConta, removerItemConta } from './storageConta';

const CHAVE_UID_NOTIF = 'tempus.notif.uid';
const CHAVE_DESVINCULAR_PENDENTES = 'tempus.notif.desvincular_pendentes';
const CHAVE_ROTACIONAR_PUSH = 'tempus.notif.rotacionar_push';
export const MAX_ATRASO_PUSH_MS = 15 * 60 * 1000;

export type DesvinculacaoPendente = {
  uid: string;
  endpoints: string[];
  criadoEm: number;
};

export type PayloadPushRecebido = {
  escopo?: string;
  globalPublico?: boolean;
  uid?: string | null;
  title?: string;
  body?: string;
  sentAt?: number;
  url?: string;
};

/**
 * Sanitiza texto de notificação removendo caracteres de controle (\x00-\x1f, \x7f) e normalizando quebras de linha,
 * preservando integralmente o texto original, acentos, pontuação, aspas, símbolos e emojis legítimos.
 */
export function sanitizarTextoNotificacao(texto: string, maxChars = 280): string {
  if (typeof texto !== 'string') return '';
  let limpo = '';
  for (const ch of texto) {
    const code = ch.codePointAt(0) ?? 0;
    if (ch === '\n' || ch === '\r' || ch === '\t') {
      limpo += ' ';
    } else if (code < 0x20 || code === 0x7f) {
      continue;
    } else {
      limpo += ch;
    }
  }
  const normalizado = limpo.replace(/\s{2,}/g, ' ').trim();
  if (normalizado.length <= maxChars) return normalizado;
  return `${normalizado.slice(0, Math.max(1, maxChars - 1)).trimEnd()}…`;
}

/**
 * Garante que notificações individuais só sejam exibidas quando pertencem à conta atualmente autorizada.
 * Bloqueia avisos atrasados após logout ou após troca para outra conta.
 */
export function deveExibirNotificacaoParaConta(
  notifUid: string | null | undefined,
  contaAtivaUid: string | null | undefined,
): boolean {
  if (!contaAtivaUid) return false;
  if (!notifUid || notifUid !== contaAtivaUid) return false;
  return true;
}

/**
 * Validação estrita M4 para qualquer payload de notificação (SW, Desktop, iOS e futuro Android):
 * - Exige conta ativa no dispositivo.
 * - Rejeita avisos atrasados (> 15 min) quando `sentAt` estiver presente.
 * - Aviso global só é aceito se explicitamente marcado (`escopo === 'global' && globalPublico === true && !uid`).
 * - Payload sem `uid` NUNCA é tratado como aviso global.
 * - Aviso individual exige `uid === contaAtivaUid`.
 */
export function validarPayloadPushRecebido(
  payload: PayloadPushRecebido | null | undefined,
  contaAtivaUid: string | null | undefined,
  opts?: { agoraMs?: number; ignorarAtraso?: boolean },
): { aceitar: boolean; motivo: string; tipo?: 'global' | 'individual' } {
  const uidAtivo = contaAtivaUid ? String(contaAtivaUid).trim() : '';
  if (!uidAtivo) return { aceitar: false, motivo: 'sem_conta_ativa' };
  if (!payload || typeof payload !== 'object') return { aceitar: false, motivo: 'payload_invalido' };

  const agora = typeof opts?.agoraMs === 'number' ? opts.agoraMs : Date.now();
  if (!opts?.ignorarAtraso && typeof payload.sentAt === 'number' && Number.isFinite(payload.sentAt)) {
    if (agora - payload.sentAt > MAX_ATRASO_PUSH_MS || payload.sentAt - agora > 5 * 60 * 1000) {
      return { aceitar: false, motivo: 'push_atrasado' };
    }
  }

  const uidPayload = typeof payload.uid === 'string' ? payload.uid.trim() : '';
  if (payload.escopo === 'global') {
    if (payload.globalPublico === true && !uidPayload) {
      return { aceitar: true, motivo: 'ok_global', tipo: 'global' };
    }
    return { aceitar: false, motivo: 'global_nao_aprovado' };
  }

  if (!uidPayload) {
    return { aceitar: false, motivo: 'individual_sem_uid' };
  }
  if (uidPayload !== uidAtivo) {
    return { aceitar: false, motivo: 'outra_conta' };
  }
  return { aceitar: true, motivo: 'ok_individual', tipo: 'individual' };
}

export function marcarRotacaoPushObrigatoria(storage?: Pick<Storage, 'setItem'>) {
  try {
    const s = storage ?? (typeof localStorage !== 'undefined' ? localStorage : undefined);
    s?.setItem(CHAVE_ROTACIONAR_PUSH, '1');
  } catch { /* ignora */ }
}

export function precisaRotacionarPush(storage?: Pick<Storage, 'getItem'>): boolean {
  try {
    const s = storage ?? (typeof localStorage !== 'undefined' ? localStorage : undefined);
    return s?.getItem(CHAVE_ROTACIONAR_PUSH) === '1';
  } catch {
    return false;
  }
}

export function limparRotacaoPushObrigatoria(storage?: Pick<Storage, 'removeItem'>) {
  try {
    const s = storage ?? (typeof localStorage !== 'undefined' ? localStorage : undefined);
    s?.removeItem(CHAVE_ROTACIONAR_PUSH);
  } catch { /* ignora */ }
}

export function obterContaAtivaNotificacoes(
  storage?: Pick<Storage, 'getItem'>,
): string | null {
  try {
    const s = storage ?? (typeof localStorage !== 'undefined' ? localStorage : undefined);
    return s?.getItem(CHAVE_UID_NOTIF) || null;
  } catch {
    return null;
  }
}

const CHAVE_SW_GERACAO = 'tempus.notif.sw_geracao';

export function proximaGeracaoContaSW(
  storage?: Pick<Storage, 'getItem' | 'setItem'>,
): number {
  try {
    const s = storage ?? (typeof localStorage !== 'undefined' ? localStorage : undefined);
    const atual = Number(s?.getItem(CHAVE_SW_GERACAO) || '0');
    const prox = Math.max(Number.isFinite(atual) ? Math.floor(atual) + 1 : 1, Date.now());
    s?.setItem(CHAVE_SW_GERACAO, String(prox));
    return prox;
  } catch {
    return Date.now();
  }
}

export function notificarContaAoServiceWorker(
  uid: string | null,
  opts?: { geracao?: number; expiraEm?: number | null },
) {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  const payload = {
    tipo: 'definir_conta',
    uid,
    geracao: opts?.geracao ?? proximaGeracaoContaSW(),
    expiraEm: opts?.expiraEm ?? null,
  };
  try {
    navigator.serviceWorker.controller?.postMessage(payload);
    navigator.serviceWorker.getRegistration?.().then((reg) => {
      reg?.active?.postMessage(payload);
    }).catch(() => {});
  } catch {
    // Sem Service Worker ativo.
  }
}

export function vincularContaNotificacoes(
  uid: string | null,
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>,
  opts?: { expiraEm?: number | null },
) {
  let geracao = Date.now();
  try {
    const s = storage ?? (typeof localStorage !== 'undefined' ? localStorage : undefined);
    if (s) {
      if (uid) s.setItem(CHAVE_UID_NOTIF, uid);
      else s.removeItem(CHAVE_UID_NOTIF);
      geracao = proximaGeracaoContaSW(s);
    }
  } catch {
    // Ignora falha de storage.
  }
  notificarContaAoServiceWorker(uid, { geracao, expiraEm: uid ? (opts?.expiraEm ?? null) : null });
}

export function lerDesvinculacoesPendentes(
  storage?: Pick<Storage, 'getItem'>,
): DesvinculacaoPendente[] {
  try {
    const s = storage ?? (typeof localStorage !== 'undefined' ? localStorage : undefined);
    const raw = s?.getItem(CHAVE_DESVINCULAR_PENDENTES);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function salvarDesvinculacoesPendentes(
  lista: DesvinculacaoPendente[],
  storage?: Pick<Storage, 'setItem' | 'removeItem'>,
) {
  try {
    const s = storage ?? (typeof localStorage !== 'undefined' ? localStorage : undefined);
    if (!s) return;
    if (!lista.length) s.removeItem(CHAVE_DESVINCULAR_PENDENTES);
    else s.setItem(CHAVE_DESVINCULAR_PENDENTES, JSON.stringify(lista));
  } catch {
    // Ignora falha de storage.
  }
}

export function registrarDesvinculacaoPendente(
  uid: string,
  endpoints: string[],
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>,
) {
  const unicos = [...new Set(endpoints.filter(Boolean))];
  if (!uid || !unicos.length) return;
  const atuais = lerDesvinculacoesPendentes(storage).filter((x) => x.uid !== uid);
  atuais.push({ uid, endpoints: unicos, criadoEm: Date.now() });
  salvarDesvinculacoesPendentes(atuais, storage);
}

export async function registrarDispositivoNoServidor(
  dados: { endpoint: string; p256dh?: string; auth?: string; tz?: string },
  accessToken: string,
  fetchFn: typeof fetch = fetch,
): Promise<{ ok: boolean; status: number; code?: string; erro?: string }> {
  if (!accessToken || !dados.endpoint) {
    return { ok: false, status: 401, code: 'AUTH_REQUIRED', erro: 'Sessão inválida.' };
  }
  try {
    const r = await fetchFn('/api/dispositivo', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({
        acao: 'registrar',
        endpoint: dados.endpoint,
        p256dh: dados.p256dh ?? '-',
        auth: dados.auth ?? '-',
        tz: dados.tz || Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/Sao_Paulo',
      }),
    });
    const j = await r.json().catch(() => ({})) as { code?: string; erro?: string };
    return { ok: r.ok, status: r.status, code: j.code, erro: j.erro };
  } catch {
    return { ok: false, status: 0, code: 'NETWORK_ERROR', erro: 'Falha de conexão ao registrar dispositivo.' };
  }
}

export async function revogarDispositivosNoServidor(
  endpoints: string[],
  accessToken: string,
  fetchFn: typeof fetch = fetch,
): Promise<boolean> {
  if (!accessToken || !endpoints.length) return !endpoints.length;
  try {
    const r = await fetchFn('/api/dispositivo', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({ acao: 'revogar', endpoints }),
    });
    return r.ok;
  } catch {
    return false;
  }
}

export type DepsDesvinculacaoNotif = {
  estaOffline: () => boolean;
  cancelarNotificacoesNativas?: () => Promise<void>;
  desinscreverWebPushLocal?: () => Promise<string | null>;
  fecharNotificacoesAbertas?: () => Promise<void>;
  limparDispositivoDesktop?: () => Promise<void>;
  removerInscricoesRemotas?: (uid: string, endpoints: string[]) => Promise<boolean>;
  storage?: Pick<Storage, 'length' | 'key' | 'getItem' | 'setItem' | 'removeItem'>;
};

/**
 * Desvincula completamente notificações, inscrições, tópicos e alertas locais da conta anterior
 * ao sair ou trocar de usuário — inclusive offline (enfileirando limpeza remota para a reconexão,
 * sem prometer revogação remota instantânea offline, e exigindo rotação do PushManager para a próxima conta).
 */
export async function desvincularNotificacoesDaConta(
  uidAnterior: string | null,
  deps: DepsDesvinculacaoNotif,
): Promise<{ endpointsDesvinculados: string[]; pendenteRemoto: boolean }> {
  const s = deps.storage ?? (typeof localStorage !== 'undefined' ? localStorage : undefined);
  const endpoints: string[] = [];

  if (s) {
    const devConta = uidAnterior ? lerItemConta('tempus.device', uidAnterior, s) : null;
    if (devConta) endpoints.push(`desktop:${devConta}`);
    const devLegado = s.getItem('tempus.device');
    if (devLegado && devLegado !== devConta) endpoints.push(`desktop:${devLegado}`);

    const ntfyConta = uidAnterior ? lerItemConta('tempus.ntfy', uidAnterior, s) : null;
    if (ntfyConta) endpoints.push(`ntfy:${ntfyConta}`);
    const ntfyLegado = s.getItem('tempus.ntfy');
    if (ntfyLegado && ntfyLegado !== ntfyConta) endpoints.push(`ntfy:${ntfyLegado}`);
  }

  vincularContaNotificacoes(null, s);
  marcarRotacaoPushObrigatoria(s);

  if (deps.cancelarNotificacoesNativas) {
    await deps.cancelarNotificacoesNativas().catch(() => {});
  }
  if (deps.fecharNotificacoesAbertas) {
    await deps.fecharNotificacoesAbertas().catch(() => {});
  }
  if (deps.desinscreverWebPushLocal) {
    const epWeb = await deps.desinscreverWebPushLocal().catch(() => null);
    if (epWeb) endpoints.push(epWeb);
  }
  if (deps.limparDispositivoDesktop) {
    await deps.limparDispositivoDesktop().catch(() => {});
  }

  // Limpa chaves locais de notificação da conta anterior (isoladas por uid e eventuais legadas).
  if (s) {
    if (uidAnterior) {
      removerItemConta('tempus.push', uidAnterior, s);
      removerItemConta('tempus.ntfy', uidAnterior, s);
      removerItemConta('tempus.ntfy.on', uidAnterior, s);
      removerItemConta('tempus.device', uidAnterior, s);
    }
    s.removeItem('tempus.push');
    s.removeItem('tempus.ntfy');
    s.removeItem('tempus.ntfy.on');
    const chavesAvisado: string[] = [];
    for (let i = 0; i < s.length; i++) {
      const k = s.key(i);
      if (k && k.startsWith('tempus.avisado.')) chavesAvisado.push(k);
    }
    for (const k of chavesAvisado) s.removeItem(k);
  }

  let pendenteRemoto = false;
  if (uidAnterior && endpoints.length && deps.removerInscricoesRemotas) {
    if (deps.estaOffline()) {
      registrarDesvinculacaoPendente(uidAnterior, endpoints, s);
      pendenteRemoto = true;
    } else {
      const ok = await deps.removerInscricoesRemotas(uidAnterior, endpoints).catch(() => false);
      if (!ok) {
        registrarDesvinculacaoPendente(uidAnterior, endpoints, s);
        pendenteRemoto = true;
      }
    }
  }

  return { endpointsDesvinculados: [...new Set(endpoints)], pendenteRemoto };
}

/**
 * Ao reconectar com a mesma conta, conclui a remoção remota de inscrições antigas que ficaram pendentes offline.
 * Isolamento estrito: só executa itens cujo `uid === uidAtual` (fila de A jamais apaga vínculo posterior de B).
 */
export async function processarDesvinculacoesPendentes(
  uidAtual: string,
  removerInscricoesRemotas: (uid: string, endpoints: string[]) => Promise<boolean>,
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>,
): Promise<number> {
  if (!uidAtual) return 0;
  const todas = lerDesvinculacoesPendentes(storage);
  const daConta = todas.filter((x) => x.uid === uidAtual);
  if (!daConta.length) return 0;

  let removidos = 0;
  const restantes = todas.filter((x) => x.uid !== uidAtual);
  for (const item of daConta) {
    const ok = await removerInscricoesRemotas(uidAtual, item.endpoints).catch(() => false);
    if (ok) removidos += item.endpoints.length;
    else restantes.push(item);
  }
  salvarDesvinculacoesPendentes(restantes, storage);
  return removidos;
}
