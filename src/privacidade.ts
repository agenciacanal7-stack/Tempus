// Cliente e utilitários de Privacidade e Dados do Usuário (Etapa 1.8 — LGPD).
// Compatível com Web/PWA, Desktop (macOS) e iOS; protege dados locais e pendências offline.
import { estaOffline } from './offline';

export const FRASE_CONFIRMACAO_EXCLUSAO = 'EXCLUIR MINHA CONTA';
export const JANELA_REAUTENTICACAO_MS = 15 * 60 * 1000;

export type SolicitacaoPrivacidadeUI = {
  id: string;
  tipo: 'exportacao' | 'exclusao_conta' | 'revogacao_integracao';
  status: 'pendente' | 'em_analise' | 'em_execucao' | 'concluida' | 'cancelada' | 'falha';
  confirmacao_explicita?: boolean;
  reautenticado_em?: string | null;
  motivo_categoria?: string | null;
  escopo?: Record<string, unknown>;
  etapas_estado?: Record<string, unknown>;
  criado_em: string;
  atualizado_em?: string;
  concluido_em?: string | null;
};

export type ResumoPrivacidadeUI = {
  conta: { email: string; plano: string };
  integracoes: {
    google_agenda: {
      conectado: boolean;
      atualizado_em: string | null;
      observacao_exclusao: string;
    };
    dispositivos_notificacao: Array<{
      id: string;
      tipo: string;
      tz: string;
      criado_em: string | null;
    }>;
  };
  exclusao_ativa: SolicitacaoPrivacidadeUI | null;
  solicitacoes: SolicitacaoPrivacidadeUI[];
  migration_pendente?: boolean;
};

export type RespostaPrivacidade<T = Record<string, unknown>> =
  | ({ ok: true } & T)
  | { ok: false; offline?: boolean; code?: string; erro: string };

export function gerarRequestIdPrivacidade(prefixo = 'priv'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefixo}_${crypto.randomUUID()}`;
  }
  return `${prefixo}_${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
}

export function avaliarReautenticacaoCliente(
  lastSignInAt?: string | null,
  agoraMs = Date.now()
): { recente: boolean; minutosRestantes: number } {
  if (!lastSignInAt) return { recente: false, minutosRestantes: 0 };
  const ms = Date.parse(lastSignInAt);
  if (!Number.isFinite(ms) || ms > agoraMs + 60_000) return { recente: false, minutosRestantes: 0 };
  const diff = agoraMs - ms;
  if (diff > JANELA_REAUTENTICACAO_MS) return { recente: false, minutosRestantes: 0 };
  return { recente: true, minutosRestantes: Math.max(1, Math.ceil((JANELA_REAUTENTICACAO_MS - diff) / 60_000)) };
}

export async function carregarResumoPrivacidade(
  accessToken: string,
  fetchImpl: typeof fetch = fetch,
  offlineCheck: () => boolean = estaOffline
): Promise<RespostaPrivacidade<{ dados: ResumoPrivacidadeUI }>> {
  if (offlineCheck()) {
    return {
      ok: false,
      offline: true,
      code: 'OFFLINE',
      erro: 'Você está sem internet. Seus dados locais e pendências offline permanecem preservados; conecte-se para consultar ou alterar solicitações no servidor.',
    };
  }
  if (!accessToken) {
    return { ok: false, code: 'AUTH_REQUIRED', erro: 'Entre novamente na sua conta.' };
  }
  try {
    const r = await fetchImpl('/api/privacidade', {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    const j = (await r.json().catch(() => ({}))) as ResumoPrivacidadeUI & { erro?: string; code?: string };
    if (!r.ok) {
      return { ok: false, code: j.code, erro: j.erro || 'Não foi possível carregar os dados de privacidade.' };
    }
    return { ok: true, dados: j };
  } catch {
    return { ok: false, code: 'NETWORK_ERROR', erro: 'Falha de conexão ao consultar privacidade.' };
  }
}

export async function exportarDadosPropriaConta(
  accessToken: string,
  fetchImpl: typeof fetch = fetch,
  offlineCheck: () => boolean = estaOffline
): Promise<RespostaPrivacidade<{ nome_arquivo: string; exportacao: Record<string, unknown> }>> {
  if (offlineCheck()) {
    return {
      ok: false,
      offline: true,
      code: 'OFFLINE',
      erro: 'A exportação autenticada precisa de conexão com o servidor. Seus dados locais continuam intactos neste aparelho.',
    };
  }
  if (!accessToken) {
    return { ok: false, code: 'AUTH_REQUIRED', erro: 'Entre novamente na sua conta para exportar seus dados.' };
  }
  try {
    const r = await fetchImpl('/api/privacidade', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
      body: JSON.stringify({ acao: 'exportar_dados', request_id: gerarRequestIdPrivacidade('exp') }),
    });
    const j = (await r.json().catch(() => ({}))) as {
      ok?: boolean;
      nome_arquivo?: string;
      exportacao?: Record<string, unknown>;
      erro?: string;
      code?: string;
    };
    if (!r.ok || !j.exportacao) {
      return { ok: false, code: j.code, erro: j.erro || 'Não foi possível gerar a exportação agora.' };
    }
    return {
      ok: true,
      nome_arquivo: j.nome_arquivo || `dito-meus-dados-${new Date().toISOString().slice(0, 10)}.json`,
      exportacao: j.exportacao,
    };
  } catch {
    return { ok: false, code: 'NETWORK_ERROR', erro: 'Erro de conexão ao exportar dados. Tente novamente.' };
  }
}

export function baixarArquivoExportacaoLocal(nomeArquivo: string, dados: Record<string, unknown>): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false;
  try {
    const conteudo = JSON.stringify(dados, null, 2);
    const blob = new Blob([conteudo], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = nomeArquivo;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return true;
  } catch {
    return false;
  }
}

export async function solicitarExclusaoPropriaConta(
  accessToken: string,
  params: { confirmacaoExplicita: boolean; fraseConfirmacao: string; motivoCategoria?: string; requestId?: string },
  fetchImpl: typeof fetch = fetch,
  offlineCheck: () => boolean = estaOffline
): Promise<RespostaPrivacidade<{ mensagem: string; solicitacao: SolicitacaoPrivacidadeUI }>> {
  if (offlineCheck()) {
    return {
      ok: false,
      offline: true,
      code: 'OFFLINE',
      erro: 'Não é possível registrar exclusão de conta sem internet. Seus dados e pendências offline foram preservados.',
    };
  }
  if (!accessToken) {
    return { ok: false, code: 'AUTH_REQUIRED', erro: 'Entre novamente na sua conta.' };
  }
  try {
    const r = await fetchImpl('/api/privacidade', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
      body: JSON.stringify({
        acao: 'solicitar_exclusao',
        confirmacao_explicita: params.confirmacaoExplicita,
        frase_confirmacao: params.fraseConfirmacao,
        motivo_categoria: params.motivoCategoria || undefined,
        request_id: params.requestId || gerarRequestIdPrivacidade('del'),
      }),
    });
    const j = (await r.json().catch(() => ({}))) as {
      ok?: boolean;
      mensagem?: string;
      solicitacao?: SolicitacaoPrivacidadeUI;
      erro?: string;
      code?: string;
    };
    if (!r.ok || !j.solicitacao) {
      return { ok: false, code: j.code, erro: j.erro || 'Não foi possível registrar a solicitação de exclusão.' };
    }
    return { ok: true, mensagem: j.mensagem || 'Solicitação registrada como pendente.', solicitacao: j.solicitacao };
  } catch {
    return { ok: false, code: 'NETWORK_ERROR', erro: 'Falha de conexão ao registrar exclusão. Nenhum dado foi excluído.' };
  }
}

