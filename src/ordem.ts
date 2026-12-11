import { supabase } from './supabase';
import { useItensCompartilhado, mexerCompartilhado, type Item } from './itens';

// Ordem que você escolheu arrastando, guardada por lista (sincroniza entre aparelhos).
type Ordem = { chave: string; ids: string[] };

export function useOrdem() {
  const todas = useItensCompartilhado<Ordem>('ordem');
  const ordenar = <T extends { id: string }>(chave: string, xs: T[]): T[] => {
    const ids = todas.find((o) => o.dados.chave === chave)?.dados.ids;
    if (!ids?.length) return xs;
    const pos = new Map(ids.map((id, i) => [id, i]));
    const conhecidos = xs.filter((x) => pos.has(x.id)).sort((a, b) => pos.get(a.id)! - pos.get(b.id)!);
    const novos = xs.filter((x) => !pos.has(x.id));
    return [...conhecidos, ...novos];
  };
  const salvar = async (chave: string, ids: string[]) => {
    const atual = todas.find((o) => o.dados.chave === chave);
    const dados = { chave, ids };
    if (atual) {
      mexerCompartilhado<Ordem>('ordem', (xs) => xs.map((x) => (x.id === atual.id ? { ...x, dados } : x)));
      await supabase.from('itens').update({ dados, updated_at: new Date().toISOString() }).eq('id', atual.id);
    } else {
      const tmp: Item<Ordem> = { id: `tmp-${chave}`, tipo: 'ordem', dados, created_at: '', updated_at: '' };
      mexerCompartilhado<Ordem>('ordem', (xs) => [...xs, tmp]);
      await supabase.from('itens').insert({ tipo: 'ordem', dados });
    }
  };
  return { ordenar, salvar };
}
