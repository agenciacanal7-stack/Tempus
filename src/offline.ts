// Motor offline do Dito: guarda uma cópia local dos dados (IndexedDB) e enfileira
// qualquer alteração feita sem internet para sincronizar sozinho assim que voltar.
import { useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from './supabase';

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
  createdAt: number;
};

export type StatusOffline = {
  online: boolean;
  pendentes: number;
  sincronizando: boolean;
  ultimaSync: number | null;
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

export async function lerCache<T>(chave: string): Promise<T | null> {
  const db = await abrirDB();
  if (!db) return (memCache.get(chave) as T | undefined) ?? null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_CACHE, 'readonly');
      const req = tx.objectStore(STORE_CACHE).get(chave);
      req.onsuccess = () => resolve((req.result as T | undefined) ?? null);
      req.onerror = () => resolve((memCache.get(chave) as T | undefined) ?? null);
    } catch {
      resolve((memCache.get(chave) as T | undefined) ?? null);
    }
  });
}

export async function salvarCache<T>(chave: string, valor: T): Promise<void> {
  memCache.set(chave, valor);
  const db = await abrirDB();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_CACHE, 'readwrite');
      tx.objectStore(STORE_CACHE).put(valor, chave);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function apagarCache(chave: string): Promise<void> {
  memCache.delete(chave);
  const db = await abrirDB();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_CACHE, 'readwrite');
      tx.objectStore(STORE_CACHE).delete(chave);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

// Snapshot leve da sessão para o app abrir offline sem mandar para a tela de login.
const SESSAO_KEY = 'tempus.offline.session';
export function salvarSessaoOffline(s: Session | null) {
  try {
    if (!s) { localStorage.removeItem(SESSAO_KEY); return; }
    localStorage.setItem(SESSAO_KEY, JSON.stringify({
      user: s.user,
      access_token: s.access_token,
      refresh_token: s.refresh_token,
      expires_at: s.expires_at,
      token_type: s.token_type,
    }));
  } catch { /* sem espaço */ }
}

export function lerSessaoOffline(): Session | null {
  try {
    const raw = localStorage.getItem(SESSAO_KEY);
    if (!raw) return null;
    const s = JSON.parse(raw) as Session;
    return s?.user?.id ? s : null;
  } catch {
    return null;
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
async function lerTodasOps(): Promise<OpSync[]> {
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

async function salvarOp(op: OpSync): Promise<void> {
  const db = await abrirDB();
  if (!db) {
    if (op.seq != null) {
      const idx = memFila.findIndex((x) => x.seq === op.seq);
      if (idx >= 0) memFila[idx] = op; else memFila.push(op);
    } else {
      memFila.push({ ...op, seq: memSeq++ });
    }
    return;
  }
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_FILA, 'readwrite');
      tx.objectStore(STORE_FILA).put(op);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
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

async function atualizarContagem(): Promise<number> {
  const todas = await lerTodasOps();
  avisar({ pendentes: todas.length });
  return todas.length;
}

export async function temPendenciasTabela(uid: string, tabela?: TabelaSync): Promise<boolean> {
  const todas = await lerTodasOps();
  return todas.some((x) => x.uid === uid && (!tabela || x.tabela === tabela));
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
        await salvarOp({ ...ins, dados: { ...(ins.dados || {}), ...(op.dados || {}) } });
        await atualizarContagem();
        return;
      }
      const upd = mesmas.find((x) => x.op === 'update');
      if (upd && upd.seq != null) {
        await salvarOp({ ...upd, dados: { ...(upd.dados || {}), ...(op.dados || {}) }, createdAt: agora });
        await atualizarContagem();
        return;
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

export async function sincronizarFila(uidFiltro?: string): Promise<boolean> {
  if (estaOffline()) {
    avisar({ online: false });
    return false;
  }
  if (syncEmCurso) return syncEmCurso;

  syncEmCurso = (async () => {
    const todas = await lerTodasOps();
    const alvo = uidFiltro ? todas.filter((x) => x.uid === uidFiltro) : todas;
    if (!alvo.length) {
      avisar({ pendentes: todas.length, sincronizando: false });
      return true;
    }

    // Garante sessão renovada antes de subir alterações feitas offline.
    try {
      const { data } = await supabase.auth.getSession();
      if (!data.session) {
        const saved = lerSessaoOffline();
        if (saved?.refresh_token) {
          await supabase.auth.setSession({ access_token: saved.access_token, refresh_token: saved.refresh_token });
        } else {
          return false;
        }
      } else if (data.session.expires_at && data.session.expires_at * 1000 < Date.now() + 30000) {
        await supabase.auth.refreshSession();
      }
    } catch (e) {
      if (ehErroRede(e)) {
        agendarRetry();
        return false;
      }
    }

    avisar({ sincronizando: true });
    let enviadas = 0;
    const tasksAfetadas = new Set<string>();
    const tasksDeletadas = new Set<string>();
    let parouPorRede = false;

    for (const op of alvo) {
      if (estaOffline()) { parouPorRede = true; break; }
      const r = await executarOp(op);
      if (r.ok) {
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

    const restantes = await atualizarContagem();
    avisar({ sincronizando: false, ultimaSync: enviadas > 0 ? Date.now() : estado.ultimaSync });

    if (parouPorRede && restantes > 0) {
      agendarRetry();
      return false;
    }

    retryAtraso = 10000;
    if (enviadas > 0) {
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
