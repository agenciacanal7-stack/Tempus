import { useCallback, useEffect, useState } from 'react';
import { supabase } from './supabase';
import { useTempus } from './store';
import {
  ehErroRede, enfileirar, estaOffline, gerarUuid, lerCache, salvarCache, temPendenciasTabela,
} from './offline';

// Itens livres guardados na tabela "itens": cada ferramenta usa um tipo.
export type Item<D> = { id: string; tipo: string; dados: D; created_at: string; updated_at: string };

const cacheKey = (uid: string, tipo: string) => `${uid}:itens:${tipo}`;

async function getUidAtivo(): Promise<string | null> {
  const { data } = await supabase.auth.getSession();
  if (data.session?.user?.id) return data.session.user.id;
  try {
    const raw = localStorage.getItem('tempus.offline.session');
    if (raw) return (JSON.parse(raw) as { user?: { id?: string } })?.user?.id || null;
  } catch { /* nada */ }
  return null;
}

// Helpers reutilizáveis (para módulos fora de hooks, como alertas, ordem, aniversários, fotos).
export async function criarItemOffline<D>(tipo: string, dados: D, uidOpt?: string): Promise<Item<D>> {
  const uid = uidOpt || (await getUidAtivo()) || '';
  const now = new Date().toISOString();
  const id = gerarUuid();
  const local: Item<D> = { id, tipo, dados, created_at: now, updated_at: now };

  const atualizarCache = async (novo: Item<D>) => {
    if (!uid) return;
    const atual = (await lerCache<Item<D>[]>(cacheKey(uid, tipo))) || [];
    await salvarCache(cacheKey(uid, tipo), [...atual.filter((x) => x.id !== novo.id), novo]);
  };

  if (estaOffline()) {
    await atualizarCache(local);
    if (uid) await enfileirar({ uid, tabela: 'itens', op: 'insert', rowId: id, dados: { id, user_id: uid, tipo, dados, created_at: now, updated_at: now } });
    return local;
  }

  try {
    const { data, error } = await supabase.from('itens').insert({ id, tipo, dados }).select().single();
    if (error) {
      if (ehErroRede(error) && uid) {
        await atualizarCache(local);
        await enfileirar({ uid, tabela: 'itens', op: 'insert', rowId: id, dados: { id, user_id: uid, tipo, dados, created_at: now, updated_at: now } });
        return local;
      }
      throw error;
    }
    const salvo = (data as Item<D>) || local;
    await atualizarCache(salvo);
    return salvo;
  } catch (e) {
    if (ehErroRede(e) && uid) {
      await atualizarCache(local);
      await enfileirar({ uid, tabela: 'itens', op: 'insert', rowId: id, dados: { id, user_id: uid, tipo, dados, created_at: now, updated_at: now } });
      return local;
    }
    throw e;
  }
}

export async function salvarItemOffline<D>(tipo: string, id: string, dados: D, uidOpt?: string): Promise<void> {
  const uid = uidOpt || (await getUidAtivo()) || '';
  const now = new Date().toISOString();
  if (uid) {
    const atual = (await lerCache<Item<D>[]>(cacheKey(uid, tipo))) || [];
    await salvarCache(cacheKey(uid, tipo), atual.map((x) => (x.id === id ? { ...x, dados, updated_at: now } : x)));
  }

  if (estaOffline()) {
    if (uid) await enfileirar({ uid, tabela: 'itens', op: 'update', rowId: id, dados: { dados, updated_at: now } });
    return;
  }

  try {
    const { error } = await supabase.from('itens').update({ dados, updated_at: now }).eq('id', id);
    if (error && ehErroRede(error) && uid) {
      await enfileirar({ uid, tabela: 'itens', op: 'update', rowId: id, dados: { dados, updated_at: now } });
    }
  } catch (e) {
    if (ehErroRede(e) && uid) {
      await enfileirar({ uid, tabela: 'itens', op: 'update', rowId: id, dados: { dados, updated_at: now } });
    }
  }
}

export async function apagarItemOffline(tipo: string, id: string, uidOpt?: string): Promise<void> {
  const uid = uidOpt || (await getUidAtivo()) || '';
  if (uid) {
    const atual = (await lerCache<Item<unknown>[]>(cacheKey(uid, tipo))) || [];
    await salvarCache(cacheKey(uid, tipo), atual.filter((x) => x.id !== id));
  }

  if (estaOffline()) {
    if (uid) await enfileirar({ uid, tabela: 'itens', op: 'delete', rowId: id });
    return;
  }

  try {
    const { error } = await supabase.from('itens').delete().eq('id', id);
    if (error && ehErroRede(error) && uid) {
      await enfileirar({ uid, tabela: 'itens', op: 'delete', rowId: id });
    }
  } catch (e) {
    if (ehErroRede(e) && uid) {
      await enfileirar({ uid, tabela: 'itens', op: 'delete', rowId: id });
    }
  }
}

