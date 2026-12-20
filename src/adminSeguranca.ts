// Utilitarios puros de seguranca e UX do Dito Control Center (Etapa 1.5.5: M4 + B1 + B2)

export interface FatorTotpLista {
  id: string;
  status?: string;
  factor_type?: string;
  friendly_name?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
}

export interface ClassificacaoFatoresTotp {
  verificados: FatorTotpLista[];
  naoVerificadosAbandonados: FatorTotpLista[];
  naoVerificadosIndefinidos: FatorTotpLista[];
  fatorAtivoEmProgresso: FatorTotpLista | null;
}

export interface DecisaoErroAdmin {
  acao: 'limpar_e_reautenticar' | 'limpar_e_revalidar_mfa' | 'limpar_e_bloquear' | 'limpar_offline' | 'manter_com_erro';
  limparDadosAdmin: boolean;
  limparSegredosMfa: boolean;
  mensagem: string;
}

export const MENSAGEM_PAUSA_IA_GLOBAL_ATIVADA =
  'IA pausada para todas as contas (incluindo o dono) em todas as rotas de IA cobertas.';
export const MENSAGEM_PAUSA_IA_GLOBAL_LIBERADA =
  'IA liberada novamente para todas as contas elegíveis.';

export function formatarIndicadorChavesGemini(
  chavesAtivas: number | null | undefined,
  formato: 'completo' | 'curto' = 'completo'
): string {
  if (typeof chavesAtivas !== 'number' || !Number.isFinite(chavesAtivas) || chavesAtivas < 0) {
    return formato === 'curto' ? 'chaves indisponíveis' : 'Chaves Gemini indisponíveis';
  }
  const n = Math.trunc(chavesAtivas);
  if (formato === 'curto') {
    return `${n} ${n === 1 ? 'chave' : 'chaves'}`;
  }
  return `${n} chave(s) Gemini ativa(s)`;
}

export function ehContaProprietario(
  conta: { email?: string | null; user_id?: string | null },
  ownerInfo: { email?: string | null; userId?: string | null }
): boolean {
  const uidConta = typeof conta.user_id === 'string' ? conta.user_id.trim().toLowerCase() : '';
  const uidOwner = typeof ownerInfo.userId === 'string' ? ownerInfo.userId.trim().toLowerCase() : '';
  if (uidConta && uidOwner && uidConta === uidOwner) return true;

  const emailConta = typeof conta.email === 'string' ? conta.email.trim().toLowerCase() : '';
  const emailOwner = typeof ownerInfo.email === 'string' ? ownerInfo.email.trim().toLowerCase() : '';
  if (emailConta && emailOwner && emailConta === emailOwner) return true;

  return false;
}

export function respostaEhAtual(
  geracaoRequisicao: number,
  geracaoAtual: number,
  uidRequisicao: string | null | undefined,
  uidAtual: string | null | undefined
): boolean {
  if (geracaoRequisicao !== geracaoAtual) return false;
  const reqUid = (uidRequisicao || '').trim();
  const curUid = (uidAtual || '').trim();
  if (!reqUid || !curUid) return false;
  return reqUid === curUid;
}

/**
 * Classifica fatores TOTP retornados por `supabase.auth.mfa.listFactors()`.
 * Nunca classifica fatores `verified` nem o fator em andamento (`fatorAtivoId`) como removiveis.
 * Um fator `unverified` so e considerado abandonado identificavel com seguranca se tiver `id` valido
 * e nao for o fator ativo em andamento. Se houver ambiguidade de tipo/status, vai para `naoVerificadosIndefinidos`.
 */
