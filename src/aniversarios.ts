import { supabase } from './supabase';
import { criarAniversarioGoogle } from './google';
import { ymd } from './dates';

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

export async function salvarAniversario(nome: string, dia: string): Promise<void> {
  let gcal: string | null = null;
  try { gcal = await criarAniversarioGoogle(nome, ymd(proximo(dia))); } catch { /* sem Google: fica só no Tempus */ }
  const { error } = await supabase.from('itens').insert({ tipo: 'aniversario', dados: { nome, dia, gcal } });
  if (error) throw error;
}
