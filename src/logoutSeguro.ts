// Logout explícito seguro online e offline (A3 — Tarefa 1.6.2 + Opção A — Tarefa 1.6.3).
// - Diferencia logout explícito do usuário de queda involuntária de rede.
// - No logout explícito (online ou offline): invalida imediatamente sessão local, geração,
//   grant offline ES256, tokens locais/cofre nativo, cache em RAM, timers e notificações,
//   e propaga logout para outras abas.
// - Opção A (1.6.3): após invalidar sessão/geração e bloquear escritas tardias, remove SOMENTE
//   cópias de leitura comprovadamente sincronizadas e recuperáveis da conta anterior,
//   preservando integralmente a fila de pendências, alterações não confirmadas, dados locais-únicos
//   e dados de outras contas.

import type { ResultadoLimpezaRecuperavel } from './politicaArmazenamento';
import { montarPlanoRecuperacaoConta, type ResumoPlanoRecuperacao } from './recuperacaoSegura';

let logoutExplicitoAtivo = false;
let contadorLogoutExplicito = 0;

export function logoutExplicitoEmCurso(): boolean {
  return logoutExplicitoAtivo;
}

export function obterContadorLogoutExplicito(): number {
  return contadorLogoutExplicito;
}

export function iniciarSinalLogoutExplicito(): number {
  logoutExplicitoAtivo = true;
  contadorLogoutExplicito += 1;
  return contadorLogoutExplicito;
}

export function encerrarSinalLogoutExplicito(): void {
  logoutExplicitoAtivo = false;
}

export function resetarEstadoLogoutParaTeste(): void {
  logoutExplicitoAtivo = false;
  contadorLogoutExplicito = 0;
}

export type ResultadoLogoutExplicito = {
  ok: boolean;
  offline: boolean;
  revogacaoRemotaConfirmada: boolean;
  pendentesPreservadas: number;
  limpezaRecuperavel?: ResultadoLimpezaRecuperavel | null;
  planoRecuperacao?: ResumoPlanoRecuperacao | null;
  mensagem: string;
};

export type DepsLogoutExplicito = {
  uid: string | null;
  estaOffline: () => boolean;
  contarPendencias?: (uid: string) => Promise<number>;
  desvincularNotificacoes?: (uid: string) => Promise<unknown>;
  signOutRemoto: () => Promise<{ error?: unknown | null } | void>;
  limparTokensClienteLocal?: () => Promise<void> | void;
  marcarGeracaoSessao: (uid: string | null) => void;
  sincronizarSessaoItens: (uid: string | null) => void;
  invalidarGeracaoSessaoItens: () => void;
  limparSessaoOffline: () => void;
  limparGrantOffline: (uid: string | null) => void;
  limparSessaoNativa: () => Promise<unknown>;
  isolarContaLocal: (uid: string | null) => boolean;
  definirContaAtivaOffline: (uid: string | null) => Promise<unknown>;
  limparDadosRecuperaveis?: (uid: string) => Promise<ResultadoLimpezaRecuperavel>;
  limparEstadoMemoriaUI: () => void;
};

export function formatarMensagemLogoutExplicito(
  offline: boolean,
  revogacaoRemotaConfirmada: boolean,
  pendentesPreservadas: number,
): string {
  const avisoPendencias = pendentesPreservadas > 0
    ? ` ${pendentesPreservadas} alteração(ões) offline foram preservadas neste aparelho e serão enviadas quando você entrar novamente nesta mesma conta.`
    : '';
  if (offline) {
    return `Você saiu da conta neste aparelho (offline). A revogação no servidor não pôde ser confirmada sem internet.${avisoPendencias}`;
  }
  if (!revogacaoRemotaConfirmada) {
    return `Você saiu da conta neste aparelho, mas não foi possível confirmar a revogação no servidor agora.${avisoPendencias}`;
  }
  return pendentesPreservadas > 0
    ? `Você saiu da conta.${avisoPendencias}`
    : 'Você saiu da conta.';
}

/**
 * Executa logout explícito do usuário de forma determinística tanto online quanto offline.
 * Nunca depende de rede para derrubar a sessão local, nunca apaga a fila de pendências offline
 * e, após invalidar sessão/geração, limpa apenas cópias comprovadamente recuperáveis (Opção A).
 */
