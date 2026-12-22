// Prazos e decisão da abertura. Uma falha nunca concede acesso por si só.
import type { EstadoAcesso } from './acessoOffline';
import { obterDeviceIdLocal } from './dispositivos';

export const PRAZO_SESSAO_MS = 12_000;
export const PRAZO_ACESSO_MS = 8_000;
export const PRAZO_GRANT_MS = 2_000;

export const ACESSO_INICIAL: EstadoAcesso = {
  verificado: false, aprovado: false, status: 'verificando',
  plano: 'teste', feedbackAtivo: false, flags: {},
};

export function acessoNegado(status: string): EstadoAcesso {
  return { ...ACESSO_INICIAL, verificado: true, status };
}

// Continua seguro mesmo quando fetch, JSON, crypto ou bridge não respeitam AbortSignal.
export function comPrazo<T>(executar: (signal: AbortSignal) => Promise<T>, ms: number, externo?: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const concluir = () => {
      if (timer !== undefined) clearTimeout(timer);
      externo?.removeEventListener('abort', cancelar);
    };
    const cancelar = () => {
      concluir();
      controller.abort();
      reject(new Error('Operação cancelada ou prazo excedido.'));
    };
    if (externo?.aborted) { cancelar(); return; }
    timer = setTimeout(cancelar, ms);
    externo?.addEventListener('abort', cancelar, { once: true });
    Promise.resolve().then(() => executar(controller.signal)).then(
      (v) => { concluir(); resolve(v); },
      (e) => { concluir(); reject(e); },
    );
  });
}

export type ResultadoAbertura = {
  estado: EstadoAcesso;
  online?: boolean;
  limparGrant?: boolean;
  grantToken?: string | null;
  aviso?: { id: string; titulo: string; mensagem: string } | null;
};

export async function consultarAcessoInicial(opts: {
  uid: string;
  token?: string;
  aparelho: string;
  offline: () => boolean;
  verificarGrant: () => Promise<EstadoAcesso | null>;
  fetcher?: typeof fetch;
  signal?: AbortSignal;
  prazoMs?: number;
  prazoGrantMs?: number;
}): Promise<ResultadoAbertura> {
  const fallback = async (status: string): Promise<ResultadoAbertura> => {
    try {
      const grant = await comPrazo(() => opts.verificarGrant(), opts.prazoGrantMs ?? PRAZO_GRANT_MS, opts.signal);
      if (grant?.verificado === true && grant.aprovado === true && grant.offlineLimitado === true) {
        return { estado: grant };
      }
    } catch { /* sem comprovante válido: bloqueia */ }
    return { estado: acessoNegado(status) };
  };
  if (opts.offline() || !opts.token) return fallback('offline_sem_autorizacao');
  try {
    const { status, ok, dados } = await comPrazo(async (signal) => {
      const r = await (opts.fetcher ?? fetch)(`/api/acesso?modo=abertura&aparelho=${encodeURIComponent(opts.aparelho)}`, {
        headers: { Authorization: `Bearer ${opts.token}`, 'X-Dito-Device-Id': obterDeviceIdLocal() }, cache: 'no-store', signal,
      });
      // 401/403 não dependem de body bem formado para negar acesso.
      if (r.status === 401) return { status: 401, ok: false, dados: {} };
      if (r.status === 403) return { status: 403, ok: false, dados: { status: 'bloqueado' } };
      return { status: r.status, ok: r.ok, dados: r.ok ? await r.json() : {} };
    }, opts.prazoMs ?? PRAZO_ACESSO_MS, opts.signal);
    if (status === 401) return { estado: acessoNegado('sessao_expirada'), limparGrant: true };
    if (status === 403) return { estado: acessoNegado(typeof dados?.status === 'string' ? dados.status : 'bloqueado'), limparGrant: true };
    if (!ok) return fallback('erro_verificacao');
    if (dados?.aprovado !== true) return { estado: acessoNegado(typeof dados?.status === 'string' ? dados.status : 'erro_verificacao'), limparGrant: true };
    // A resposta de sucesso precisa pertencer à sessão que fez a consulta.
    if (dados.uid !== opts.uid || dados.status !== 'aprovado') return { estado: acessoNegado('erro_verificacao'), limparGrant: true };
    const flags: Record<string, boolean> = {};
    if (dados.flags && typeof dados.flags === 'object') {
      for (const [chave, valor] of Object.entries(dados.flags)) if (typeof valor === 'boolean') flags[chave] = valor;
    }
    const aviso = dados.aviso;
    return {
      estado: {
        verificado: true, aprovado: true, status: 'aprovado',
        plano: typeof dados.plano === 'string' ? dados.plano : 'teste',
        feedbackAtivo: dados.feedback_ativo === true, flags,
      },
      online: true,
      grantToken: typeof dados.offline_grant_token === 'string' ? dados.offline_grant_token : null,
      aviso: aviso && typeof aviso.id === 'string' && typeof aviso.titulo === 'string' && typeof aviso.mensagem === 'string' ? aviso : null,
    };
  } catch {
    if (opts.signal?.aborted) return { estado: acessoNegado('erro_verificacao') };
    return fallback(opts.offline() ? 'offline_sem_autorizacao' : 'erro_verificacao');
  }
}
