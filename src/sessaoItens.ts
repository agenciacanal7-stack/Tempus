// Coordenação de geração de sessão e validação de eventos Realtime por conta (A1 + B1 — Tarefa 1.4.4).
// Garante que caches em memória, hooks, fotos/anexos e canais Realtime:
// 1) Sejam imediatamente limpos no logout ou troca de conta (antes de renderizar a nova conta);
// 2) Descartem respostas assíncronas e eventos Realtime atrasados (inclusive em ciclos A → B → A);
// 3) Validem titularidade e geração em todos os eventos, tratando DELETE com segurança mesmo sem REPLICA IDENTITY FULL.

let uidSessaoAtiva: string | null = null;
let geracaoSessaoAtiva = 0;
const callbacksLimpeza = new Set<() => void>();

export function obterUidSessaoItens(): string | null {
  return uidSessaoAtiva;
}

export function obterGeracaoSessaoItens(): number {
  return geracaoSessaoAtiva;
}

export function registrarLimpezaSessaoItens(fn: () => void): () => void {
  callbacksLimpeza.add(fn);
  return () => {
    callbacksLimpeza.delete(fn);
  };
}

/**
 * Avança a geração monotônica sempre que a conta muda, sai ou reentra (A → B → A),
 * limpando imediatamente caches em memória, listeners e canais Realtime antigos.
 */
export function sincronizarSessaoItens(uid: string | null | undefined): number {
  const normalizado = uid && String(uid).trim() ? String(uid).trim() : null;
  if (normalizado === uidSessaoAtiva && geracaoSessaoAtiva > 0) {
    return geracaoSessaoAtiva;
  }
  geracaoSessaoAtiva += 1;
  uidSessaoAtiva = normalizado;
  for (const limpar of Array.from(callbacksLimpeza)) {
    try { limpar(); } catch { /* ignora falha isolada de cleanup */ }
  }
  return geracaoSessaoAtiva;
}

/**
 * Força avanço de geração mesmo para o mesmo uid (ex.: reautenticação após logout ou troca em outra aba).
 */
export function invalidarGeracaoSessaoItens(): number {
  geracaoSessaoAtiva += 1;
  for (const limpar of Array.from(callbacksLimpeza)) {
    try { limpar(); } catch { /* ignora */ }
  }
  return geracaoSessaoAtiva;
}

export type PayloadRealtimeLike = {
  eventType?: string;
  new?: Record<string, unknown> | null;
  old?: Record<string, unknown> | null;
};

export type ResultadoValidacaoRealtime = {
  aceitar: boolean;
  motivo: string;
  exigirRecargaAutenticada?: boolean;
};

/**
 * Valida eventos Realtime no cliente (defesa em profundidade; nunca substitui RLS no banco).
 * - Exige conta ativa e geração idênticas às do momento da inscrição.
 * - Em INSERT/UPDATE: exige `payload.new.user_id === uidEsperado` (e `tipo` quando informado).
 * - Em DELETE: rejeita se `payload.old.user_id` pertencer a outra conta; quando `old.user_id` não vier
 *   (REPLICA IDENTITY DEFAULT), verifica `idsLocaisConhecidos` (se fornecido) e só autoriza recarga autenticada.
 */
export function validarEventoRealtimePorConta(
  payload: PayloadRealtimeLike | null | undefined,
  uidEsperado: string | null | undefined,
  geracaoEsperada: number,
  opts?: {
    tipoEsperado?: string;
    idsLocaisConhecidos?: ReadonlySet<string> | null;
    obterAtual?: () => { uid: string | null; geracao: number };
  },
): ResultadoValidacaoRealtime {
  const uidLimpo = uidEsperado ? String(uidEsperado).trim() : '';
  if (!uidLimpo) {
    return { aceitar: false, motivo: 'sem_conta_ativa' };
  }

  const atual = opts?.obterAtual
    ? opts.obterAtual()
    : { uid: uidSessaoAtiva, geracao: geracaoSessaoAtiva };

  if (atual.uid !== uidLimpo || atual.geracao !== geracaoEsperada) {
    return { aceitar: false, motivo: 'geracao_ou_conta_obsoleta' };
  }

  const evento = String(payload?.eventType || '').toUpperCase();

  if (evento === 'INSERT' || evento === 'UPDATE') {
    const novo = payload?.new;
    const dono = typeof novo?.user_id === 'string' ? novo.user_id.trim() : '';
    if (!dono || dono !== uidLimpo) {
      return { aceitar: false, motivo: 'titularidade_divergente' };
    }
    if (opts?.tipoEsperado) {
      const tipo = typeof novo?.tipo === 'string' ? novo.tipo : '';
      if (tipo && tipo !== opts.tipoEsperado) {
        return { aceitar: false, motivo: 'tipo_divergente' };
      }
    }
    return { aceitar: true, motivo: 'ok' };
  }

  if (evento === 'DELETE') {
    const antigo = payload?.old;
    const donoAntigo = typeof antigo?.user_id === 'string' ? antigo.user_id.trim() : '';
    if (donoAntigo) {
      if (donoAntigo !== uidLimpo) {
        return { aceitar: false, motivo: 'delete_outra_conta' };
      }
      return { aceitar: true, motivo: 'delete_mesma_conta', exigirRecargaAutenticada: true };
    }

    // Sem user_id no payload de DELETE (REPLICA IDENTITY DEFAULT): nunca confia em dados do payload.
    const idAntigo = typeof antigo?.id === 'string' ? antigo.id : null;
    if (opts?.idsLocaisConhecidos && idAntigo && !opts.idsLocaisConhecidos.has(idAntigo)) {
      return { aceitar: false, motivo: 'delete_id_nao_pertence_ao_estado_local' };
    }
    return { aceitar: true, motivo: 'delete_recarregar_seguro', exigirRecargaAutenticada: true };
  }

  return { aceitar: false, motivo: 'evento_desconhecido' };
}
