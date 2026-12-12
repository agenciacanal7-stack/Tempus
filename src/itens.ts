import { useCallback, useEffect, useState } from 'react';
import { supabase } from './supabase';
import { useTempus } from './store';

// Itens livres guardados na tabela "itens": cada ferramenta usa um tipo.
export type Item<D> = { id: string; tipo: string; dados: D; created_at: string; updated_at: string };

export function useItens<D>(tipo: string) {
  const { session } = useTempus();
  const [itens, setItens] = useState<Item<D>[]>([]);
  const [pronto, setPronto] = useState(false);
  const carregar = useCallback(async () => {
    if (!session) return;
    const { data } = await supabase.from('itens').select('*').eq('tipo', tipo).order('created_at');
    if (data) setItens(data as Item<D>[]);
    setPronto(true);
  }, [session, tipo]);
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
    const { data, error } = await supabase.from('itens').insert({ tipo, dados }).select().single();
    if (error) throw error;
    setItens((xs) => [...xs, data as Item<D>]);
    return data as Item<D>;
  };
  const salvar = async (id: string, dados: D) => {
    setItens((xs) => xs.map((x) => (x.id === id ? { ...x, dados } : x)));
    await supabase.from('itens').update({ dados, updated_at: new Date().toISOString() }).eq('id', id);
  };
  const apagar = async (id: string) => {
    setItens((xs) => xs.filter((x) => x.id !== id));
    await supabase.from('itens').delete().eq('id', id);
  };
  return { itens, pronto, criar, salvar, apagar, recarregar: carregar };
}

// Versão compartilhada: uma única leitura e um único canal para a tela toda (ex.: fotos das tarefas).
type Cache = { itens: Item<unknown>[]; ouvintes: Set<() => void>; iniciado: boolean };
const caches: Record<string, Cache> = {};
function iniciar(tipo: string) {
  const c = (caches[tipo] ||= { itens: [], ouvintes: new Set(), iniciado: false });
  if (c.iniciado) return c;
  c.iniciado = true;
  const carregar = async () => {
    const { data } = await supabase.from('itens').select('*').eq('tipo', tipo).order('created_at');
    if (data) { c.itens = data as Item<unknown>[]; c.ouvintes.forEach((f) => f()); }
  };
  carregar();
  window.addEventListener('tempus-recarregar', carregar);
  supabase.channel(`itens-comp-${tipo}`).on('postgres_changes', { event: '*', schema: 'public', table: 'itens', filter: `tipo=eq.${tipo}` }, carregar).subscribe();
  return c;
}
export function useItensCompartilhado<D>(tipo: string) {
  const { session } = useTempus();
  const [, setV] = useState(0);
  useEffect(() => {
    if (!session) return;
    const c = iniciar(tipo);
    const f = () => setV((v) => v + 1);
    c.ouvintes.add(f);
    f();
    return () => { c.ouvintes.delete(f); };
  }, [session, tipo]);
  return (caches[tipo]?.itens || []) as Item<D>[];
}

// Atualiza na hora o cache compartilhado (antes do banco responder).
export function mexerCompartilhado<D>(tipo: string, f: (xs: Item<D>[]) => Item<D>[]) {
  const c = caches[tipo]; if (!c) return;
  c.itens = f(c.itens as Item<D>[]) as Item<unknown>[];
  c.ouvintes.forEach((g) => g());
}
