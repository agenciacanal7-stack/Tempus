import type { Item } from './itens';
import { today } from './dates';

export type Rotina = { nome: string; icone: string; passos: string[]; feitos: Record<string, number[]>; especial?: 'saida' };
export type Viagem = { destino: string; ida: string; volta: string; fuso: string; mala: { t: string; done: boolean }[]; roteiro: string };
export type Capsula = { mensagem: string; abrir_em: string; escrita_em: string; lida?: boolean };

export const MODELOS: Omit<Rotina, 'feitos'>[] = [
  { nome: 'Saída de casa', icone: '🚪', especial: 'saida', passos: ['Chave', 'Carteira', 'Celular', 'Remédio', 'Carregador', 'Garrafa de água', 'Fone'] },
  { nome: 'Rotina da manhã', icone: '🌅', passos: ['Beber um copo de água', 'Tomar o remédio', 'Abrir a janela', 'Café da manhã', 'Olhar o Hoje no Dito'] },
  { nome: 'Rotina de domingo', icone: '🧺', passos: ['Fazer a revisão da semana (Assistente)', 'Planejar a semana (Assistente)', 'Separar roupas', 'Lista de compras', 'Descansar sem culpa'] },
  { nome: 'Fechamento do dia', icone: '🌙', passos: ['Ver o que foi feito hoje', 'Escolher a primeira tarefa de amanhã', 'Celular longe da cama'] },
];

export function viagemAtiva(vs: Item<Viagem>[], dia = today()) {
  return vs.find((v) => v.dados.ida <= dia && dia <= v.dados.volta) || null;
}