export function classificarFatoresTotp(
  fatores: FatorTotpLista[] | null | undefined,
  fatorAtivoId?: string | null
): ClassificacaoFatoresTotp {
  const verificados: FatorTotpLista[] = [];
  const naoVerificadosAbandonados: FatorTotpLista[] = [];
  const naoVerificadosIndefinidos: FatorTotpLista[] = [];
  let fatorAtivoEmProgresso: FatorTotpLista | null = null;

  if (!Array.isArray(fatores)) {
    return { verificados, naoVerificadosAbandonados, naoVerificadosIndefinidos, fatorAtivoEmProgresso };
  }

  for (const fator of fatores) {
    if (!fator || typeof fator.id !== 'string' || !fator.id.trim()) {
      naoVerificadosIndefinidos.push(fator);
      continue;
    }

    const status = String(fator.status || '').toLowerCase();
    const tipo = String(fator.factor_type || 'totp').toLowerCase();

    if (tipo !== 'totp') {
      continue;
    }

    if (status === 'verified') {
      verificados.push(fator);
      continue;
    }

    if (status === 'unverified') {
      if (fatorAtivoId && fator.id === fatorAtivoId) {
        fatorAtivoEmProgresso = fator;
        continue;
      }
      // Identificavel com seguranca como fator TOTP nao verificado da propria conta
      naoVerificadosAbandonados.push(fator);
      continue;
    }

    // Status desconhecido/inesperado -> nunca apagar automaticamente
    naoVerificadosIndefinidos.push(fator);
  }

  return {
    verificados,
    naoVerificadosAbandonados,
    naoVerificadosIndefinidos,
    fatorAtivoEmProgresso,
  };
}

export function resolverAcaoErroAdmin(
  status: number,
  codigo?: string | null,
  mensagemServidor?: string | null,
  offline?: boolean
): DecisaoErroAdmin {
  const code = String(codigo || '').toUpperCase();

  if (offline) {
    return {
      acao: 'limpar_offline',
      limparDadosAdmin: true,
      limparSegredosMfa: true,
      mensagem: 'Você está offline. Os dados do painel administrativo foram limpos localmente por segurança.',
    };
  }

  if (status === 401 || code === 'NAO_AUTENTICADO' || code === 'SESSAO_INVALIDA') {
    return {
      acao: 'limpar_e_reautenticar',
      limparDadosAdmin: true,
      limparSegredosMfa: true,
      mensagem: mensagemServidor || 'Sua sessão administrativa expirou. Entre novamente para acessar o painel.',
    };
  }

  if (
    code === 'MFA_REQUIRED' ||
    code === 'MFA_EXPIRED' ||
    code === 'MFA_REAUTH_REQUIRED' ||
    code === 'ADMIN_IDLE_TIMEOUT'
  ) {
    const fallback =
      code === 'ADMIN_IDLE_TIMEOUT'
        ? 'Sessão administrativa encerrada por inatividade. Confirme o código 2FA para continuar.'
        : code === 'MFA_EXPIRED' || code === 'MFA_REAUTH_REQUIRED'
          ? 'Sua verificação 2FA venceu. Informe um novo código do autenticador para continuar.'
          : 'Verificação em 2 etapas (2FA) obrigatória para acessar o painel administrativo.';
    return {
      acao: 'limpar_e_revalidar_mfa',
      limparDadosAdmin: true,
      limparSegredosMfa: true,
      mensagem: mensagemServidor || fallback,
    };
  }

  if (status === 403 || code === 'ACESSO_NEGADO' || code === 'CONTA_BLOQUEADA' || code === 'CONTA_NAO_AUTORIZADA') {
    return {
      acao: 'limpar_e_bloquear',
      limparDadosAdmin: true,
      limparSegredosMfa: true,
      mensagem: mensagemServidor || 'Acesso administrativo indisponível para esta conta.',
    };
  }

  if (status === 503 || code === 'ADMIN_SESSION_CHECK_UNAVAILABLE') {
    return {
      acao: 'limpar_e_bloquear',
      limparDadosAdmin: true,
      limparSegredosMfa: true,
      mensagem:
        mensagemServidor ||
        'Verificação de segurança do painel temporariamente indisponível. Tente novamente em instantes.',
    };
  }

  return {
    acao: 'manter_com_erro',
    limparDadosAdmin: false,
    limparSegredosMfa: false,
    mensagem: mensagemServidor || `Erro ao comunicar com o servidor (${status}).`,
  };
}
