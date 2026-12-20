import type { Task } from './store';
import { lerItemConta, salvarItemConta } from './storageConta';

// Bônus por entregar antes do prazo (isolado por conta validada — A1).
// Prazo: com hora, é o fim do bloco (hora + duração); só com data, é o começo daquele dia
// (ou seja, só conta se terminou num dia anterior).
// Contra abuso: a antecedência nunca passa do tempo que a tarefa já existia
// (criar e concluir na hora não vale), cada tarefa só ganha uma vez e há um teto por dia.
const FAIXAS: [number, number][] = [
  [3 * 864e5, 12], // 3 dias ou mais
  [864e5, 8], // 1 dia
  [4 * 36e5, 6], // 4 horas
  [36e5, 4], // 1 hora
  [15 * 6e4, 2], // 15 min
];
export const TETO_DIA = 30;
export const MOTIVO_ANTES = 'Entregou antes do prazo';
const CHAVE = 'tempus.antes';

export function prazoDe(t: Task): number | null {
  if (!t.due_date) return null;
  if (t.due_time) {
    const d = new Date(`${t.due_date}T${t.due_time.slice(0, 5)}:00`);
    return d.getTime() + (t.minutes || 0) * 6e4;
  }
  return new Date(`${t.due_date}T00:00:00`).getTime();
}

function jaGanhou(): string[] {
  try { return JSON.parse(lerItemConta(CHAVE) || '[]'); } catch { return []; }
}

export function marcarGanho(id: string) {
  const ids = [...jaGanhou().filter((x) => x !== id), id].slice(-500);
  salvarItemConta(CHAVE, JSON.stringify(ids));
}

export function textoAntes(ms: number): string {
  const min = Math.round(ms / 6e4);
  if (min < 60) return `${min} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `${h} h`;
  const d = Math.floor(h / 24);
  return `${d} ${d === 1 ? 'dia' : 'dias'}`;
}

/** Quantos pontos de bônus a tarefa vale agora (0 se não vale). */
export function bonusAntes(t: Task, ganhoHoje: number, agora = Date.now()): { pontos: number; antes: number } {
  const prazo = prazoDe(t);
  if (prazo == null || jaGanhou().includes(t.id)) return { pontos: 0, antes: 0 };
  const criada = new Date(t.created_at).getTime();
  const antes = Math.min(prazo - agora, Number.isFinite(criada) ? agora - criada : 0);
  if (antes <= 0) return { pontos: 0, antes: 0 };
  const faixa = FAIXAS.find(([ms]) => antes >= ms);
  const pontos = Math.min(faixa ? faixa[1] : 0, Math.max(0, TETO_DIA - ganhoHoje));
  return { pontos, antes: prazo - agora };
}
