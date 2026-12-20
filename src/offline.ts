// Motor offline do Dito: guarda uma cópia local dos dados (IndexedDB) e enfileira
// qualquer alteração feita sem internet para sincronizar sozinho assim que voltar.
// Tarefa 1.6.3:
// - Opção A: metadado explícito de sincronização por entrada de cache (nunca usa fila vazia isolada como prova),
//   limpeza seletiva apenas de cópias comprovadamente recuperáveis no logout/troca e TTL somente em cópias recuperáveis (M2).
// - Opção C: integração com cifragem autenticada nativa (AES-256-GCM + AAD) sem fallback silencioso para texto claro.
// - B1: minimização de `tempus.offline.session` (zero tokens e zero `user_metadata`/PII extra).
import { useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from './supabase';
import { carregarSessaoNativaSegura, ehAmbienteNativo } from './sessaoSegura';
import {
  PREFIXO_META_SYNC_CACHE,
  classificarEntradaCache,
  entradaCacheExpiradaPorTtl,
  inferirTabelaDeChaveCache,
  type MetadadoSincronizacaoCache,
  type TabelaCacheConhecida,
} from './politicaArmazenamento';
import {
  cifrarDadoLocal,
  decifrarDadoLocal,
  deveExigirCifragemNativa,
  ehEnvelopeCifrado,
  type EnvelopeCriptoV1,
  type MotivoErroCripto,
} from './criptoLocalNativa';
import {
  avaliarRecuperacaoRegistro,
  type DecisaoRecuperacaoRegistro,
  type EstadoChaveNativa,
  type TipoConteudoLocal,
} from './recuperacaoSegura';

const DB_NAME = 'dito-offline-v1';
const DB_VERSION = 1;
const STORE_CACHE = 'cache';
const STORE_FILA = 'fila';

export type TabelaSync = 'tasks' | 'xp_events' | 'settings' | 'itens' | 'cuidados_log';
export type OpSync = {
  seq?: number;
  uid: string;
  tabela: TabelaSync;
  op: 'insert' | 'update' | 'delete' | 'upsert';
  rowId?: string;
  numId?: number;
  dados?: Record<string, unknown>;
  dadosCifrados?: EnvelopeCriptoV1;
  createdAt: number;
};

export type StatusOffline = {
  online: boolean;
  pendentes: number;
  sincronizando: boolean;
  ultimaSync: number | null;
};

export type OpcoesSalvarCache = {
  sincronizadoComServidor?: boolean;
  tabela?: TabelaCacheConhecida;
  agora?: number;
};

// Fallback em memória caso IndexedDB esteja bloqueado (ex.: aba privada restrita).
const memCache = new Map<string, unknown>();
let memFila: OpSync[] = [];
let memSeq = 1;

let dbPromise: Promise<IDBDatabase | null> | null = null;
function abrirDB(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_CACHE)) db.createObjectStore(STORE_CACHE);
        if (!db.objectStoreNames.contains(STORE_FILA)) db.createObjectStore(STORE_FILA, { keyPath: 'seq', autoIncrement: true });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

async function lerRawCache(chave: string): Promise<unknown> {
  const db = await abrirDB();
  if (!db) return memCache.has(chave) ? memCache.get(chave) : null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_CACHE, 'readonly');
      const req = tx.objectStore(STORE_CACHE).get(chave);
      req.onsuccess = () => resolve(req.result !== undefined ? req.result : null);
      req.onerror = () => resolve(memCache.has(chave) ? memCache.get(chave) : null);
    } catch {
      resolve(memCache.has(chave) ? memCache.get(chave) : null);
    }
  });
}

async function gravarRawCache(chave: string, valor: unknown): Promise<boolean> {
  const db = await abrirDB();
  if (!db) {
    memCache.set(chave, valor);
    return true;
  }
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_CACHE, 'readwrite');
      tx.objectStore(STORE_CACHE).put(valor, chave);
      tx.oncomplete = () => {
        memCache.set(chave, valor);
        resolve(true);
      };
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

async function apagarRawCache(chave: string): Promise<boolean> {
  memCache.delete(chave);
  const db = await abrirDB();
  if (!db) return true;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_CACHE, 'readwrite');
      tx.objectStore(STORE_CACHE).delete(chave);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

