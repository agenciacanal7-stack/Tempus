import { useItensCompartilhado, mexerCompartilhado } from './itens';
import { itemAtualizar, itemInserir } from './offline';

// Ordem que você escolheu arrastando, guardada por lista (sincroniza entre aparelhos, inclusive offline).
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
      await itemAtualizar(null, 'ordem', atual.id, dados);
    } else {
      const criado = await itemInserir<Ordem>(null, 'ordem', dados);
      mexerCompartilhado<Ordem>('ordem', (xs) => [...xs.filter((x) => x.id !== criado.id), criado]);
    }
  };
  return { ordenar, salvar };
}
