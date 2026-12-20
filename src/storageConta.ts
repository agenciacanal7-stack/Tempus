// Isolamento estrito de localStorage por conta (A2 — Tarefa 1.4.4 + A1/M1 — Tarefa 1.6.2).
// - Todas as preferências e conteúdos privados de usuário são gravados sob `tempus.u.<uid>.<chave>`.
// - Sem conta validada ativa, leituras retornam null (nunca exibem dados privados nem fazem fallback para a raiz).
// - Salvaguarda M1 (1.6.2): chaves legadas sem prefixo na raiz do localStorage nunca são migradas
//   automaticamente com base em `tempus.ultimo_uid`, nunca são apagadas e não geram cópia extra legível.
//   Ficam bloqueadas para a UI/sincronização e apenas inventariáveis por metadados (sem valores/PII) para a 1.6.3.

export type StorageLikeConta = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> & {
  length?: number;
  key?: (index: number) => string | null;
};

export const PREFIXO_CONTA_STORAGE = 'tempus.u.';
export const PREFIXO_QUARENTENA_LEGADO = 'tempus.legado.quarentena.';

let uidAtivoMemoria: string | null = null;
let geracaoStorageConta = 0;

function obterStorage(storage?: StorageLikeConta): StorageLikeConta | null {
  if (storage) return storage;
  return typeof localStorage !== 'undefined' ? localStorage : null;
}

export function definirUidStorageConta(uid: string | null | undefined): string | null {
  const normalizado = uid && String(uid).trim() ? String(uid).trim() : null;
  if (normalizado !== uidAtivoMemoria || normalizado === null) {
    geracaoStorageConta += 1;
    uidAtivoMemoria = normalizado;
  }
  return uidAtivoMemoria;
}

export function obterUidStorageConta(): string | null {
  return uidAtivoMemoria;
}

export function obterGeracaoStorageConta(): number {
  return geracaoStorageConta;
}

export function chavePorConta(uid: string, chave: string): string {
  return `${PREFIXO_CONTA_STORAGE}${uid}.${chave}`;
}

export function lerItemConta(
  chave: string,
  uidOpt?: string | null,
  storage?: StorageLikeConta,
): string | null {
  const uid = (uidOpt !== undefined ? uidOpt : uidAtivoMemoria)?.trim() || '';
  if (!uid) return null;
  const st = obterStorage(storage);
  if (!st) return null;
  try {
    return st.getItem(chavePorConta(uid, chave));
  } catch {
    return null;
  }
}

export function salvarItemConta(
  chave: string,
  valor: string,
  uidOpt?: string | null,
  storage?: StorageLikeConta,
): boolean {
  const uid = (uidOpt !== undefined ? uidOpt : uidAtivoMemoria)?.trim() || '';
  if (!uid) return false;
  const st = obterStorage(storage);
  if (!st) return false;
  try {
    st.setItem(chavePorConta(uid, chave), valor);
    return true;
  } catch {
    return false;
  }
}

export function removerItemConta(
  chave: string,
  uidOpt?: string | null,
  storage?: StorageLikeConta,
): void {
  const uid = (uidOpt !== undefined ? uidOpt : uidAtivoMemoria)?.trim() || '';
  if (!uid) return;
  const st = obterStorage(storage);
  if (!st) return;
  try {
    st.removeItem(chavePorConta(uid, chave));
  } catch { /* ignora */ }
}

function coletarChavesLegadasAtivas(
  st: StorageLikeConta,
  chavesExatas: readonly string[],
  prefixos: readonly string[],
): string[] {
  const encontradas = new Set<string>();
  for (const k of chavesExatas) {
    try {
      if (st.getItem(k) !== null) encontradas.add(k);
    } catch { /* ignora */ }
  }
  if (typeof st.length === 'number' && typeof st.key === 'function') {
    for (let i = 0; i < st.length; i++) {
      const k = st.key(i);
      if (!k) continue;
      if (k.startsWith(PREFIXO_CONTA_STORAGE) || k.startsWith(PREFIXO_QUARENTENA_LEGADO)) continue;
      if (prefixos.some((pref) => k.startsWith(pref))) {
        encontradas.add(k);
      }
    }
  }
  return Array.from(encontradas);
}

