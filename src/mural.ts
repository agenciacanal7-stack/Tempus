import type { Task } from './store';

// Tarefas e compromissos ligados aos sonhos são feitos DENTRO do Mural, na Oficina dos sonhos:
// o coach faz perguntas (múltipla escolha ou do seu jeito) e ajuda a concluir. Nada de papel.
const FALA_DE_SONHO = /\bsonh|\bmural\b|vis[aã]o de futuro|quadro dos sonhos/i;
const DE_ESCREVER = /\b(escrev|anot|list|descrev|imagin|visualiz|desenh|registr)/i;

export const feitaNoMural = (t: Pick<Task, 'title' | 'list'>) => t.list === 'Sonhos' || FALA_DE_SONHO.test(t.title);
export const eventoDoMural = (titulo: string) => FALA_DE_SONHO.test(titulo);
// A tarefa pede para escrever sonhos? Então a oficina mostra as linhas para digitar.
export const pedeEscreverSonhos = (titulo: string) => DE_ESCREVER.test(titulo) && /sonh|papel|caderno|futuro|meta|objetivo/i.test(titulo);

// Endereços da oficina: por tarefa (oficina-<id>), por compromisso da agenda (oficina~<título>) ou livre.
export const linkOficina = (o: { taskId?: string; titulo?: string } = {}) => `#sonhos/oficina${o.taskId ? `-${o.taskId}` : o.titulo ? `~${encodeURIComponent(o.titulo)}` : ''}`;
export const abrirOficina = (o: { taskId?: string; titulo?: string } = {}) => { window.location.hash = linkOficina(o).slice(1); window.scrollTo(0, 0); };
export function lerOficina(param?: string): { taskId?: string; titulo?: string } | null {
  if (!param?.startsWith('oficina')) return null;
  const resto = param.slice(7);
  if (resto.startsWith('-')) return { taskId: resto.slice(1) };
  if (resto.startsWith('~')) { try { return { titulo: decodeURIComponent(resto.slice(1)) }; } catch { return { titulo: resto.slice(1) }; } }
  return {};
}

// Título limpo para mostrar na oficina: sem "em um papel", "no caderno" etc.
export const semPapel = (s: string) => s.replace(/\s*(em|num|no|na|numa)\s+(um\s+|uma\s+)?(papel|folha|caderno|bloco|post-?it|agenda de papel)\b/gi, '').replace(/\s*no mural\b/i, '').trim();

const NUM: Record<string, number> = { um: 1, uma: 1, dois: 2, duas: 2, 'três': 3, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9, dez: 10 };
// Quantos sonhos a tarefa pede ("Escrever três sonhos" = 3). Padrão: 3.
export function quantosSonhos(titulo: string): number {
  const m = titulo.toLowerCase().match(/(\d+|um|uma|dois|duas|três|tres|quatro|cinco|seis|sete|oito|nove|dez)\s+(grandes?\s+|novos?\s+)?sonhos?/);
  const n = m ? Number(m[1]) || NUM[m[1]] : 0;
  return Math.max(1, Math.min(10, n || 3));
}