async function listarChavesRawCache(): Promise<string[]> {
  const chaves = new Set<string>(Array.from(memCache.keys()));
  const db = await abrirDB();
  if (!db) return Array.from(chaves);
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_CACHE, 'readonly');
      const req = tx.objectStore(STORE_CACHE).getAllKeys();
      req.onsuccess = () => {
        const res = (req.result as unknown[]) || [];
        for (const k of res) {
          if (typeof k === 'string') chaves.add(k);
        }
        resolve(Array.from(chaves));
      };
      req.onerror = () => resolve(Array.from(chaves));
    } catch {
      resolve(Array.from(chaves));
    }
  });
}

function chaveMetaSync(chave: string): string {
  return `${PREFIXO_META_SYNC_CACHE}${chave}`;
}

export async function lerMetadadoCache(chave: string): Promise<MetadadoSincronizacaoCache | null> {
  const raw = await lerRawCache(chaveMetaSync(chave));
  if (!raw || typeof raw !== 'object') return null;
  const m = raw as Partial<MetadadoSincronizacaoCache>;
  if (m.v !== 1 || typeof m.uid !== 'string' || typeof m.chave !== 'string') return null;
  return m as MetadadoSincronizacaoCache;
}

function emitirDecisaoRecuperacaoLocal(params: {
  id: string;
  uidDono: string;
  tipo: TipoConteudoLocal;
  comprovadamenteSincronizado?: boolean;
  motivoErro: MotivoErroCripto;
  detalhe?: string;
}): DecisaoRecuperacaoRegistro {
  const det = String(params.detalhe || '').toLowerCase();
  const tempIndisp = det.includes('temporariamente') || det.includes('-25308') || det.includes('locked');
  const estadoChave: EstadoChaveNativa = tempIndisp ? 'temporariamente_indisponivel' : 'ausente_ou_invalida';
  const decisao = avaliarRecuperacaoRegistro(
    {
      id: params.id,
      uidDono: params.uidDono,
      tipo: params.tipo,
      cifrado: true,
      comprovadamenteSincronizado: params.comprovadamenteSincronizado,
    },
    {
      uidAtivo: uidContagemAtivo || params.uidDono,
      online: !estaOffline(),
      sessaoOnlineConfirmada: !estaOffline(),
      estadoChave,
      causa: tempIndisp ? 'chave_temporariamente_indisponivel' : 'chave_ausente_ou_invalida',
    },
  );
  if (typeof window !== 'undefined') {
    try {
      window.dispatchEvent(new CustomEvent('tempus-recuperacao-alerta', { detail: decisao }));
    } catch { /* ignora */ }
  }
  return decisao;
}

export async function lerCache<T>(chave: string, opts?: { agora?: number }): Promise<T | null> {
  const raw = await lerRawCache(chave);
  if (raw === null || raw === undefined) return null;

  // M2: verifica TTL exclusivamente para cópias de leitura comprovadamente sincronizadas e sem pendência.
  const info = inferirTabelaDeChaveCache(chave);
  const meta = info.uid && info.tabela ? await lerMetadadoCache(chave) : null;
  let temPendencia = false;
  if (info.uid && info.tabela) {
    const tabelaSync = info.tabela === 'events' ? undefined : (info.tabela as TabelaSync);
    temPendencia = tabelaSync ? await temPendenciasTabela(info.uid, tabelaSync) : false;
    if (entradaCacheExpiradaPorTtl(chave, meta, temPendencia, opts?.agora)) {
      await apagarCache(chave);
      return null;
    }
  }

  // Opção C: se o registro estiver em envelope AES-256-GCM, decifra validando conta ativa, geração e AAD.
  if (ehEnvelopeCifrado(raw)) {
    const uidEsperado = info.uid || raw.uid;
    const dec = await decifrarDadoLocal<T>({
      uidEsperado,
      idEsperado: chave,
      tipoEsperado: 'cache',
      envelope: raw,
    });
    if (!dec.ok) {
      if (dec.motivo === 'chave_ausente_ou_bloqueada' || dec.motivo === 'cofre_indisponivel') {
        const categoria = classificarEntradaCache(chave, meta, temPendencia);
        emitirDecisaoRecuperacaoLocal({
          id: chave,
          uidDono: uidEsperado,
          tipo: categoria === 'copia_recuperavel' ? 'copia_recuperavel' : 'pendencia_offline',
          comprovadamenteSincronizado: categoria === 'copia_recuperavel',
          motivoErro: dec.motivo,
          detalhe: dec.detalhe,
        });
      }
      return null;
    }
    return dec.dados;
  }

  return raw as T;
}

