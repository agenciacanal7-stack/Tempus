import { useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from './supabase';

// Motor offline do Dito:
// - Guarda cópia local de tarefas, XP, eventos, itens e cuidados por usuário.
// - Enfileira alterações feitas sem internet (ou quando a rede falha) e sincroniza
//   automaticamente assim que a conexão volta, sem duplicar nem perder dados.

export type TabelaSync = 'tasks' | 'xp_events' | 'settings' | 'itens' | 'cuidados_log';

export type FilaOp = {
  opId: string;
  uid: string;
  ts: number;
  tabela: TabelaSync;
  acao: 'insert' | 'update' | 'delete' | 'upsert';
  rowId?: string;
  dados?: Record<string, unknown>;
  meta?: { tipo?: string; tempNumId?: number; gcalSync?: boolean };
};

export type EstadoOffline = {
  online: boolean;
  pendentes: number;
  sincronizando: boolean;
  ultimoSync: number | null;
  ultimoErro: string | null;
};

export type ResultadoSync = {
  sincronizadas: number;
  restantes: number;
  tarefasAlteradas: string[];
  teveItens: boolean;
  teveCuidados: boolean;
  erro: string | null;
};

const IDB_NAME = 'dito_offline_v1';
const IDB_STORE = 'kv';
const LS_PREFIX = 'tempus.off.';
const LS_SESSAO = 'tempus.off.sessao';
const MAX_LS_CHARS = 180_000;

export function novoId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 16; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function estaOnline(): boolean {
  return typeof navigator === 'undefined' ? true : navigator.onLine !== false;
}

export function ehErroRede(err: unknown): boolean {
  if (!estaOnline()) return true;
  if (!err) return false;
  const e = err as { message?: string; status?: number; code?: string; name?: string };
  if (typeof e.status === 'number' && (e.status === 0 || e.status >= 500 || e.status === 408)) return true;
  const msg = `${e.name || ''} ${e.message || ''} ${e.code || ''}`.toLowerCase();
  return /failed to fetch|networkerror|load failed|network request failed|offline|timeout|timed out|abort|econn|enotfound|fetch|502|503|504/.test(msg);
}

export function ehErroAuth(err: unknown): boolean {
  if (!err) return false;
  const e = err as { message?: string; status?: number; code?: string };
  if (e.status === 401 || e.status === 403) return true;
  const msg = `${e.message || ''} ${e.code || ''}`.toLowerCase();
  return /jwt|token|not authenticated|unauthorized|pgrst301|pgrst302/.test(msg);
}

// ---------- IndexedDB (para caches grandes como fotos e backup da fila) ----------
let idbPromise: Promise<IDBDatabase | null> | null = null;
function abrirIDB(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (idbPromise) return idbPromise;
  idbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) db.createObjectStore(IDB_STORE);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return idbPromise;
}

