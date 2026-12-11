import { supabase } from './supabase';
import type { Task } from './store';
import type { Item } from './itens';

// Estimativa realista: guarda quanto tempo a tarefa levou de verdade e aprende o seu ritmo.
export type Tempo = { estimado: number; real: number; lista: string };

export function minutosReais(t: Task): number {
  let seg = 0;
  try {
    const e = JSON.parse(localStorage.getItem(`tempus.timer.${t.id}`) || 'null') as { inicio: number; pausa: number | null; gasto: number } | null;
    if (e) seg += e.gasto + (e.pausa ? 0 : (Date.now() - e.inicio) / 1000);
  } catch { /* sem timer */ }
  return Math.round(seg / 60);
}

export async function registrarTempo(t: Task, extraMin = 0) {
  const real = minutosReais(t) + extraMin;
  if (!t.minutes || real < 1) return;
  await supabase.from('itens').insert({ tipo: 'tempo', dados: { estimado: t.minutes, real, lista: t.list || 'Geral' } });
}

// Fator médio (real ÷ estimado), por lista quando houver dados suficientes.
export function fator(tempos: Item<Tempo>[], lista?: string | null): number | null {
  const daLista = tempos.filter((x) => x.dados.lista === (lista || 'Geral'));
  const base = daLista.length >= 3 ? daLista : tempos;
  if (base.length < 3) return null;
  const r = base.slice(-30).reduce((a, x) => a + x.dados.real / Math.max(1, x.dados.estimado), 0) / Math.min(30, base.length);
  return Math.max(0.5, Math.min(3, r));
}