export async function salvarCache<T>(chave: string, valor: T, opts?: OpcoesSalvarCache): Promise<void> {
  const info = inferirTabelaDeChaveCache(chave);
  const agora = typeof opts?.agora === 'number' ? opts.agora : Date.now();
  const sincronizado = Boolean(opts?.sincronizadoComServidor);

  let payloadPersistir: unknown = valor;
  if (deveExigirCifragemNativa() && info.uid) {
    const enc = await cifrarDadoLocal<T>({
      uid: info.uid,
      id: chave,
      tipo: 'cache',
      dados: valor,
    });
    if (!enc.ok) {
      // Fail-closed (Opção C): NUNCA faz fallback silencioso gravando novos dados sensíveis em texto claro.
      // Preserva eventual cópia anterior sem sobrescrever.
      return;
    }
    payloadPersistir = enc.dados;
  }

  const gravou = await gravarRawCache(chave, payloadPersistir);
  if (!gravou) return;

  if (info.uid) {
    const meta: MetadadoSincronizacaoCache = {
      v: 1,
      uid: info.uid,
      chave,
      tabela: opts?.tabela ?? info.tabela,
      sincronizadoComServidor: sincronizado,
      origem: sincronizado ? 'servidor' : 'local_otimista',
      sincronizadoEm: sincronizado ? Math.floor(agora) : null,
      atualizadoEm: Math.floor(agora),
    };
    await gravarRawCache(chaveMetaSync(chave), meta);
  }
}

export async function apagarCache(chave: string): Promise<void> {
  await apagarRawCache(chave);
  await apagarRawCache(chaveMetaSync(chave));
}

/**
 * Limpeza seletiva segura da Opção A (Tarefa 1.6.3):
 * Remove APENAS cópias de leitura em `dito-offline-v1/cache` pertencentes ao `uid` informado
 * que sejam COMPROVADAMENTE sincronizadas e recuperáveis do servidor (metadado explícito + zero pendência na tabela).
 * NUNCA remove `fila`, entradas não confirmadas, ou dados de outras contas.
 * Tolerante a falhas de IndexedDB/quota.
 */
export async function limparCacheRecuperavelConta(
  uid: string | null | undefined,
): Promise<{ removidas: number; preservadas: number; falhaParcial: boolean }> {
  const uidLimpo = String(uid || '').trim();
  if (!uidLimpo) return { removidas: 0, preservadas: 0, falhaParcial: false };

  let removidas = 0;
  let preservadas = 0;
  let falhaParcial = false;

  try {
    const prefixo = `${uidLimpo}:`;
    const [chaves, todasOps] = await Promise.all([listarChavesRawCache(), lerTodasOps()]);
    const tabelasComPendencia = new Set<string>(
      todasOps.filter((x) => x.uid === uidLimpo).map((x) => x.tabela),
    );

    for (const chave of chaves) {
      if (chave.startsWith(PREFIXO_META_SYNC_CACHE)) continue;
      if (!chave.startsWith(prefixo)) continue;

      const info = inferirTabelaDeChaveCache(chave);
      const meta = await lerMetadadoCache(chave);
      const temPendencia = Boolean(info.tabela && tabelasComPendencia.has(info.tabela));
      const categoria = classificarEntradaCache(chave, meta, temPendencia);

      if (categoria === 'copia_recuperavel') {
        const okDados = await apagarRawCache(chave);
        const okMeta = await apagarRawCache(chaveMetaSync(chave));
        if (okDados && okMeta) {
          removidas += 1;
        } else {
          falhaParcial = true;
          preservadas += 1;
        }
      } else {
        preservadas += 1;
      }
    }
  } catch {
    falhaParcial = true;
  }

  return { removidas, preservadas, falhaParcial };
}

