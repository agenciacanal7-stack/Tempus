// Resumo determinístico e privado: usa os itens já carregados no aparelho.
// Não faz rede, não altera tarefas, não presume execução de compromissos.
import { ymd } from './dates';

type TipoMomento = 'audio_manha' | 'audio_meio_dia' | 'audio_noite' | 'resumo' | 'manha' | 'celebrar' | 'frase_agora';
type Item = {
  title: string; due_date: string | null; end_date?: string | null; due_time: string | null;
  done_at: string | null; status?: string | null; kind?: string; all_day?: boolean;
};
type Evento = { title: string; date: string; endDate?: string | null; time: string | null };
const ACOES = new Set<string>(['audio_manha', 'audio_meio_dia', 'audio_noite', 'resumo', 'manha', 'celebrar', 'frase_agora']);
export const suportaResumoLocal = (acao: string): acao is TipoMomento => ACOES.has(acao);
const qtd = (n: number, singular: string, plural: string) => `${n} ${n === 1 ? singular : plural}`;
const nomeCurto = (s: string) => s.replace(/\s+/g, ' ').trim().slice(0, 140);
const horario = (h: string | null) => h && /^([01]\d|2[0-3]):[0-5]\d/.test(h) ? h.slice(0, 5) : '';

export function resumoDiaLocal(acao: TipoMomento, tarefas: readonly Item[], eventos: readonly Evento[], agora = new Date(), historico = ''): string {
  const dia = ymd(agora);
  const hora = agora.toTimeString().slice(0, 5);
  const ativas = tarefas.filter(t => !t.status && t.kind !== 'nota');
  const feitas = ativas.filter(t => t.done_at && ymd(new Date(t.done_at)) === dia);
  const pendentes = ativas.filter(t => !t.done_at && t.due_date && t.due_date <= dia && (t.end_date || t.due_date) >= dia);
  const agenda = eventos.filter(e => e.date <= dia && (e.endDate || e.date) >= dia);
  const proximos = [
    ...pendentes.filter(t => !t.all_day).map(t => ({ titulo: t.title, hora: horario(t.due_time) })),
    ...agenda.map(e => ({ titulo: e.title, hora: horario(e.time) })),
  ].filter(e => e.hora && e.hora >= hora).sort((a,b) => a.hora.localeCompare(b.hora));
  if (acao === 'frase_agora') {
    const frases = feitas.length
      ? ['Cada passo concluído é motivo para reconhecer seu esforço.', 'Você já avançou. Continue no seu ritmo.', 'O progresso de hoje conta, mesmo quando é pequeno.']
      : ['Uma coisa de cada vez já é um ótimo começo.', 'Comece com um passo que cabe no seu momento.', 'O próximo pequeno passo também é progresso.'];
    return frases.find(f => !historico.includes(f)) || frases[agora.getDate() % frases.length];
  }
  const inicio = acao === 'audio_manha' || acao === 'manha' ? 'Bom dia! Vamos olhar seu dia com calma.'
    : acao === 'audio_meio_dia' ? 'Chegamos à metade do dia. Vale reconhecer o caminho percorrido.'
    : acao === 'audio_noite' ? 'É hora de fechar o dia com tranquilidade.'
    : 'Vamos olhar o que está registrado no seu dia.';
  const partes = [inicio,
    feitas.length ? `Você concluiu ${qtd(feitas.length, 'item', 'itens')} hoje.` : 'Ainda não há itens concluídos registrados hoje.',
    pendentes.length ? `Há ${qtd(pendentes.length, 'item pendente', 'itens pendentes')} previstos para hoje.` : 'Não há itens pendentes previstos para hoje.',
    agenda.length ? `Sua agenda contém ${qtd(agenda.length, 'compromisso', 'compromissos')} neste dia.` : 'Não há compromissos registrados na agenda de hoje.',
  ];
  if (acao !== 'audio_noite' && proximos.length && nomeCurto(proximos[0].titulo)) {
    partes.push(`O próximo horário registrado é ${proximos[0].hora}: ${nomeCurto(proximos[0].titulo)}.`);
  }
  if (acao === 'audio_noite') partes.push('O que ficou registrado para depois continua no Dito. Você pode retomar amanhã, sem precisar resolver tudo agora.');
  else partes.push('Escolha um passo possível, respeite seu ritmo e acompanhe os próximos horários no Dito. Uma coisa de cada vez.');
  return partes.join(' ');
}
