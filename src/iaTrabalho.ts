// Central de trabalhos da IA: a IA trabalha em segundo plano e o app continua livre.
// Cada trabalho aparece numa caixinha no canto, com animação, e avisa quando termina.
import { useEffect, useState } from 'react';

export type Trabalho = {
  id: string; titulo: string; etapas: string[]; estado: 'trabalhando' | 'pronto' | 'erro';
  resumo?: string; erro?: string; acoes?: { nome: string; fn: () => void; principal?: boolean }[]; inicio: number;
};
let lista: Trabalho[] = [];
const ouvintes = new Set<() => void>();
const avisar = () => ouvintes.forEach((f) => f());

export function mexer(id: string, p: Partial<Trabalho>) { lista = lista.map((t) => (t.id === id ? { ...t, ...p } : t)); avisar(); }
export function fechar(id: string) { lista = lista.filter((t) => t.id !== id); avisar(); }

// Começa um trabalho. `depois` recebe o resultado e devolve o que mostrar ao terminar.
export function trabalhar<T>(titulo: string, etapas: string[], fazer: () => Promise<T>, depois?: (r: T, id: string) => Partial<Trabalho> | void | Promise<Partial<Trabalho> | void>, opcoes?: { sumirEm?: number; erroSumirEm?: number; aoErrar?: (e: Error, id: string) => Partial<Trabalho> }) {
  const id = Math.random().toString(36).slice(2);
  lista = [...lista, { id, titulo, etapas, estado: 'trabalhando', inicio: Date.now() }]; avisar();
  const p = fazer();
  p.then(async (r) => {
    const extra = (await depois?.(r, id)) || {};
    mexer(id, { estado: 'pronto', ...extra });
    if (opcoes?.sumirEm) setTimeout(() => fechar(id), opcoes.sumirEm);
  }).catch((e: Error) => {
    mexer(id, { estado: 'erro', erro: e.message, ...(opcoes?.aoErrar?.(e, id) || {}) });
    const msErro = opcoes?.erroSumirEm ?? 6000;
    if (msErro > 0) setTimeout(() => fechar(id), msErro);
  });
  return p;
}

if (typeof window !== 'undefined') {
  window.addEventListener('tempus-conta-mudou', () => {
    if (lista.length) { lista = []; avisar(); }
  });
}

export function useTrabalhos() {
  const [, setV] = useState(0);
  useEffect(() => { const f = () => setV((v) => v + 1); ouvintes.add(f); return () => { ouvintes.delete(f); }; }, []);
  return lista;
}