export function useItens<D>(tipo: string) {
  const { session } = useTempus();
  const uid = session?.user.id || '';
  const [itens, setItens] = useState<Item<D>[]>([]);
  const [pronto, setPronto] = useState(false);

  // Hidrata do cache local imediatamente (abre instantâneo e funciona offline).
  useEffect(() => {
    if (!uid) return;
    let ativo = true;
    lerCache<Item<D>[]>(cacheKey(uid, tipo)).then((cached) => {
      if (!ativo || !cached) return;
      setItens((prev) => (prev.length ? prev : cached));
      setPronto(true);
    });
    return () => { ativo = false; };
  }, [uid, tipo]);

  const carregar = useCallback(async () => {
    if (!uid) return;
    if (estaOffline()) {
      const cached = await lerCache<Item<D>[]>(cacheKey(uid, tipo));
      if (cached) setItens(cached);
      setPronto(true);
      return;
    }
    try {
      if (await temPendenciasTabela(uid, 'itens')) {
        const cached = await lerCache<Item<D>[]>(cacheKey(uid, tipo));
        if (cached) setItens(cached);
        setPronto(true);
        return;
      }
      const { data, error } = await supabase.from('itens').select('*').eq('tipo', tipo).order('created_at');
      if (!error && data) {
        const lista = data as Item<D>[];
        setItens(lista);
        salvarCache(cacheKey(uid, tipo), lista);
      }
    } catch {
      const cached = await lerCache<Item<D>[]>(cacheKey(uid, tipo));
      if (cached) setItens(cached);
    } finally {
      setPronto(true);
    }
  }, [uid, tipo]);

  useEffect(() => {
    carregar();
    const ch = supabase.channel(`itens-${tipo}-${Math.random().toString(36).slice(2)}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'itens', filter: `tipo=eq.${tipo}` }, () => carregar())
      .subscribe();
    const on = () => carregar();
    window.addEventListener('focus', on);
    window.addEventListener('tempus-recarregar', on);
    return () => { supabase.removeChannel(ch); window.removeEventListener('focus', on); window.removeEventListener('tempus-recarregar', on); };
  }, [carregar, tipo]);

  const criar = async (dados: D) => {
    const salvo = await criarItemOffline(tipo, dados, uid);
    setItens((xs) => [...xs.filter((x) => x.id !== salvo.id), salvo]);
    return salvo;
  };
  const salvar = async (id: string, dados: D) => {
    setItens((xs) => xs.map((x) => (x.id === id ? { ...x, dados } : x)));
    await salvarItemOffline(tipo, id, dados, uid);
  };
  const apagar = async (id: string) => {
    setItens((xs) => xs.filter((x) => x.id !== id));
    await apagarItemOffline(tipo, id, uid);
  };
  return { itens, pronto, criar, salvar, apagar, recarregar: carregar };
}

// Versão compartilhada: uma única leitura e um único canal para a tela toda (ex.: fotos das tarefas).
type Cache = { itens: Item<unknown>[]; ouvintes: Set<() => void>; iniciado: boolean; uid: string };
const caches: Record<string, Cache> = {};
function iniciar(tipo: string, uid: string) {
  const c = (caches[tipo] ||= { itens: [], ouvintes: new Set(), iniciado: false, uid });
  if (c.iniciado && c.uid === uid) return c;
  c.iniciado = true;
  c.uid = uid;
  const notificar = () => c.ouvintes.forEach((f) => f());

  // Hidrata do cache local primeiro.
  lerCache<Item<unknown>[]>(cacheKey(uid, tipo)).then((cached) => {
    if (cached && !c.itens.length) {
      c.itens = cached;
      notificar();
    }
  });

  const carregar = async () => {
    if (estaOffline()) {
      const cached = await lerCache<Item<unknown>[]>(cacheKey(uid, tipo));
      if (cached) { c.itens = cached; notificar(); }
      return;
    }
    try {
      if (await temPendenciasTabela(uid, 'itens')) return;
      const { data, error } = await supabase.from('itens').select('*').eq('tipo', tipo).order('created_at');
      if (!error && data) {
        c.itens = data as Item<unknown>[];
        salvarCache(cacheKey(uid, tipo), c.itens);
        notificar();
      }
    } catch { /* mantém cache atual */ }
  };
  carregar();
  window.addEventListener('tempus-recarregar', carregar);
  supabase.channel(`itens-comp-${tipo}`).on('postgres_changes', { event: '*', schema: 'public', table: 'itens', filter: `tipo=eq.${tipo}` }, carregar).subscribe();
  return c;
}
export function useItensCompartilhado<D>(tipo: string) {
  const { session } = useTempus();
  const uid = session?.user.id || '';
  const [, setV] = useState(0);
  useEffect(() => {
    if (!uid) return;
    const c = iniciar(tipo, uid);
    const f = () => setV((v) => v + 1);
    c.ouvintes.add(f);
    f();
    return () => { c.ouvintes.delete(f); };
  }, [uid, tipo]);
  return (caches[tipo]?.itens || []) as Item<D>[];
}

// Atualiza na hora o cache compartilhado (antes do banco responder) e persiste no cache offline.
export function mexerCompartilhado<D>(tipo: string, f: (xs: Item<D>[]) => Item<D>[]) {
  const c = caches[tipo]; if (!c) return;
  c.itens = f(c.itens as Item<D>[]) as Item<unknown>[];
  if (c.uid) salvarCache(cacheKey(c.uid, tipo), c.itens);
  c.ouvintes.forEach((g) => g());
}
