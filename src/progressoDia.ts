import { lerItemConta, salvarItemConta } from './storageConta';

function ymd(d: Date = new Date()): string {
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}
const today = () => ymd();

export type TarefaContagem = {
  id: string;
  due_date: string | null;
  done_at: string | null;
  status?: 'arquivada' | 'nao_farei' | null;
  kind?: 'tarefa' | 'nota' | 'compromisso';
};

export type ProgressoDia = {
  pendentes: number;
  feitas: number;
  total: number;
  pct: number;
  temPlanejado: boolean;
};

// Regra única de contagem do progresso do dia para Agora e Hoje.
// Tarefas soltas na caixa de entrada (sem due_date) não contam como planejadas.
export function progressoDoDia(tasks: TarefaContagem[], hoje: string = today()): ProgressoDia {
  let pendentes = 0;
  let feitas = 0;
  for (const t of tasks) {
    if (t.status || t.kind === 'nota') continue;
    if (t.due_date !== hoje) continue;
    if (!t.done_at) {
      pendentes += 1;
    } else if (ymd(new Date(t.done_at)) === hoje) {
      feitas += 1;
    }
  }
  const total = pendentes + feitas;
  const pct = total > 0 ? Math.round((feitas / total) * 100) : 0;
  return { pendentes, feitas, total, pct, temPlanejado: total > 0 };
}

const CHAVE_ENCERRADO = 'tempus.diaEncerrado';

export function lerDiaEncerrado(hoje: string = today()): boolean {
  try {
    return lerItemConta(CHAVE_ENCERRADO) === hoje;
  } catch {
    return false;
  }
}

export function marcarDiaEncerrado(hoje: string = today()): void {
  try {
    if (!salvarItemConta(CHAVE_ENCERRADO, hoje)) return;
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('tempus-dia-encerrado'));
    }
  } catch { /* ignora */ }
}
