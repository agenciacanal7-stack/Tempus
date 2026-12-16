import { useCallback, useEffect, useState } from 'react';
import { supabase } from './supabase';
import { useTempus } from './store';
import {
  aplicarFilaItens,
  estaOnline,
  itemApagar,
  itemAtualizar,
  itemInserir,
  lerCacheItensAsync,
  lerCacheItensSync,
  salvarCacheItens,
  uidAtual,
} from './offline';

// Itens livres guardados na tabela "itens": cada ferramenta usa um tipo.
// Agora com cache local (localStorage + IndexedDB) e fila offline automática.
export type Item<D> = { id: string; tipo: string; dados: D; created_at: string; updated_at: string };

export function useItens<D>(tipo: string) {
  const { session } = useTempus();
  const uid = session?.user.id;
  const [itens, setItens] = useState<Item<D>[]>(() => {
    if (!uid) return [];
    const cached = lerCacheItensSync<Item<D>>(uid, tipo);
    return cached ? aplicarFilaItens(uid, tipo, cached) : [];
  });
  const [pronto, setPronto] = useState<boolean>(() => Boolean(uid && lerCacheItensSync<Item<D>>(uid, tipo)));

  const carregar = useCallback(async () => {
    if (!uid) return;
    // Hidrata do cache (incluindo IndexedDB para fotos/caches grandes) se ainda vazio.
    const cached = await lerCacheItensAsync<Item<D>>(uid, tipo);
    if (cached) {
      setItens(aplicarFilaItens(uid, tipo, cached));
      setPronto(true);
    }
    if (!estaOnline()) {
      setPronto(true);
      return;
    }
    try {
      const { data } = await supabase.from('itens').select('*').eq('tipo', tipo).order('created_at');
      if (data) {
        const merged = aplicarFilaItens(uid, tipo, data as Item<D>[]);
        setItens(merged);
        salvarCacheItens(uid, tipo, merged);
      }
    } catch { /* sem rede: mantém cache local */ }
    setPronto(true);
  }, [uid, tipo]);

  useEffect(() => {
    carregar();
    if (!uid) return;
    const ch = supabase.channel(`itens-${tipo}-${Math.random().toString(36).slice(2)}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'itens', filter: `tipo=eq.${tipo}` }, () => { if (estaOnline()) carregar(); })
      .subscribe();
    const on = () => carregar();
    window.addEventListener('focus', on);
    window.addEventListener('tempus-recarregar', on);
    window.addEventListener('tempus-offline-sync', on);
    return () => {
      supabase.removeChannel(ch);
      window.removeEventListener('focus', on);
      window.removeEventListener('tempus-recarregar', on);
      window.removeEventListener('tempus-offline-sync', on);
    };
  }, [carregar, uid, tipo]);

  const criar = async (dados: D) => {
    const criado = await itemInserir<D>(uid, tipo, dados);
    setItens((xs) => {
      const next = [...xs.filter((x) => x.id !== criado.id), criado];
      if (uid) salvarCacheItens(uid, tipo, next);
      return next;
    });
    return criado;
  };
  const salvar = async (id: string, dados: D) => {
    const updated_at = new Date().toISOString();
    setItens((xs) => {
      const next = xs.map((x) => (x.id === id ? { ...x, dados, updated_at } : x));
      if (uid) salvarCacheItens(uid, tipo, next);
      return next;
    });
    await itemAtualizar(uid, tipo, id, dados);
  };
  const apagar = async (id: string) => {
    setItens((xs) => {
      const next = xs.filter((x) => x.id !== id);
      if (uid) salvarCacheItens(uid, tipo, next);
      return next;
    });
    await itemApagar(uid, tipo, id);
  };
  return { itens, pronto, criar, salvar, apagar, recarregar: carregar };
}

// Versão compartilhada: uma única leitura e um único canal para a tela toda (ex.: fotos das tarefas).
type Cache = { uid: string; itens: Item<unknown>[]; ouvintes: Set<() => void>; iniciado: boolean };
const caches: Record<string, Cache> = {};

function iniciar(uid: string, tipo: string) {
  const existente = caches[tipo];
  if (existente && existente.iniciado && existente.uid === uid) return existente;
  const cachedSync = lerCacheItensSync<Item<unknown>>(uid, tipo);
  const c: Cache = existente
    ? { ...existente, uid, itens: cachedSync ? aplicarFilaItens(uid, tipo, cachedSync) : [], iniciado: true }
    : { uid, itens: cachedSync ? aplicarFilaItens(uid, tipo, cachedSync) : [], ouvintes: new Set(), iniciado: true };
  caches[tipo] = c;

  const carregar = async () => {
    const cached = await lerCacheItensAsync<Item<unknown>>(uid, tipo);
    if (cached && !c.itens.length) {
      c.itens = aplicarFilaItens(uid, tipo, cached);
      c.ouvintes.forEach((f) => f());
    }
    if (!estaOnline()) return;
    try {
      const { data } = await supabase.from('itens').select('*').eq('tipo', tipo).order('created_at');
      if (data) {
        c.itens = aplicarFilaItens(uid, tipo, data as Item<unknown>[]);
        salvarCacheItens(uid, tipo, c.itens);
        c.ouvintes.forEach((f) => f());
      }
    } catch { /* sem rede: mantém cache */ }
  };
  carregar();
  window.addEventListener('tempus-recarregar', carregar);
  window.addEventListener('tempus-offline-sync', carregar);
  supabase.channel(`itens-comp-${tipo}`).on('postgres_changes', { event: '*', schema: 'public', table: 'itens', filter: `tipo=eq.${tipo}` }, () => { if (estaOnline()) carregar(); }).subscribe();
  return c;
}

export function useItensCompartilhado<D>(tipo: string) {
  const { session } = useTempus();
  const uid = session?.user.id;
  const [, setV] = useState(0);
  useEffect(() => {
    if (!uid) return;
    const c = iniciar(uid, tipo);
    const f = () => setV((v) => v + 1);
    c.ouvintes.add(f);
    f();
    return () => { c.ouvintes.delete(f); };
  }, [uid, tipo]);
  return (caches[tipo]?.itens || []) as Item<D>[];
}

// Atualiza na hora o cache compartilhado (antes do banco responder) e persiste no cache offline.
export function mexerCompartilhado<D>(tipo: string, f: (xs: Item<D>[]) => Item<D>[]) {
  const c = caches[tipo];
  const uid = c?.uid || uidAtual();
  if (!c) {
    if (uid) {
      const atual = (lerCacheItensSync<Item<D>>(uid, tipo) || []);
      salvarCacheItens(uid, tipo, f(atual));
    }
    return;
  }
  c.itens = f(c.itens as Item<D>[]) as Item<unknown>[];
  if (uid) salvarCacheItens(uid, tipo, c.itens);
  c.ouvintes.forEach((g) => g());
}