// Snapshot mínimo da sessão para hidratar a interface offline sem duplicar credenciais nem PII extra (B1).
// Regra absoluta (Web, PWA, Desktop, iOS e Android): NUNCA grava access_token, refresh_token ou user_metadata aqui.
const SESSAO_KEY = 'tempus.offline.session';
export function salvarSessaoOffline(s: Session | null) {
  try {
    if (!s?.user?.id) { localStorage.removeItem(SESSAO_KEY); return; }
    localStorage.setItem(SESSAO_KEY, JSON.stringify({
      v: 2,
      user: {
        id: s.user.id,
        email: s.user.email ?? null,
      },
      expires_at: s.expires_at ?? null,
    }));
  } catch { /* sem espaço */ }
}

export function lerSessaoOffline(): Session | null {
  try {
    const raw = localStorage.getItem(SESSAO_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<Session> & {
      v?: number;
      access_token?: string;
      refresh_token?: string;
      user?: { id?: string; email?: string | null; user_metadata?: unknown };
    };
    if (!parsed?.user?.id) return null;
    // Higieniza automaticamente eventual snapshot legado que continha tokens ou user_metadata (B1).
    if (parsed.access_token || parsed.refresh_token || parsed.user.user_metadata !== undefined || parsed.v !== 2) {
      salvarSessaoOffline({
        user: { id: parsed.user.id, email: parsed.user.email ?? undefined },
        expires_at: parsed.expires_at,
      } as Session);
    }
    return {
      user: { id: parsed.user.id, email: parsed.user.email ?? undefined },
      expires_at: parsed.expires_at,
    } as Session;
  } catch {
    return null;
  }
}

// Remove do cache em memória qualquer chave que não pertença à conta ativa (evita vazamento entre contas).
export function limparMemoriaCacheOutrosUsuarios(uidAtivo: string | null | undefined) {
  const prefixo = uidAtivo ? `${uidAtivo}:` : null;
  const prefixoMeta = uidAtivo ? `${PREFIXO_META_SYNC_CACHE}${uidAtivo}:` : null;
  for (const chave of Array.from(memCache.keys())) {
    if (!prefixo || (!chave.startsWith(prefixo) && (!prefixoMeta || !chave.startsWith(prefixoMeta)))) {
      memCache.delete(chave);
    }
  }
}

export function estaOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

export function ehErroRede(err: unknown): boolean {
  if (estaOffline()) return true;
  if (!err) return false;
  const msg = String((err as { message?: string; details?: string; code?: string })?.message || err || '').toLowerCase();
  const details = String((err as { details?: string })?.details || '').toLowerCase();
  const texto = `${msg} ${details}`;
  return (
    texto.includes('failed to fetch') ||
    texto.includes('networkerror') ||
    texto.includes('network request failed') ||
    texto.includes('load failed') ||
    texto.includes('fetch') && texto.includes('error') ||
    texto.includes('internet') ||
    texto.includes('offline') ||
    texto.includes('err_connection') ||
    texto.includes('err_name_not_resolved') ||
    texto.includes('aborterror') ||
    texto.includes('timeout') ||
    texto.includes('status 0')
  );
}

export function gerarUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

// ===== Estado reativo da conectividade e da fila =====
let estado: StatusOffline = {
  online: typeof navigator === 'undefined' ? true : navigator.onLine !== false,
  pendentes: 0,
  sincronizando: false,
  ultimaSync: null,
};
const ouvintes = new Set<() => void>();
const avisar = (patch?: Partial<StatusOffline>) => {
  if (patch) estado = { ...estado, ...patch };
  ouvintes.forEach((f) => f());
};

export function lerStatusOffline(): StatusOffline {
  return estado;
}

export function useStatusOffline() {
  const [, setV] = useState(0);
  useEffect(() => {
    const f = () => setV((v) => v + 1);
    ouvintes.add(f);
    return () => { ouvintes.delete(f); };
  }, []);
  return { ...estado, sincronizarAgora: () => sincronizarFila() };
}

// ===== Operações da fila (IndexedDB) =====
async function lerTodasOpsRaw(): Promise<OpSync[]> {
  const db = await abrirDB();
  if (!db) return [...memFila];
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_FILA, 'readonly');
      const req = tx.objectStore(STORE_FILA).getAll();
      req.onsuccess = () => resolve((req.result as OpSync[]) || []);
      req.onerror = () => resolve([...memFila]);
    } catch {
      resolve([...memFila]);
    }
  });
}

