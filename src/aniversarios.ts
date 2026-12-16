import { supabase } from './supabase';
import { criarAniversarioGoogle } from './google';
import { ymd } from './dates';
import { estaOnline, itemAtualizar, itemInserir } from './offline';
import { mexerCompartilhado } from './itens';

// Aniversários: itens tipo 'aniversario' {nome, dia: 'MM-DD'}. Repetem todo ano (também no Google Agenda).
export type Aniversario = { nome: string; dia: string; gcal?: string | null; nota?: string };

export function proximo(dia: string, hoje = new Date()): Date {
  const [m, d] = dia.split('-').map(Number);
  const y = hoje.getFullYear();
  const este = new Date(y, m - 1, d, 12);
  const h0 = new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate(), 0);
  return este >= h0 ? este : new Date(y + 1, m - 1, d, 12);
}
export function faltam(dia: string): number {
  const h = new Date(); const h0 = new Date(h.getFullYear(), h.getMonth(), h.getDate(), 12);
  return Math.round((proximo(dia).getTime() - h0.getTime()) / 864e5);
}
export const doDia = (lista: Aniversario[], data: string) => lista.filter((a) => a.dia === data.slice(5));
export const diaDeData = (data: string) => data.slice(5, 10);

export async function salvarAniversario(nome: string, dia: string, extra?: Record<string, unknown>): Promise<void> {
  let gcal: string | null = null;
  if (estaOnline()) {
    try { gcal = await criarAniversarioGoogle(nome, ymd(proximo(dia))); } catch { /* sem Google: fica só no Dito */ }
  }
  const criado = await itemInserir(null, 'aniversario', { nome, dia, gcal, ...extra });
  mexerCompartilhado<Aniversario>('aniversario', (xs) => [...xs.filter((x) => x.id !== criado.id), criado]);
}

export async function sincronizarMeuAniversario(nome: string, nascimento: string): Promise<void> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(nascimento) || !estaOnline()) return;
  const dia = diaDeData(nascimento);
  const titulo = nome ? `Meu aniversário (${nome})` : 'Meu aniversário';
  const { data } = await supabase.from('itens').select('id,dados').eq('tipo', 'aniversario');
  const meu = (data || []).find((x) => (x.dados as { meu?: boolean })?.meu);
  if (!meu) {
    await salvarAniversario(titulo, dia, { meu: true });
    return;
  }
  const atual = meu.dados as Aniversario & { meu?: boolean };
  if (atual.dia === dia && atual.nome === titulo) return;
  await itemAtualizar(null, 'aniversario', meu.id, { ...atual, nome: titulo, dia, meu: true });
}
