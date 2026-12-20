import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from './supabase';
import { useTempus } from './store';
import {
  ehErroRede, enfileirar, estaOffline, gerarUuid, lerCache, salvarCache, temPendenciasTabela,
} from './offline';
import {
  obterGeracaoSessaoItens,
  obterUidSessaoItens,
  registrarLimpezaSessaoItens,
  sincronizarSessaoItens,
  validarEventoRealtimePorConta,
  type PayloadRealtimeLike,
} from './sessaoItens';

export {
  obterGeracaoSessaoItens,
  obterUidSessaoItens,
  sincronizarSessaoItens,
  validarEventoRealtimePorConta,
};

// Itens livres guardados na tabela "itens": cada ferramenta usa um tipo.
export type Item<D> = { id: string; tipo: string; dados: D; created_at: string; updated_at: string };

const cacheKey = (uid: string, tipo: string) => `${uid}:itens:${tipo}`;

async function getUidAtivo(): Promise<string | null> {
  const uidMemoria = obterUidSessaoItens();
  if (uidMemoria) return uidMemoria;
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
  const geracaoInicio = obterGeracaoSessaoItens();
  const now = new Date().toISOString();
  const id = gerarUuid();
  const local: Item<D> = { id, tipo, dados, created_at: now, updated_at: now };
  if (!uid) return local;

  const atualizarCache = async (novo: Item<D>) => {
    if (!uid) return;
    if (obterUidSessaoItens() && (obterUidSessaoItens() !== uid || obterGeracaoSessaoItens() !== geracaoInicio)) return;
    const atual = (await lerCache<Item<D>[]>(cacheKey(uid, tipo))) || [];
    await salvarCache(cacheKey(uid, tipo), [...atual.filter((x) => x.id !== novo.id), novo], { sincronizadoComServidor: false, tabela: 'itens' });
  };

  if (estaOffline()) {
    await atualizarCache(local);
    await enfileirar({ uid, tabela: 'itens', op: 'insert', rowId: id, dados: { id, user_id: uid, tipo, dados, created_at: now, updated_at: now } });
    return local;
  }

  try {
    const { data, error } = await supabase.from('itens').insert({ id, user_id: uid, tipo, dados }).select().single();
    if (error) {
      if (ehErroRede(error)) {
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
    if (ehErroRede(e)) {
      await atualizarCache(local);
      await enfileirar({ uid, tabela: 'itens', op: 'insert', rowId: id, dados: { id, user_id: uid, tipo, dados, created_at: now, updated_at: now } });
      return local;
    }
    throw e;
  }
}

export async function salvarItemOffline<D>(tipo: string, id: string, dados: D, uidOpt?: string): Promise<void> {
  const uid = uidOpt || (await getUidAtivo()) || '';
  if (!uid) return;
  const now = new Date().toISOString();
  const atual = (await lerCache<Item<D>[]>(cacheKey(uid, tipo))) || [];
  await salvarCache(cacheKey(uid, tipo), atual.map((x) => (x.id === id ? { ...x, dados, updated_at: now } : x)), { sincronizadoComServidor: false, tabela: 'itens' });

  if (estaOffline()) {
    await enfileirar({ uid, tabela: 'itens', op: 'update', rowId: id, dados: { dados, updated_at: now } });
    return;
  }

  try {
    const { error } = await supabase.from('itens').update({ dados, updated_at: now }).eq('id', id).eq('user_id', uid);
    if (error && ehErroRede(error)) {
      await enfileirar({ uid, tabela: 'itens', op: 'update', rowId: id, dados: { dados, updated_at: now } });
    }
  } catch (e) {
    if (ehErroRede(e)) {
      await enfileirar({ uid, tabela: 'itens', op: 'update', rowId: id, dados: { dados, updated_at: now } });
    }
  }
}

export async function apagarItemOffline(tipo: string, id: string, uidOpt?: string): Promise<void> {
  const uid = uidOpt || (await getUidAtivo()) || '';
  if (!uid) return;
  const atual = (await lerCache<Item<unknown>[]>(cacheKey(uid, tipo))) || [];
  await salvarCache(cacheKey(uid, tipo), atual.filter((x) => x.id !== id), { sincronizadoComServidor: false, tabela: 'itens' });

  if (estaOffline()) {
    await enfileirar({ uid, tabela: 'itens', op: 'delete', rowId: id });
    return;
  }

  try {
    const { error } = await supabase.from('itens').delete().eq('id', id).eq('user_id', uid);
    if (error && ehErroRede(error)) {
      await enfileirar({ uid, tabela: 'itens', op: 'delete', rowId: id });
    }
  } catch (e) {
    if (ehErroRede(e)) {
      await enfileirar({ uid, tabela: 'itens', op: 'delete', rowId: id });
    }
  }
}

export function useItens<D>(tipo: string) {
  const { session } = useTempus();
  const uid = session?.user.id || '';
  const [itens, setItens] = useState<Item<D>[]>([]);
  const [pronto, setPronto] = useState(false);
  const idsLocaisRef = useRef<Set<string>>(new Set());
  idsLocaisRef.current = new Set(itens.map((x) => x.id));

  // Limpa imediatamente a memória e UI ao sair ou trocar de conta, antes de carregar a nova conta.
  useEffect(() => {
    setItens([]);
    setPronto(false);
    if (!uid) return;
    const geracao = sincronizarSessaoItens(uid);
    let ativo = true;
    lerCache<Item<D>[]>(cacheKey(uid, tipo)).then((cached) => {
      if (!ativo || obterUidSessaoItens() !== uid || obterGeracaoSessaoItens() !== geracao) return;
      if (cached) {
        setItens((prev) => (prev.length ? prev : cached));
        setPronto(true);
      }
    });
    return () => { ativo = false; };
  }, [uid, tipo]);

  const carregar = useCallback(async (geracaoEsperada?: number) => {
    if (!uid) {
      setItens([]);
      setPronto(false);
      return;
    }
    const geracao = geracaoEsperada ?? sincronizarSessaoItens(uid);
    const aindaValido = () => obterUidSessaoItens() === uid && obterGeracaoSessaoItens() === geracao;

    if (estaOffline()) {
      const cached = await lerCache<Item<D>[]>(cacheKey(uid, tipo));
      if (!aindaValido()) return;
      if (cached) setItens(cached);
      setPronto(true);
      return;
    }
    try {
      if (await temPendenciasTabela(uid, 'itens')) {
        const cached = await lerCache<Item<D>[]>(cacheKey(uid, tipo));
        if (!aindaValido()) return;
        if (cached) setItens(cached);
        setPronto(true);
        return;
      }
      const { data, error } = await supabase
        .from('itens')
        .select('*')
        .eq('user_id', uid)
        .eq('tipo', tipo)
        .order('created_at');
      if (!aindaValido()) return;
      if (!error && data) {
        const lista = data as Item<D>[];
        setItens(lista);
        salvarCache(cacheKey(uid, tipo), lista, { sincronizadoComServidor: true, tabela: 'itens' });
      }
    } catch {
      const cached = await lerCache<Item<D>[]>(cacheKey(uid, tipo));
      if (!aindaValido()) return;
      if (cached) setItens(cached);
    } finally {
      if (aindaValido()) setPronto(true);
    }
  }, [uid, tipo]);

  useEffect(() => {
    if (!uid) {
      setItens([]);
      setPronto(false);
      return;
    }
    const geracao = sincronizarSessaoItens(uid);
    carregar(geracao);
    const ch = supabase
      .channel(`itens-${uid}-${tipo}-${geracao}-${Math.random().toString(36).slice(2, 8)}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'itens', filter: `user_id=eq.${uid}` },
        (payload) => {
          const v = validarEventoRealtimePorConta(payload as PayloadRealtimeLike, uid, geracao, {
            tipoEsperado: tipo,
            idsLocaisConhecidos: idsLocaisRef.current,
          });
          if (!v.aceitar) return;
          carregar(geracao);
        },
      )
      .subscribe();
    const on = () => {
      if (obterUidSessaoItens() !== uid || obterGeracaoSessaoItens() !== geracao) return;
      carregar(geracao);
    };
    window.addEventListener('focus', on);
    window.addEventListener('tempus-recarregar', on);
    return () => {
      supabase.removeChannel(ch);
      window.removeEventListener('focus', on);
      window.removeEventListener('tempus-recarregar', on);
    };
  }, [carregar, tipo, uid]);

  const criar = async (dados: D) => {
    if (!uid) throw new Error('Sem conta validada ativa.');
    const geracao = obterGeracaoSessaoItens();
    const salvo = await criarItemOffline(tipo, dados, uid);
    if (obterUidSessaoItens() === uid && obterGeracaoSessaoItens() === geracao) {
      setItens((xs) => [...xs.filter((x) => x.id !== salvo.id), salvo]);
    }
    return salvo;
  };
  const salvar = async (id: string, dados: D) => {
    if (!uid) return;
    setItens((xs) => xs.map((x) => (x.id === id ? { ...x, dados } : x)));
    await salvarItemOffline(tipo, id, dados, uid);
  };
  const apagar = async (id: string) => {
    if (!uid) return;
    setItens((xs) => xs.filter((x) => x.id !== id));
    await apagarItemOffline(tipo, id, uid);
  };
  return { itens: uid ? itens : [], pronto: uid ? pronto : false, criar, salvar, apagar, recarregar: () => carregar() };
}

// Versão compartilhada: uma única leitura e um único canal por (uid, tipo, geração) — ex.: fotos e anexos das tarefas.
type CacheCompartilhado = {
  itens: Item<unknown>[];
  ouvintes: Set<() => void>;
  uid: string;
  tipo: string;
  geracao: number;
  limpar: () => void;
};
const caches = new Map<string, CacheCompartilhado>();

const chaveCacheCompartilhado = (uid: string, tipo: string, geracao: number) => `${uid}::${tipo}::${geracao}`;

function limparTodosCachesCompartilhados() {
  for (const [, c] of Array.from(caches.entries())) {
    c.itens = [];
    try { c.limpar(); } catch { /* ignora */ }
    for (const f of Array.from(c.ouvintes)) {
      try { f(); } catch { /* ignora */ }
    }
    c.ouvintes.clear();
  }
  caches.clear();
}

registrarLimpezaSessaoItens(limparTodosCachesCompartilhados);

function iniciar(tipo: string, uid: string, geracao: number): CacheCompartilhado {
  const chave = chaveCacheCompartilhado(uid, tipo, geracao);
  const existente = caches.get(chave);
  if (existente) return existente;

  const aindaValido = () => obterUidSessaoItens() === uid && obterGeracaoSessaoItens() === geracao;

  const c: CacheCompartilhado = {
    itens: [],
    ouvintes: new Set(),
    uid,
    tipo,
    geracao,
    limpar: () => {},
  };
  caches.set(chave, c);

  const notificar = () => {
    if (!aindaValido()) return;
    c.ouvintes.forEach((f) => f());
  };

  // Hidrata do cache local primeiro (isolado por uid e validado por geração).
  lerCache<Item<unknown>[]>(cacheKey(uid, tipo)).then((cached) => {
    if (!aindaValido()) return;
    if (cached && !c.itens.length) {
      c.itens = cached;
      notificar();
    }
  });

  const carregar = async () => {
    if (!aindaValido()) return;
    if (estaOffline()) {
      const cached = await lerCache<Item<unknown>[]>(cacheKey(uid, tipo));
      if (!aindaValido()) return;
      if (cached) { c.itens = cached; notificar(); }
      return;
    }
    try {
      if (await temPendenciasTabela(uid, 'itens')) return;
      const { data, error } = await supabase
        .from('itens')
        .select('*')
        .eq('user_id', uid)
        .eq('tipo', tipo)
        .order('created_at');
      if (!aindaValido()) return;
      if (!error && data) {
        c.itens = data as Item<unknown>[];
        salvarCache(cacheKey(uid, tipo), c.itens, { sincronizadoComServidor: true, tabela: 'itens' });
        notificar();
      }
    } catch { /* mantém cache atual */ }
  };

  carregar();
  const onRecarregar = () => { if (aindaValido()) carregar(); };
  window.addEventListener('tempus-recarregar', onRecarregar);

  const ch = supabase
    .channel(`itens-comp-${uid}-${tipo}-${geracao}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'itens', filter: `user_id=eq.${uid}` },
      (payload) => {
        const idsLocais = new Set(c.itens.map((x) => x.id));
        const v = validarEventoRealtimePorConta(payload as PayloadRealtimeLike, uid, geracao, {
          tipoEsperado: tipo,
          idsLocaisConhecidos: idsLocais,
        });
        if (!v.aceitar) return;
        carregar();
      },
    )
    .subscribe();

  c.limpar = () => {
    window.removeEventListener('tempus-recarregar', onRecarregar);
    supabase.removeChannel(ch);
  };

  return c;
}

export function useItensCompartilhado<D>(tipo: string): Item<D>[] {
  const { session } = useTempus();
  const uid = session?.user.id || '';
  const [, setV] = useState(0);

  useEffect(() => {
    if (!uid) {
      setV((v) => v + 1);
      return;
    }
    const geracao = sincronizarSessaoItens(uid);
    const c = iniciar(tipo, uid, geracao);
    const f = () => setV((v) => v + 1);
    c.ouvintes.add(f);
    f();
    return () => { c.ouvintes.delete(f); };
  }, [uid, tipo]);

  if (!uid) return [];
  const geracaoAtual = obterGeracaoSessaoItens();
  if (obterUidSessaoItens() !== uid) return [];
  const c = caches.get(chaveCacheCompartilhado(uid, tipo, geracaoAtual));
  return (c?.itens || []) as Item<D>[];
}

// Atualiza na hora o cache compartilhado da conta/geração ativa (antes do banco responder) e persiste no cache offline.
export function mexerCompartilhado<D>(tipo: string, f: (xs: Item<D>[]) => Item<D>[]) {
  const uid = obterUidSessaoItens();
  const geracao = obterGeracaoSessaoItens();
  if (!uid) return;
  const c = caches.get(chaveCacheCompartilhado(uid, tipo, geracao));
  if (!c) return;
  c.itens = f(c.itens as Item<D>[]) as Item<unknown>[];
  salvarCache(cacheKey(uid, tipo), c.itens, { sincronizadoComServidor: false, tabela: 'itens' });
  c.ouvintes.forEach((g) => g());
}