async function lerTodasOps(): Promise<OpSync[]> {
  return lerTodasOpsRaw();
}

function idLogicoOp(op: OpSync): string {
  return `fila:${op.uid}:${op.tabela}:${op.op}:${op.rowId || op.numId || op.createdAt}`;
}

async function prepararOpParaPersistencia(op: OpSync): Promise<OpSync | null> {
  if (!deveExigirCifragemNativa() || !op.dados) return op;
  const enc = await cifrarDadoLocal<Record<string, unknown>>({
    uid: op.uid,
    id: idLogicoOp(op),
    tipo: 'fila',
    dados: op.dados,
  });
  if (!enc.ok) {
    // Fail-closed (Opção C): não grava nova pendência sensível em texto claro silenciosamente.
    return null;
  }
  const copia: OpSync = { ...op, dadosCifrados: enc.dados };
  delete copia.dados;
  return copia;
}

async function resolverDadosOpParaEnvio(op: OpSync, uidSessao: string): Promise<OpSync | null> {
  if (!op.dadosCifrados) return op;
  const dec = await decifrarDadoLocal<Record<string, unknown>>({
    uidEsperado: uidSessao,
    idEsperado: op.dadosCifrados.id,
    tipoEsperado: 'fila',
    envelope: op.dadosCifrados,
  });
  if (!dec.ok) {
    if (dec.motivo === 'chave_ausente_ou_bloqueada' || dec.motivo === 'cofre_indisponivel') {
      // Pendência offline NUNCA é apagada automaticamente; registra decisão segura de preservação.
      emitirDecisaoRecuperacaoLocal({
        id: op.dadosCifrados.id,
        uidDono: op.uid,
        tipo: 'pendencia_offline',
        comprovadamenteSincronizado: false,
        motivoErro: dec.motivo,
        detalhe: dec.detalhe,
      });
    }
    return null;
  }
  return { ...op, dados: dec.dados };
}

async function salvarOp(op: OpSync): Promise<boolean> {
  const preparada = await prepararOpParaPersistencia(op);
  if (!preparada) return false;
  const db = await abrirDB();
  if (!db) {
    if (preparada.seq != null) {
      const idx = memFila.findIndex((x) => x.seq === preparada.seq);
      if (idx >= 0) memFila[idx] = preparada; else memFila.push(preparada);
    } else {
      memFila.push({ ...preparada, seq: memSeq++ });
    }
    return true;
  }
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_FILA, 'readwrite');
      tx.objectStore(STORE_FILA).put(preparada);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

async function removerOp(seq: number): Promise<void> {
  memFila = memFila.filter((x) => x.seq !== seq);
  const db = await abrirDB();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_FILA, 'readwrite');
      tx.objectStore(STORE_FILA).delete(seq);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

let uidContagemAtivo: string | null = null;

async function atualizarContagem(uidOverride?: string | null): Promise<number> {
  const uid = uidOverride !== undefined ? uidOverride : uidContagemAtivo;
  const todas = await lerTodasOps();
  const count = uid ? todas.filter((x) => x.uid === uid).length : 0;
  avisar({ pendentes: count });
  return count;
}

export async function definirContaAtivaOffline(uid: string | null | undefined): Promise<number> {
  uidContagemAtivo = uid ? String(uid).trim() : null;
  limparMemoriaCacheOutrosUsuarios(uidContagemAtivo);
  return atualizarContagem(uidContagemAtivo);
}

export async function temPendenciasTabela(uid: string, tabela?: TabelaSync): Promise<boolean> {
  const todas = await lerTodasOps();
  return todas.some((x) => x.uid === uid && (!tabela || x.tabela === tabela));
}

export async function contarPendenciasConta(uid: string): Promise<number> {
  if (!uid) return 0;
  const todas = await lerTodasOps();
  return todas.filter((x) => x.uid === uid).length;
}

export function resetarEstadoMemoriaOfflineParaTeste(): void {
  memCache.clear();
  memFila = [];
  memSeq = 1;
  uidContagemAtivo = null;
  estado = {
    online: typeof navigator === 'undefined' ? true : navigator.onLine !== false,
    pendentes: 0,
    sincronizando: false,
    ultimaSync: null,
  };
}