export async function cancelarSolicitacaoExclusao(
  accessToken: string,
  solicitacaoId: string,
  fetchImpl: typeof fetch = fetch,
  offlineCheck: () => boolean = estaOffline
): Promise<RespostaPrivacidade<{ mensagem: string }>> {
  if (offlineCheck()) {
    return { ok: false, offline: true, code: 'OFFLINE', erro: 'Conecte-se à internet para cancelar a solicitação.' };
  }
  try {
    const r = await fetchImpl('/api/privacidade', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
      body: JSON.stringify({ acao: 'cancelar_exclusao', solicitacao_id: solicitacaoId }),
    });
    const j = (await r.json().catch(() => ({}))) as { ok?: boolean; mensagem?: string; erro?: string; code?: string };
    if (!r.ok) {
      return { ok: false, code: j.code, erro: j.erro || 'Não foi possível cancelar a solicitação.' };
    }
    return { ok: true, mensagem: j.mensagem || 'Solicitação cancelada.' };
  } catch {
    return { ok: false, code: 'NETWORK_ERROR', erro: 'Falha de conexão ao cancelar solicitação.' };
  }
}

export async function revogarIntegracaoConta(
  accessToken: string,
  integracao: 'google_agenda' | 'notificacoes_push',
  fetchImpl: typeof fetch = fetch,
  offlineCheck: () => boolean = estaOffline
): Promise<RespostaPrivacidade<{ mensagem: string }>> {
  if (offlineCheck()) {
    return {
      ok: false,
      offline: true,
      code: 'OFFLINE',
      erro: 'Conecte-se à internet para revogar integrações no servidor. Seus dados locais permanecem intactos.',
    };
  }
  try {
    const r = await fetchImpl('/api/privacidade', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
      body: JSON.stringify({ acao: 'revogar_integracao', integracao }),
    });
    const j = (await r.json().catch(() => ({}))) as { ok?: boolean; mensagem?: string; erro?: string; code?: string };
    if (!r.ok) {
      return { ok: false, code: j.code, erro: j.erro || 'Não foi possível revogar a integração.' };
    }
    return { ok: true, mensagem: j.mensagem || 'Integração revogada.' };
  } catch {
    return { ok: false, code: 'NETWORK_ERROR', erro: 'Falha de conexão ao revogar integração.' };
  }
}

export function rotuloStatusPrivacidade(status: SolicitacaoPrivacidadeUI['status']): string {
  switch (status) {
    case 'pendente': return 'Pendente (aguardando processamento)';
    case 'em_analise': return 'Em análise';
    case 'em_execucao': return 'Em execução';
    case 'concluida': return 'Concluída';
    case 'cancelada': return 'Cancelada';
    case 'falha': return 'Falha — dados preservados';
    default: return status;
  }
}
