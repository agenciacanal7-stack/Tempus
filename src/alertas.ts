// Avisos escolhidos em cada tarefa (1 semana, 1 dia, 1 h, 30 min, 10 min antes)
// e a contagem regressiva opcional ("faltam 42:10 para...").
// Ficam na tabela "itens" (tipo 'alerta'), sem precisar de migração no banco.
import type { Task } from './store';
import { useItensCompartilhado, mexerCompartilhado, type Item } from './itens';
import { supabase } from './supabase';

export type AlertaTarefa = { task_id: string; antes: number[]; contagem: number | null };

export const OPCOES_AVISO: { min: number; nome: string }[] = [
  { min: 10080, nome: '1 semana' }, { min: 1440, nome: '1 dia' }, { min: 60, nome: '1 h' }, { min: 30, nome: '30 min' }, { min: 10, nome: '10 min' },
];
export const OPCOES_CONTAGEM: { min: number; nome: string }[] = [
  { min: 15, nome: '15 min' }, { min: 30, nome: '30 min' }, { min: 60, nome: '1 h' }, { min: 120, nome: '2 h' }, { min: 180, nome: '3 h' }, { min: 1440, nome: '1 dia' },
];
export const CONTAGEM_PADRAO = 60;
// Tarefa com dia e sem hora: os avisos contam a partir das 09:00 desse dia.
export const HORA_SEM_HORA = '09:00';

export const nomeAntes = (m: number) => {
  const fixo = OPCOES_AVISO.find((x) => x.min === m)?.nome;
  if (fixo) return fixo;
  const d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60), mi = m % 60;
  return [d ? `${d} dia${d > 1 ? 's' : ''}` : '', h ? `${h} h` : '', mi ? `${mi} min` : ''].filter(Boolean).join(' e ') || '0 min';
};

export function quandoTarefa(t: Pick<Task, 'due_date' | 'due_time'>): Date | null {
  if (!t.due_date) return null;
  const [y, mo, d] = t.due_date.split('-').map(Number);
  const [h, mi] = (t.due_time || HORA_SEM_HORA).slice(0, 5).split(':').map(Number);
  return new Date(y, mo - 1, d, h, mi, 0);
}

export function useAlertas() {
  return useItensCompartilhado<AlertaTarefa>('alerta');
}
export const alertaDe = (xs: Item<AlertaTarefa>[], taskId: string) => xs.find((x) => x.dados.task_id === taskId);

export async function salvarAlerta(atual: Item<AlertaTarefa> | undefined, dados: AlertaTarefa) {
  const vazio = !dados.antes.length && !dados.contagem;
  if (atual && vazio) {
    mexerCompartilhado<AlertaTarefa>('alerta', (xs) => xs.filter((x) => x.id !== atual.id));
    await supabase.from('itens').delete().eq('id', atual.id);
  } else if (atual) {
    mexerCompartilhado<AlertaTarefa>('alerta', (xs) => xs.map((x) => (x.id === atual.id ? { ...x, dados } : x)));
    await supabase.from('itens').update({ dados, updated_at: new Date().toISOString() }).eq('id', atual.id);
  } else if (!vazio) {
    const { data } = await supabase.from('itens').insert({ tipo: 'alerta', dados }).select().single();
    if (data) mexerCompartilhado<AlertaTarefa>('alerta', (xs) => [...xs.filter((x) => x.id !== data.id), data as Item<AlertaTarefa>]);
  }
}

// Texto do aviso: "Falta 1 dia" / "Reunião, amanhã às 15:00."
export function textoAviso(t: Pick<Task, 'title' | 'due_date' | 'due_time'>, m: number) {
  const hora = (t.due_time || '').slice(0, 5);
  const quando = m >= 10080 ? 'daqui a 1 semana' : m >= 1440 ? 'amanhã' : 'hoje';
  const n = nomeAntes(m);
  return { title: `🔔 Falta${/^1 /.test(n) ? '' : 'm'} ${n}`, body: `${t.title}, ${quando}${hora ? ` às ${hora}` : ''}.` };
}