// Enfileira com compactação inteligente:
// - criar + editar offline vira um único insert atualizado;
// - criar + apagar offline se anulam;
// - múltiplos updates no mesmo item ou settings viram um único update.
export async function enfileirar(op: Omit<OpSync, 'seq' | 'createdAt'>): Promise<void> {
  const todas = await lerTodasOps();
  const agora = Date.now();

  if (op.tabela === 'settings') {
    for (const x of todas) {
      if (x.uid === op.uid && x.tabela === 'settings' && x.seq != null) await removerOp(x.seq);
    }
    await salvarOp({ ...op, createdAt: agora });
    await atualizarContagem();
    return;
  }

  if (op.tabela === 'cuidados_log') {
    if (op.op === 'delete' && op.numId != null && op.numId < 0) {
      // Criado e desfeito offline antes de sincronizar: cancela o insert local.
      for (const x of todas) {
        if (x.uid === op.uid && x.tabela === 'cuidados_log' && x.op === 'insert' && x.numId === op.numId && x.seq != null) {
          await removerOp(x.seq);
        }
      }
      await atualizarContagem();
      return;
    }
    await salvarOp({ ...op, createdAt: agora });
    await atualizarContagem();
    return;
  }

  if ((op.tabela === 'tasks' || op.tabela === 'itens') && op.rowId) {
    const mesmas = todas.filter((x) => x.uid === op.uid && x.tabela === op.tabela && x.rowId === op.rowId);
    const ins = mesmas.find((x) => x.op === 'insert' || x.op === 'upsert');
    if (op.op === 'update') {
      if (ins && ins.seq != null) {
        const insResolvida = ins.dadosCifrados ? await resolverDadosOpParaEnvio(ins, op.uid) : ins;
        if (insResolvida) {
          await salvarOp({ ...insResolvida, dadosCifrados: undefined, dados: { ...(insResolvida.dados || {}), ...(op.dados || {}) } });
          await atualizarContagem();
          return;
        }
      }
      const upd = mesmas.find((x) => x.op === 'update');
      if (upd && upd.seq != null) {
        const updResolvida = upd.dadosCifrados ? await resolverDadosOpParaEnvio(upd, op.uid) : upd;
        if (updResolvida) {
          await salvarOp({ ...updResolvida, dadosCifrados: undefined, dados: { ...(updResolvida.dados || {}), ...(op.dados || {}) }, createdAt: agora });
          await atualizarContagem();
          return;
        }
      }
    }
    if (op.op === 'delete') {
      if (ins) {
        for (const x of mesmas) if (x.seq != null) await removerOp(x.seq);
        await atualizarContagem();
        return;
      }
      for (const x of mesmas) if (x.seq != null) await removerOp(x.seq);
    }
  }

  await salvarOp({ ...op, createdAt: agora });
  await atualizarContagem();
}

// ===== Envio de cada item da fila para o Supabase =====
async function executarOp(op: OpSync): Promise<{ ok: boolean; rede?: boolean }> {
  try {
    if (op.tabela === 'tasks') {
      if (op.op === 'insert' || op.op === 'upsert') {
        const { error } = await supabase.from('tasks').upsert(op.dados || {}, { onConflict: 'id' });
        if (error) return { ok: false, rede: ehErroRede(error) };
        return { ok: true };
      }
      if (op.op === 'update' && op.rowId) {
        const { error } = await supabase.from('tasks').update(op.dados || {}).eq('id', op.rowId);
        if (error) return { ok: false, rede: ehErroRede(error) };
        return { ok: true };
      }
      if (op.op === 'delete' && op.rowId) {
        const { error } = await supabase.from('tasks').delete().eq('id', op.rowId);
        if (error) return { ok: false, rede: ehErroRede(error) };
        return { ok: true };
      }
    }

    if (op.tabela === 'xp_events') {
      const { error } = await supabase.from('xp_events').upsert(op.dados || {}, { onConflict: 'id' });
      if (error) return { ok: false, rede: ehErroRede(error) };
      return { ok: true };
    }

    if (op.tabela === 'settings') {
      const { error } = await supabase.from('settings').upsert(op.dados || {}, { onConflict: 'user_id' });
      if (error) return { ok: false, rede: ehErroRede(error) };
      return { ok: true };
    }

    if (op.tabela === 'itens') {
      if (op.op === 'insert' || op.op === 'upsert') {
        const { error } = await supabase.from('itens').upsert(op.dados || {}, { onConflict: 'id' });
        if (error) return { ok: false, rede: ehErroRede(error) };
        return { ok: true };
      }
      if (op.op === 'update' && op.rowId) {
        const { error } = await supabase.from('itens').update(op.dados || {}).eq('id', op.rowId);
        if (error) return { ok: false, rede: ehErroRede(error) };
        return { ok: true };
      }
      if (op.op === 'delete' && op.rowId) {
        const { error } = await supabase.from('itens').delete().eq('id', op.rowId);
        if (error) return { ok: false, rede: ehErroRede(error) };
        return { ok: true };
      }
    }

    if (op.tabela === 'cuidados_log') {
      if (op.op === 'insert') {
        const { error } = await supabase.from('cuidados_log').insert(op.dados || {});
        if (error) return { ok: false, rede: ehErroRede(error) };
        return { ok: true };
      }
      if (op.op === 'delete' && op.numId != null && op.numId > 0) {
        const { error } = await supabase.from('cuidados_log').delete().eq('id', op.numId);
        if (error) return { ok: false, rede: ehErroRede(error) };
        return { ok: true };
      }
    }

    return { ok: true };
  } catch (e) {
    return { ok: false, rede: ehErroRede(e) };
  }
}