export async function executarLogoutExplicito(
  deps: DepsLogoutExplicito,
): Promise<ResultadoLogoutExplicito> {
  iniciarSinalLogoutExplicito();
  const offline = Boolean(deps.estaOffline());
  const uid = deps.uid && String(deps.uid).trim() ? String(deps.uid).trim() : null;

  let pendentesPreservadas = 0;
  if (uid && deps.contarPendencias) {
    try {
      pendentesPreservadas = Math.max(0, Number(await deps.contarPendencias(uid)) || 0);
    } catch {
      pendentesPreservadas = 0;
    }
  }

  // 1. Invalida gerações antes de qualquer chamada assíncrona para bloquear respostas/escritas tardias.
  deps.marcarGeracaoSessao(null);
  deps.sincronizarSessaoItens(null);
  deps.invalidarGeracaoSessaoItens();

  // 2. Desvincula notificações enquanto ainda conhecemos o uid titular.
  if (uid && deps.desvincularNotificacoes) {
    await deps.desvincularNotificacoes(uid).catch(() => {});
  }

  // 3. Se estiver online, aciona revogação oficial no servidor antes de limpar tokens locais.
  let revogacaoRemotaConfirmada = false;
  if (!offline) {
    try {
      const r = await deps.signOutRemoto();
      revogacaoRemotaConfirmada = !(r && 'error' in r && r.error);
    } catch {
      revogacaoRemotaConfirmada = false;
    }
  }

  // 4. Sempre invalida credenciais locais, grant ES256, cofre nativo, estado em RAM e propaga para outras abas.
  if (deps.limparTokensClienteLocal) {
    await Promise.resolve(deps.limparTokensClienteLocal()).catch(() => {});
  }
  deps.limparSessaoOffline();
  deps.limparGrantOffline(uid);
  await deps.limparSessaoNativa().catch(() => {});
  deps.isolarContaLocal(null);
  await deps.definirContaAtivaOffline(null).catch(() => {});
  deps.limparEstadoMemoriaUI();

  // 5. Opção A (1.6.3): somente DEPOIS de invalidar sessão/geração e bloquear escritas tardias,
  //    remove cópias de leitura comprovadamente sincronizadas e recuperáveis do uid anterior.
  //    Falha de IDB/quota nunca impede o logout e nunca toca em pendências ou dados locais-únicos.
  let limpezaRecuperavel: ResultadoLimpezaRecuperavel | null = null;
  if (uid && deps.limparDadosRecuperaveis) {
    try {
      limpezaRecuperavel = await deps.limparDadosRecuperaveis(uid);
    } catch {
      limpezaRecuperavel = {
        ok: false,
        uid,
        cacheRemovido: 0,
        cachePreservado: 0,
        storageRemovido: 0,
        storagePreservado: 0,
        pendenciasPreservadas: pendentesPreservadas,
        falhaParcial: true,
      };
    }
  }

  const planoRecuperacao: ResumoPlanoRecuperacao | null = uid
    ? montarPlanoRecuperacaoConta(
        pendentesPreservadas > 0
          ? [{ id: `${uid}:fila`, uidDono: uid, tipo: 'pendencia_offline', cifrado: false, comprovadamenteSincronizado: false }]
          : [],
        {
          uidAtivo: uid,
          online: !offline,
          sessaoOnlineConfirmada: !offline && revogacaoRemotaConfirmada,
          estadoChave: 'nao_aplicavel_web',
          causa: offline ? 'logout_offline' : 'logout_online',
        },
      )
    : null;

  // Reforça invalidação de geração após todas as operações assíncronas.
  deps.marcarGeracaoSessao(null);
  deps.invalidarGeracaoSessaoItens();

  encerrarSinalLogoutExplicito();

  return {
    ok: true,
    offline,
    revogacaoRemotaConfirmada,
    pendentesPreservadas,
    limpezaRecuperavel,
    planoRecuperacao,
    mensagem: formatarMensagemLogoutExplicito(offline, revogacaoRemotaConfirmada, pendentesPreservadas),
  };
}