// A contagem ativa mais próxima: tarefa aberta ou compromisso da agenda,
// usando o tempo escolhido no alerta ou os 60 min padrão antes do horário.
export type Contagem = { task: Pick<Task, 'id' | 'title' | 'due_date' | 'due_time'>; fim: number; inicio: number; falta: number };
export function contagemAtiva(
  tasks: Task[],
  alertas: Item<AlertaTarefa>[],
  agora = Date.now(),
  events: { id?: string; title: string; date: string; time: string | null }[] = [],
): Contagem | null {
  let melhor: Contagem | null = null;
  const considerados = new Set<string>();
  const testar = (task: Pick<Task, 'id' | 'title' | 'due_date' | 'due_time'>, janelaMin: number) => {
    const q = quandoTarefa(task);
    if (!q) return;
    const fim = q.getTime();
    const inicio = fim - janelaMin * 60000;
    // Mostra até 5 minutos depois do horário ("começou há 2 min").
    if (agora < inicio || agora > fim + 5 * 60000) return;
    if (!melhor || fim < melhor.fim) melhor = { task, fim, inicio, falta: fim - agora };
  };
  for (const a of alertas) {
    if (!a.dados.contagem) continue;
    const t = tasks.find((x) => x.id === a.dados.task_id);
    if (!t || t.done_at || t.status) continue;
    considerados.add(t.id);
    testar(t, a.dados.contagem);
  }
  for (const t of tasks) {
    if (considerados.has(t.id) || t.done_at || t.status || !t.due_date || !t.due_time) continue;
    testar(t, CONTAGEM_PADRAO);
  }
  for (const e of events) {
    if (!e.date || !e.time) continue;
    testar({ id: e.id || `ev:${e.date}:${e.time}:${e.title}`, title: e.title, due_date: e.date, due_time: e.time }, CONTAGEM_PADRAO);
  }
  return melhor;
}

// 42:10 / 1:05:30 / 1 dia 3:20:00
export function relogio(ms: number) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
  const p = (n: number) => String(n).padStart(2, '0');
  const base = h || d ? `${h}:${p(m)}:${p(x)}` : `${m}:${p(x)}`;
  return d ? `${d} dia${d > 1 ? 's' : ''} ${base}` : base;
}

// Salva na hora (tela de ver a tarefa): um salvamento por vez, sempre olhando o que já existe.
let fila: Promise<unknown> = Promise.resolve();
export function salvarAlertaDaTarefa(dados: AlertaTarefa) {
  fila = fila.catch(() => {}).then(async () => {
    let atual: Item<AlertaTarefa> | undefined;
    mexerCompartilhado<AlertaTarefa>('alerta', (xs) => { atual = alertaDe(xs, dados.task_id); return xs; });
    await salvarAlerta(atual, dados);
  });
  return fila;
}

// O que vai em destaque fora do app (tela bloqueada do iPhone, janelinha do Mac):
// o foco rodando tem prioridade; senão, a contagem regressiva ativa.
export type Destaque = { chave: string; titulo: string; hora: string; inicio: number; fim: number; falta: number; foco: boolean };
type FocoSalvo = { taskId: string | null; length: number; endAt: number | null; leftMs: number };
export function focoRodando(tasks: Task[], agora = Date.now()): Destaque | null {
  let f: FocoSalvo | null = null;
  try { f = JSON.parse(localStorage.getItem('tempus.foco') || 'null'); } catch { f = null; }
  if (!f || !f.endAt || f.endAt <= agora) return null;
  const t = tasks.find((x) => x.id === f!.taskId);
  const d = new Date(f.endAt);
  const hora = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  return { chave: `foco|${f.endAt}`, titulo: t ? `Foco: ${t.title}` : 'Foco', hora, inicio: f.endAt - (f.length || 25) * 60000, fim: f.endAt, falta: f.endAt - agora, foco: true };
}
export function destaque(tasks: Task[], alertas: Item<AlertaTarefa>[], agora = Date.now()): Destaque | null {
  const f = focoRodando(tasks, agora);
  if (f) return f;
  const c = contagemAtiva(tasks, alertas, agora);
  if (!c) return null;
  return { chave: `${c.task.id}|${c.fim}`, titulo: c.task.title, hora: (c.task.due_time || '').slice(0, 5), inicio: c.inicio, fim: c.fim, falta: c.falta, foco: false };
}
