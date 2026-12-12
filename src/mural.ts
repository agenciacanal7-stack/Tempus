import type { Task } from './store';

// Tarefas de sonho que são feitas DENTRO do Mural (escrever, listar, imaginar, desenhar sonhos).
// Tocar nelas abre a Oficina dos sonhos, onde a pessoa digita e o coach ajuda.
const DE_ESCREVER = /\b(escrev|anot|list|descrev|imagin|visualiz|desenh|registr)/i;

export function feitaNoMural(t: Pick<Task, 'title' | 'list'>): boolean {
  if (/\bno mural\b/i.test(t.title)) return true;
  return t.list === 'Sonhos' && DE_ESCREVER.test(t.title) && /sonh|papel|caderno|futuro|vida|meta|objetivo/i.test(t.title);
}

// Endereço da oficina para uma tarefa (ou sem tarefa).
export const linkOficina = (taskId?: string) => `#sonhos/oficina${taskId ? `-${taskId}` : ''}`;
export const abrirOficina = (taskId?: string) => { window.location.hash = linkOficina(taskId).slice(1); window.scrollTo(0, 0); };

// Título limpo para mostrar na oficina: sem "em um papel", "no caderno" etc.
export const semPapel = (s: string) => s.replace(/\s*(em|num|no|na|numa)\s+(um\s+|uma\s+)?(papel|folha|caderno|bloco|post-?it|agenda de papel)\b/gi, '').replace(/\s*no mural\b/i, '').trim();

const NUM: Record<string, number> = { um: 1, uma: 1, dois: 2, duas: 2, 'três': 3, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9, dez: 10 };
// Quantos sonhos a tarefa pede ("Escrever três sonhos" = 3). Padrão: 3.
export function quantosSonhos(titulo: string): number {
  const m = titulo.toLowerCase().match(/(\d+|um|uma|dois|duas|três|tres|quatro|cinco|seis|sete|oito|nove|dez)\s+(grandes?\s+|novos?\s+)?sonhos?/);
  const n = m ? Number(m[1]) || NUM[m[1]] : 0;
  return Math.max(1, Math.min(10, n || 3));
}