let syncEmCurso: Promise<boolean> | null = null;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let retryAtraso = 10000;

export async function revalidarPermissaoSync(
  accessToken: string,
  fetchFn: typeof fetch = fetch
): Promise<{ autorizado: boolean; rede?: boolean }> {
  if (!accessToken) return { autorizado: false };
  try {
    const r = await fetchFn('/api/acesso', {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (r.status === 401 || r.status === 403) return { autorizado: false };
    if (!r.ok) return { autorizado: false, rede: r.status >= 500 };
    const j = await r.json();
    return { autorizado: Boolean(j?.aprovado) };
  } catch (e) {
    return { autorizado: false, rede: ehErroRede(e) };
  }
}

export async function sincronizarFila(
  uidFiltro?: string,
  opts?: {
    revalidarFn?: (token: string) => Promise<{ autorizado: boolean; rede?: boolean }>;
    obterSessaoFn?: () => Promise<Session | null>;
    executarOpFn?: (op: OpSync) => Promise<{ ok: boolean; rede?: boolean }>;
  }
): Promise<boolean> {
  if (estaOffline()) {
    avisar({ online: false });
    return false;
  }
  if (syncEmCurso) return syncEmCurso;

  syncEmCurso = (async () => {
    // Garante sessão renovada e identifica a conta ativa antes de selecionar qualquer operação pendente.
    let sessaoAtiva: Session | null = null;
    try {
      if (opts?.obterSessaoFn) {
        sessaoAtiva = await opts.obterSessaoFn();
      } else {
        const { data } = await supabase.auth.getSession();
        sessaoAtiva = data.session;
        if (!sessaoAtiva) {
          if (ehAmbienteNativo()) {
            const nat = await carregarSessaoNativaSegura();
            if (nat.sessao?.refresh_token) {
              const res = await supabase.auth.setSession({ access_token: nat.sessao.access_token, refresh_token: nat.sessao.refresh_token });
              sessaoAtiva = res.data.session;
            }
          }
        } else if (sessaoAtiva.expires_at && sessaoAtiva.expires_at * 1000 < Date.now() + 30000) {
          const res = await supabase.auth.refreshSession();
          sessaoAtiva = res.data.session || sessaoAtiva;
        }
      }
    } catch (e) {
      if (ehErroRede(e)) {
        agendarRetry();
        return false;
      }
    }

    if (!sessaoAtiva?.user?.id || !sessaoAtiva.access_token) {
      return false;
    }

    const uidSessao = sessaoAtiva.user.id;
    // Isolamento rigoroso: nunca sincroniza operações de outra conta que não seja a sessão autenticada atual.
    if (uidFiltro && uidFiltro !== uidSessao) {
      return false;
    }

    const todas = await lerTodasOps();
    const alvo = todas.filter((x) => x.uid === uidSessao);
    if (!alvo.length) {
      // M5: nunca vaza a contagem de pendências de outra conta quando a conta ativa tem 0 operações.
      avisar({ pendentes: 0, sincronizando: false });
      return true;
    }

    // Revalida permissões no servidor ANTES de subir alterações pendentes feitas offline.
    const perm = await (opts?.revalidarFn ? opts.revalidarFn(sessaoAtiva.access_token) : revalidarPermissaoSync(sessaoAtiva.access_token));
    if (!perm.autorizado) {
      avisar({ sincronizando: false });
      if (perm.rede) agendarRetry();
      return false;
    }

    avisar({ sincronizando: true });
    let enviadas = 0;
    const tasksAfetadas = new Set<string>();
    const tasksDeletadas = new Set<string>();
    let parouPorRede = false;

    for (const opRaw of alvo) {
      // Aborta imediatamente se a conta ativa mudou ou saiu no meio da sincronização.
      if (uidContagemAtivo && uidContagemAtivo !== uidSessao) break;
      if (estaOffline()) { parouPorRede = true; break; }

      // Se a operação estiver cifrada (Opção C), decifra exigindo conta ativa e chave válida;
      // em falha de cofre/chave, preserva na fila sem descartar silenciosamente.
      const op = opRaw.dadosCifrados ? await resolverDadosOpParaEnvio(opRaw, uidSessao) : opRaw;
      if (!op) {
        parouPorRede = true;
        break;
      }

      const r = await (opts?.executarOpFn ? opts.executarOpFn(op) : executarOp(op));
      if (r.ok) {
        // Somente consome a operação da fila após confirmação explícita do backend.
        if (op.seq != null) await removerOp(op.seq);
        enviadas += 1;
        if (op.tabela === 'tasks' && op.rowId) {
          if (op.op === 'delete') tasksDeletadas.add(op.rowId);
          else tasksAfetadas.add(op.rowId);
        }
      } else if (r.rede) {
        parouPorRede = true;
        break;
      } else {
        // Erro definitivo (ex.: registro já apagado em outro aparelho): remove para não travar a fila.
        console.warn('[offline] descartando operação inválida:', op.tabela, op.op);
        if (op.seq != null) await removerOp(op.seq);
      }
    }

    const restantes = await atualizarContagem(uidContagemAtivo ?? uidSessao);
    avisar({ sincronizando: false, ultimaSync: enviadas > 0 ? Date.now() : estado.ultimaSync });

    if (parouPorRede && restantes > 0) {
      agendarRetry();
      return false;
    }

    retryAtraso = 10000;
    if (enviadas > 0 && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('tempus-sincronizado', {
        detail: { enviadas, tasksAfetadas: [...tasksAfetadas], tasksDeletadas: [...tasksDeletadas] },
      }));
      window.dispatchEvent(new Event('tempus-recarregar'));
      window.dispatchEvent(new Event('tempus-cuidados'));
      window.dispatchEvent(new CustomEvent('tempus-toast', {
        detail: { text: enviadas === 1 ? 'Sincronizado! 1 alteração salva na nuvem.' : `Sincronizado! ${enviadas} alterações salvas na nuvem.` },
      }));
    }
    return restantes === 0;
  })().finally(() => {
    syncEmCurso = null;
  });

  return syncEmCurso;
}

function agendarRetry() {
  if (retryTimer) return;
  const atraso = retryAtraso;
  retryAtraso = Math.min(60000, retryAtraso * 2);
  retryTimer = setTimeout(() => {
    retryTimer = null;
    if (!estaOffline()) sincronizarFila();
  }, atraso);
}

let monitorLigado = false;
export function iniciarMonitorOffline() {
  if (monitorLigado || typeof window === 'undefined') return;
  monitorLigado = true;
  atualizarContagem();

  const aoFicarOnline = () => {
    avisar({ online: true });
    retryAtraso = 10000;
    sincronizarFila();
  };
  const aoFicarOffline = () => {
    avisar({ online: false, sincronizando: false });
  };
  const aoVoltar = () => {
    const on = !estaOffline();
    if (on !== estado.online) avisar({ online: on });
    if (on && estado.pendentes > 0) sincronizarFila();
  };

  window.addEventListener('online', aoFicarOnline);
  window.addEventListener('offline', aoFicarOffline);
  window.addEventListener('focus', aoVoltar);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') aoVoltar();
  });
}