export type InventarioLegadoMetadados = {
  totalRaiz: number;
  totalQuarentenaAnterior: number;
  chavesRaiz: string[];
  chavesQuarentenaAnterior: string[];
};

/**
 * Inventaria apenas metadados (nomes de chaves e contagens, nunca valores/conteúdo privado)
 * de chaves legadas ambíguas na raiz ou em quarentena anterior, para revisão/recuperação
 * autorizada na etapa 1.6.3 sem copiar nem apagar dados.
 */
export function inventariarLegadoAmbiguo(
  chavesExatas: readonly string[],
  prefixos: readonly string[],
  storage?: StorageLikeConta,
): InventarioLegadoMetadados {
  const st = obterStorage(storage);
  if (!st) {
    return { totalRaiz: 0, totalQuarentenaAnterior: 0, chavesRaiz: [], chavesQuarentenaAnterior: [] };
  }
  const chavesRaiz = coletarChavesLegadasAtivas(st, chavesExatas, prefixos).sort();
  const chavesQuarentenaAnterior: string[] = [];
  if (typeof st.length === 'number' && typeof st.key === 'function') {
    for (let i = 0; i < st.length; i++) {
      const k = st.key(i);
      if (k && k.startsWith(PREFIXO_QUARENTENA_LEGADO)) {
        chavesQuarentenaAnterior.push(k);
      }
    }
  }
  chavesQuarentenaAnterior.sort();
  return {
    totalRaiz: chavesRaiz.length,
    totalQuarentenaAnterior: chavesQuarentenaAnterior.length,
    chavesRaiz,
    chavesQuarentenaAnterior,
  };
}

/**
 * Migra chaves legadas sem namespace de uid SOMENTE quando a titularidade for comprovada
 * por autorização explícita (não deve ser acionada automaticamente com base apenas em tempus.ultimo_uid).
 */
export function migrarLegadoComprovadoParaUid(
  uid: string,
  chavesExatas: readonly string[],
  prefixos: readonly string[],
  storage?: StorageLikeConta,
): number {
  const uidLimpo = String(uid || '').trim();
  const st = obterStorage(storage);
  if (!uidLimpo || !st) return 0;
  const legadas = coletarChavesLegadasAtivas(st, chavesExatas, prefixos);
  let migradas = 0;
  for (const k of legadas) {
    try {
      const val = st.getItem(k);
      if (val !== null) {
        const destino = chavePorConta(uidLimpo, k);
        if (st.getItem(destino) === null) {
          st.setItem(destino, val);
          migradas += 1;
        }
        st.removeItem(k);
      }
    } catch { /* ignora */ }
  }
  return migradas;
}

/**
 * Mantida para compatibilidade de exportação; desde 1.6.2 (M1), `isolarContaLocal`
 * não cria cópia extra legível em `tempus.legado.quarentena.*` e mantém legados bloqueados sem leitura.
 */
export function quarentenarLegadoAmbiguo(
  chavesExatas: readonly string[],
  prefixos: readonly string[],
  storage?: StorageLikeConta,
): number {
  const st = obterStorage(storage);
  if (!st) return 0;
  const legadas = coletarChavesLegadasAtivas(st, chavesExatas, prefixos);
  let quarentenadas = 0;
  for (const k of legadas) {
    try {
      const val = st.getItem(k);
      if (val !== null) {
        const qKey = `${PREFIXO_QUARENTENA_LEGADO}${k}`;
        if (st.getItem(qKey) === null) {
          st.setItem(qKey, val);
          quarentenadas += 1;
        }
        st.removeItem(k);
      }
    } catch { /* ignora */ }
  }
  return quarentenadas;
}

export function notificarMudancaContaUI(uid: string | null) {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(new CustomEvent('tempus-conta-mudou', { detail: { uid, geracao: geracaoStorageConta } }));
    window.dispatchEvent(new Event('tempus-mare'));
    window.dispatchEvent(new Event('tempus-ia'));
    window.dispatchEvent(new Event('tempus-remedios'));
    window.dispatchEvent(new Event('tempus-timer'));
  } catch { /* ignora */ }
}