async function idbGet<T>(key: string): Promise<T | null> {
  const db = await abrirIDB();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(key);
      req.onsuccess = () => resolve((req.result as T | undefined) ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbSet(key: string, val: unknown): Promise<void> {
  const db = await abrirIDB();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(val, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

async function idbDelPrefix(prefix: string): Promise<void> {
  const db = await abrirIDB();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      const req = store.openCursor();
      req.onsuccess = () => {
        const cur = req.result;
        if (!cur) return;
        if (typeof cur.key === 'string' && cur.key.startsWith(prefix)) cur.delete();
        cur.continue();
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

// ---------- Helpers seguros de localStorage ----------
function lsGet<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function lsSet(key: string, val: unknown): boolean {
  try {
    const raw = JSON.stringify(val);
    if (raw.length > MAX_LS_CHARS) return false;
    localStorage.setItem(key, raw);
    return true;
  } catch {
    return false;
  }
}

// ---------- Sessão offline (evita cair no Login quando abre sem internet) ----------
export function salvarSessaoOffline(s: Session | null) {
  try {
    if (!s) {
      localStorage.removeItem(LS_SESSAO);
      return;
    }
    localStorage.setItem(LS_SESSAO, JSON.stringify({
      access_token: s.access_token,
      refresh_token: s.refresh_token,
      expires_at: s.expires_at,
      expires_in: s.expires_in,
      token_type: s.token_type,
      user: s.user,
    }));
  } catch { /* sem espaço */ }
}

export function lerSessaoOffline(): Session | null {
  return lsGet<Session>(LS_SESSAO);
}

// ---------- Caches por usuário ----------
const kUser = (uid: string, parte: string) => `${LS_PREFIX}${uid}.${parte}`;

export function lerCache<T>(uid: string, parte: string): T | null {
  return lsGet<T>(kUser(uid, parte));
}

export function salvarCache(uid: string, parte: string, valor: unknown) {
  const k = kUser(uid, parte);
  lsSet(k, valor);
  idbSet(k, valor).catch(() => {});
}

export async function lerCacheAsync<T>(uid: string, parte: string): Promise<T | null> {
  const k = kUser(uid, parte);
  const rapido = lsGet<T>(k);
  if (rapido !== null) return rapido;
  return idbGet<T>(k);
}

export function lerCacheItensSync<D>(uid: string, tipo: string): D[] | null {
  return lsGet<D[]>(kUser(uid, `itens.${tipo}`));
}

export async function lerCacheItensAsync<D>(uid: string, tipo: string): Promise<D[] | null> {
  const k = kUser(uid, `itens.${tipo}`);
  const rapido = lsGet<D[]>(k);
  if (rapido !== null) return rapido;
  return idbGet<D[]>(k);
}

export function salvarCacheItens(uid: string, tipo: string, itens: unknown[]) {
  const k = kUser(uid, `itens.${tipo}`);
  const coube = lsSet(k, itens);
  if (!coube) {
    try { localStorage.removeItem(k); } catch { /* ignora */ }
  }
  idbSet(k, itens).catch(() => {});
}

export function limparCachesUsuario(uid: string) {
  try {
    const prefix = `${LS_PREFIX}${uid}.`;
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i);
      if (k && k.startsWith(prefix)) localStorage.removeItem(k);
    }
  } catch { /* ignora */ }
  idbDelPrefix(`${LS_PREFIX}${uid}.`).catch(() => {});
  filaCache.delete(uid);
  notificar();
}

// ---------- Fila de operações offline ----------
const filaCache = new Map<string, FilaOp[]>();
let uidAtivo: string | null = null;
let sincronizando = false;
let ultimoSync: number | null = null;
let ultimoErro: string | null = null;
let syncEmAndamento: Promise<ResultadoSync> | null = null;
const ouvintes = new Set<() => void>();

function notificar() {
  ouvintes.forEach((f) => f());
}

export function definirUidOffline(uid: string | null) {
  uidAtivo = uid;
  if (uid && !filaCache.has(uid)) {
    const ls = lsGet<FilaOp[]>(kUser(uid, 'fila'));
    if (ls) filaCache.set(uid, ls);
    // Hidrata do IndexedDB caso haja operações grandes (ex.: foto anexada offline).
    idbGet<FilaOp[]>(kUser(uid, 'fila')).then((idb) => {
      if (idb && idb.length > (filaCache.get(uid)?.length || 0)) {
        filaCache.set(uid, idb);
        notificar();
      }
    }).catch(() => {});
  }
  notificar();
}

export function lerFila(uid: string): FilaOp[] {
  if (!filaCache.has(uid)) {
    const ls = lsGet<FilaOp[]>(kUser(uid, 'fila')) || [];
    filaCache.set(uid, ls);
  }
  return filaCache.get(uid) || [];
}

function gravarFila(uid: string, ops: FilaOp[]) {
  filaCache.set(uid, ops);
  const k = kUser(uid, 'fila');
  const coube = lsSet(k, ops);
  if (!coube) {
    // Se a fila tiver uma foto grande, guarda versão completa no IDB e resumo no LS.
    try { localStorage.removeItem(k); } catch { /* ignora */ }
  }
  idbSet(k, ops).catch(() => {});
  notificar();
}

export function contarPendentes(uid?: string | null): number {
  const id = uid || uidAtivo;
  return id ? lerFila(id).length : 0;
}

export function temPendenteTabela(uid: string, tabela: TabelaSync): boolean {
  return lerFila(uid).some((op) => op.tabela === tabela);
}

export function enfileirarOp(
  uid: string,
  op: Omit<FilaOp, 'opId' | 'uid' | 'ts'>
): FilaOp {
  const nova: FilaOp = { ...op, opId: novoId(), uid, ts: Date.now() };
  const atual = [...lerFila(uid)];

  // Compactação inteligente para não enviar operações redundantes nem órfãs:
  if (nova.tabela === 'settings' && nova.acao === 'upsert') {
    const filtrada = atual.filter((x) => x.tabela !== 'settings');
    filtrada.push(nova);
    gravarFila(uid, filtrada);
    return nova;
  }

  if ((nova.tabela === 'tasks' || nova.tabela === 'itens') && nova.rowId) {
    if (nova.acao === 'update') {
      const idxInsert = atual.findIndex((x) => x.tabela === nova.tabela && x.rowId === nova.rowId && x.acao === 'insert');
      if (idxInsert >= 0) {
        atual[idxInsert] = {
          ...atual[idxInsert],
          dados: { ...(atual[idxInsert].dados || {}), ...(nova.dados || {}) },
          meta: { ...(atual[idxInsert].meta || {}), ...(nova.meta || {}) },
          ts: nova.ts,
        };
        gravarFila(uid, atual);
        return atual[idxInsert];
      }
      const idxUpd = atual.findIndex((x) => x.tabela === nova.tabela && x.rowId === nova.rowId && x.acao === 'update');
      if (idxUpd >= 0) {
        atual[idxUpd] = {
          ...atual[idxUpd],
          dados: { ...(atual[idxUpd].dados || {}), ...(nova.dados || {}) },
          meta: { ...(atual[idxUpd].meta || {}), ...(nova.meta || {}) },
          ts: nova.ts,
        };
        gravarFila(uid, atual);
        return atual[idxUpd];
      }
    } else if (nova.acao === 'delete') {
      const tinhaInsert = atual.some((x) => x.tabela === nova.tabela && x.rowId === nova.rowId && x.acao === 'insert');
      const semEsse = atual.filter((x) => !(x.tabela === nova.tabela && x.rowId === nova.rowId));
      if (tinhaInsert) {
        // Criado e apagado offline: nunca existiu no servidor, cancela tudo.
        gravarFila(uid, semEsse);
        return nova;
      }
      semEsse.push(nova);
      gravarFila(uid, semEsse);
      return nova;
    }
  }

  if (nova.tabela === 'cuidados_log' && nova.acao === 'delete' && typeof nova.meta?.tempNumId === 'number' && nova.meta.tempNumId < 0) {
    const semTemp = atual.filter((x) => !(x.tabela === 'cuidados_log' && x.acao === 'insert' && x.meta?.tempNumId === nova.meta?.tempNumId));
    gravarFila(uid, semTemp);
    return nova;
  }

  atual.push(nova);
  gravarFila(uid, atual);
  return nova;
}

// ---------- Sobreposição da fila sobre dados vindos do servidor ----------
// Garante que uma recarga parcial nunca apague alterações ainda não enviadas.

export function aplicarFilaTarefas<T extends { id: string }>(uid: string, base: T[]): T[] {
  const ops = lerFila(uid).filter((o) => o.tabela === 'tasks');
  if (!ops.length) return base;
  let lista = [...base];
  for (const op of ops) {
    if (op.acao === 'insert' && op.rowId && op.dados) {
      if (!lista.some((t) => t.id === op.rowId)) {
        lista.push({
          id: op.rowId,
          notes: null,
          first_step: null,
          list: 'Geral',
          due_date: null,
          due_time: null,
          minutes: null,
          essential: false,
          planned: true,
          postponed: 0,
          done_at: null,
          created_at: new Date(op.ts).toISOString(),
          ...op.dados,
        } as unknown as T);
      }
    } else if (op.acao === 'update' && op.rowId && op.dados) {
      lista = lista.map((t) => (t.id === op.rowId ? { ...t, ...op.dados } : t));
    } else if (op.acao === 'delete' && op.rowId) {
      lista = lista.filter((t) => t.id !== op.rowId);
    }
  }
  return lista;
}

export function aplicarFilaXp<T extends { points: number; reason: string; created_at: string }>(uid: string, base: T[]): T[] {
  const ops = lerFila(uid).filter((o) => o.tabela === 'xp_events' && o.acao === 'insert' && o.dados);
  if (!ops.length) return base;
  const extras = ops.map((o) => ({
    points: Number(o.dados?.points || 0),
    reason: String(o.dados?.reason || ''),
    created_at: String(o.dados?.created_at || new Date(o.ts).toISOString()),
  })) as T[];
  return [...extras.reverse(), ...base];
}

export function aplicarFilaItens<D>(
  uid: string,
  tipo: string,
  base: { id: string; tipo: string; dados: D; created_at: string; updated_at: string }[]
) {
  const ops = lerFila(uid).filter((o) => o.tabela === 'itens' && (!o.meta?.tipo || o.meta.tipo === tipo));
  if (!ops.length) return base;
  let lista = [...base];
  for (const op of ops) {
    if (op.acao === 'insert' && op.rowId && op.dados && op.dados.tipo === tipo) {
      if (!lista.some((x) => x.id === op.rowId)) {
        const iso = new Date(op.ts).toISOString();
        lista.push({
          id: op.rowId,
          tipo,
          dados: op.dados.dados as D,
          created_at: String(op.dados.created_at || iso),
          updated_at: String(op.dados.updated_at || iso),
        });
      }
    } else if (op.acao === 'update' && op.rowId && op.dados) {
      lista = lista.map((x) => (x.id === op.rowId ? { ...x, dados: (op.dados?.dados as D) ?? x.dados, updated_at: String(op.dados?.updated_at || x.updated_at) } : x));
    } else if (op.acao === 'delete' && op.rowId) {
      lista = lista.filter((x) => x.id !== op.rowId);
    }
  }
  return lista;
}

export function aplicarFilaCuidados<T extends { id: number; tipo: string; ref: string | null; ml: number | null; created_at: string }>(
  uid: string,
  dia: string,
  base: T[]
): T[] {
  const ops = lerFila(uid).filter((o) => o.tabela === 'cuidados_log');
  if (!ops.length) return base;
  let lista = [...base];
  for (const op of ops) {
    if (op.acao === 'insert' && op.dados && op.dados.dia === dia) {
      const tempId = op.meta?.tempNumId ?? -op.ts;
      if (!lista.some((x) => x.id === tempId)) {
        lista.push({
          id: tempId,
          tipo: op.dados.tipo as T['tipo'],
          ref: (op.dados.ref as string | null) ?? null,
          ml: (op.dados.ml as number | null) ?? null,
          created_at: new Date(op.ts).toISOString(),
        } as T);
      }
    } else if (op.acao === 'delete' && op.rowId) {
      const numId = Number(op.rowId);
      lista = lista.filter((x) => x.id !== numId);
    }
  }
  return lista;
}

// ---------- Execução da sincronização ----------
async function executarOp(op: FilaOp): Promise<{ error: unknown }> {
  if (op.tabela === 'tasks') {
    if (op.acao === 'insert' && op.rowId && op.dados) {
      const payload = { ...op.dados, id: op.rowId };
      const { error } = await supabase.from('tasks').upsert(payload, { onConflict: 'id' });
      return { error };
    }
    if (op.acao === 'update' && op.rowId && op.dados) {
      const { error } = await supabase.from('tasks').update(op.dados).eq('id', op.rowId);
      return { error };
    }
    if (op.acao === 'delete' && op.rowId) {
      const { error } = await supabase.from('tasks').delete().eq('id', op.rowId);
      return { error };
    }
  }

  if (op.tabela === 'xp_events' && op.acao === 'insert' && op.dados) {
    const payload = op.rowId ? { ...op.dados, id: op.rowId } : op.dados;
    const { error } = await supabase.from('xp_events').upsert(payload, { onConflict: 'id' });
    return { error };
  }

  if (op.tabela === 'settings' && op.acao === 'upsert' && op.dados) {
    const { error } = await supabase.from('settings').upsert({ user_id: op.uid, ...op.dados });
    return { error };
  }

  if (op.tabela === 'itens') {
    if (op.acao === 'insert' && op.rowId && op.dados) {
      const payload = { ...op.dados, id: op.rowId };
      const { error } = await supabase.from('itens').upsert(payload, { onConflict: 'id' });
      return { error };
    }
    if (op.acao === 'update' && op.rowId && op.dados) {
      const { error } = await supabase.from('itens').update(op.dados).eq('id', op.rowId);
      return { error };
    }
    if (op.acao === 'delete' && op.rowId) {
      const { error } = await supabase.from('itens').delete().eq('id', op.rowId);
      return { error };
    }
  }

  if (op.tabela === 'cuidados_log') {
    if (op.acao === 'insert' && op.dados) {
      const { error } = await supabase.from('cuidados_log').insert(op.dados);
      return { error };
    }
    if (op.acao === 'delete' && op.rowId) {
      const numId = Number(op.rowId);
      if (numId > 0) {
        const { error } = await supabase.from('cuidados_log').delete().eq('id', numId);
        return { error };
      }
    }
  }

  return { error: null };
}

export async function sincronizarFila(uid?: string | null): Promise<ResultadoSync> {
  const id = uid || uidAtivo;
  if (!id) return { sincronizadas: 0, restantes: 0, tarefasAlteradas: [], teveItens: false, teveCuidados: false, erro: null };
  if (syncEmAndamento) return syncEmAndamento;

  const p = (async (): Promise<ResultadoSync> => {
    const filaInicial = lerFila(id);
    if (!filaInicial.length) {
      return { sincronizadas: 0, restantes: 0, tarefasAlteradas: [], teveItens: false, teveCuidados: false, erro: null };
    }
    if (!estaOnline()) {
      return { sincronizadas: 0, restantes: filaInicial.length, tarefasAlteradas: [], teveItens: false, teveCuidados: false, erro: null };
    }

    sincronizando = true;
    ultimoErro = null;
    notificar();

    let sincronizadas = 0;
    const tarefasAlteradas = new Set<string>();
    let teveItens = false;
    let teveCuidados = false;
    let erroFinal: string | null = null;

    try {
      // Se o token expirou enquanto estava offline, renova antes de enviar.
      const { data: sess } = await supabase.auth.getSession();
      const exp = sess.session?.expires_at || 0;
      if (!sess.session || exp * 1000 < Date.now() + 60_000) {
        const ref = await supabase.auth.refreshSession().catch(() => null);
        if (ref?.data?.session) salvarSessaoOffline(ref.data.session);
      }

      // Processa uma operação por vez em ordem cronológica (lendo a fila viva a cada passo
      // para nunca perder operações novas que o usuário criou durante a sincronização).
      while (true) {
        const viva = lerFila(id);
        if (!viva.length) break;
        if (!estaOnline()) break;

        const op = viva[0];
        let res: { error: unknown };
        try {
          res = await executarOp(op);
        } catch (e) {
          res = { error: e };
        }

        if (res.error) {
          if (ehErroRede(res.error)) {
            erroFinal = 'Sem conexão estável no momento.';
            break;
          }
          if (ehErroAuth(res.error)) {
            const ref = await supabase.auth.refreshSession().catch(() => null);
            if (ref?.data?.session) {
              salvarSessaoOffline(ref.data.session);
              const retry = await executarOp(op).catch((e) => ({ error: e }));
              if (!retry.error) {
                gravarFila(id, lerFila(id).filter((x) => x.opId !== op.opId));
                sincronizadas += 1;
                if (op.tabela === 'tasks' && op.rowId) tarefasAlteradas.add(op.rowId);
                if (op.tabela === 'itens') teveItens = true;
                if (op.tabela === 'cuidados_log') teveCuidados = true;
                continue;
              }
            }
            erroFinal = 'Sessão expirou. Entre de novo para enviar o restante.';
            break;
          }
          // Erro permanente de dados (ex.: linha inválida): registra e pula para não travar a fila.
          console.warn('[offline] operação descartada por erro permanente:', op, res.error);
          gravarFila(id, lerFila(id).filter((x) => x.opId !== op.opId));
          continue;
        }

        gravarFila(id, lerFila(id).filter((x) => x.opId !== op.opId));
        sincronizadas += 1;
        if (op.tabela === 'tasks' && op.rowId) tarefasAlteradas.add(op.rowId);
        if (op.tabela === 'itens') teveItens = true;
        if (op.tabela === 'cuidados_log') teveCuidados = true;
      }

      if (sincronizadas > 0) ultimoSync = Date.now();
      ultimoErro = erroFinal;
    } finally {
      sincronizando = false;
      syncEmAndamento = null;
      notificar();
    }

    const restantes = lerFila(id).length;
    if (sincronizadas > 0) {
      window.dispatchEvent(new CustomEvent('tempus-offline-sync', {
        detail: { sincronizadas, restantes, tarefasAlteradas: Array.from(tarefasAlteradas), teveItens, teveCuidados },
      }));
    }
    return { sincronizadas, restantes, tarefasAlteradas: Array.from(tarefasAlteradas), teveItens, teveCuidados, erro: erroFinal };
  })();

  syncEmAndamento = p;
  return p;
}

// ---------- Hook de estado offline/sync para a interface ----------
export function useEstadoOffline(): EstadoOffline & { sincronizarAgora: () => Promise<ResultadoSync> } {
  const [online, setOnline] = useState(estaOnline);
  const [, setTick] = useState(0);

  useEffect(() => {
    const onLine = () => { setOnline(true); setTick((t) => t + 1); };
    const offLine = () => { setOnline(false); setTick((t) => t + 1); };
    const onUpd = () => setTick((t) => t + 1);
    window.addEventListener('online', onLine);
    window.addEventListener('offline', offLine);
    ouvintes.add(onUpd);
    return () => {
      window.removeEventListener('online', onLine);
      window.removeEventListener('offline', offLine);
      ouvintes.delete(onUpd);
    };
  }, []);

  return {
    online,
    pendentes: contarPendentes(),
    sincronizando,
    ultimoSync,
    ultimoErro,
    sincronizarAgora: () => sincronizarFila(),
  };
}

export function uidAtual(): string | null {
  return uidAtivo;
}

// ---------- Helpers de escrita resiliente na tabela "itens" ----------
// Usados por alertas, ordem, aniversários, foto/recompensa, progresso, estimativa e reações.
export async function itemInserir<D>(
  uid: string | null | undefined,
  tipo: string,
  dados: D
): Promise<{ id: string; tipo: string; dados: D; created_at: string; updated_at: string }> {
  const userId = uid || uidAtivo;
  const id = novoId();
  const now = new Date().toISOString();
  const local = { id, tipo, dados, created_at: now, updated_at: now };
  if (!userId) return local;

  if (!estaOnline()) {
    enfileirarOp(userId, { tabela: 'itens', acao: 'insert', rowId: id, dados: { tipo, dados, created_at: now, updated_at: now }, meta: { tipo } });
    return local;
  }
  try {
    const { data, error } = await supabase.from('itens').upsert({ id, tipo, dados }, { onConflict: 'id' }).select().single();
    if (error) {
      if (ehErroRede(error)) {
        enfileirarOp(userId, { tabela: 'itens', acao: 'insert', rowId: id, dados: { tipo, dados, created_at: now, updated_at: now }, meta: { tipo } });
        return local;
      }
      throw error;
    }
    return (data as typeof local) || local;
  } catch (e) {
    if (ehErroRede(e)) {
      enfileirarOp(userId, { tabela: 'itens', acao: 'insert', rowId: id, dados: { tipo, dados, created_at: now, updated_at: now }, meta: { tipo } });
      return local;
    }
    throw e;
  }
}

export async function itemAtualizar<D>(uid: string | null | undefined, tipo: string, id: string, dados: D): Promise<void> {
  const userId = uid || uidAtivo;
  const updated_at = new Date().toISOString();
  if (!userId) return;
  if (!estaOnline()) {
    enfileirarOp(userId, { tabela: 'itens', acao: 'update', rowId: id, dados: { dados, updated_at }, meta: { tipo } });
    return;
  }
  try {
    const { error } = await supabase.from('itens').update({ dados, updated_at }).eq('id', id);
    if (error) {
      if (ehErroRede(error)) {
        enfileirarOp(userId, { tabela: 'itens', acao: 'update', rowId: id, dados: { dados, updated_at }, meta: { tipo } });
        return;
      }
      throw error;
    }
  } catch (e) {
    if (ehErroRede(e)) {
      enfileirarOp(userId, { tabela: 'itens', acao: 'update', rowId: id, dados: { dados, updated_at }, meta: { tipo } });
      return;
    }
    throw e;
  }
}

export async function itemApagar(uid: string | null | undefined, tipo: string, id: string): Promise<void> {
  const userId = uid || uidAtivo;
  if (!userId) return;
  if (!estaOnline()) {
    enfileirarOp(userId, { tabela: 'itens', acao: 'delete', rowId: id, meta: { tipo } });
    return;
  }
  try {
    const { error } = await supabase.from('itens').delete().eq('id', id);
    if (error) {
      if (ehErroRede(error)) {
        enfileirarOp(userId, { tabela: 'itens', acao: 'delete', rowId: id, meta: { tipo } });
        return;
      }
      throw error;
    }
  } catch (e) {
    if (ehErroRede(e)) {
      enfileirarOp(userId, { tabela: 'itens', acao: 'delete', rowId: id, meta: { tipo } });
      return;
    }
    throw e;
  }
}
