export type TarefaBadge = {
  done_at: string | null;
  status?: 'arquivada' | 'nao_farei' | null;
  kind?: 'tarefa' | 'nota' | 'compromisso';
  due_date: string | null;
  due_time: string | null;
  essential?: boolean;
};

export type DoseBadge = {
  tomado: unknown; // no app é Log | null; truthy = já tomado
  hora: string;
};

export function calcularBadge(
  modo: 'nao' | 'atividades' | 'notificacoes' | undefined,
  tasks: TarefaBadge[],
  doses: DoseBadge[],
  badDay: boolean,
  agora: Date = new Date(),
): number {
  const m = modo || 'atividades';
  if (m === 'nao') return 0;
  const p = (n: number) => String(n).padStart(2, '0');
  const d = `${agora.getFullYear()}-${p(agora.getMonth() + 1)}-${p(agora.getDate())}`;
  const abertasHoje = tasks.filter((t) => !t.done_at && !t.status && t.kind !== 'nota' && t.due_date === d);
  if (m === 'atividades') {
    if (!badDay) return abertasHoje.length;
    const ess = abertasHoje.filter((t) => t.essential);
    return ess.length ? ess.length : Math.min(1, abertasHoje.length);
  }
  const hm = `${p(agora.getHours())}:${p(agora.getMinutes())}`;
  const dosesPendentes = doses.filter((x) => !x.tomado && (x.hora || '').slice(0, 5) <= hm).length;
  const tarefasNaHora = abertasHoje.filter((t) => t.due_time && t.due_time.slice(0, 5) <= hm).length;
  return dosesPendentes + tarefasNaHora;
}
