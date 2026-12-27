import test from 'node:test';
import assert from 'node:assert/strict';
import { progressoDoDia, type TarefaContagem } from '../src/progressoDia.ts';
import { classificarErroGoogle, estadoAgendaGoogle, GOOGLE_INICIAL, type GoogleState } from '../src/agendaEstado.ts';
import { calcularBadge } from '../src/badgeCalc.ts';
import { ymd } from '../src/dates.ts';

const HOJE = '2026-12-17';

test('progressoDoDia: conta nova / zero tarefas válidas para hoje retorna 0% e temPlanejado=false', () => {
  const res = progressoDoDia([], HOJE);
  assert.deepEqual(res, { pendentes: 0, feitas: 0, total: 0, pct: 0, temPlanejado: false });
});

test('progressoDoDia: tarefas soltas na caixa de entrada (sem due_date) não contam como planejadas', () => {
  const tasks: TarefaContagem[] = [
    { id: '1', due_date: null, done_at: null },
    { id: '2', due_date: null, done_at: `${HOJE}T10:00:00.000Z` },
    { id: '3', due_date: HOJE, done_at: null, kind: 'nota' },
    { id: '4', due_date: HOJE, done_at: null, status: 'arquivada' },
  ];
  const res = progressoDoDia(tasks, HOJE);
  assert.deepEqual(res, { pendentes: 0, feitas: 0, total: 0, pct: 0, temPlanejado: false });
});

test('progressoDoDia: 0/3, 1/3 e 3/3 calculam porcentagem correta e recalculam ao reabrir ou adicionar', () => {
  const base: TarefaContagem[] = [
    { id: '1', due_date: HOJE, done_at: null },
    { id: '2', due_date: HOJE, done_at: null },
    { id: '3', due_date: HOJE, done_at: null },
  ];
  assert.deepEqual(progressoDoDia(base, HOJE), { pendentes: 3, feitas: 0, total: 3, pct: 0, temPlanejado: true });

  const umaFeita: TarefaContagem[] = [
    { id: '1', due_date: HOJE, done_at: `${HOJE}T12:00:00` },
    { id: '2', due_date: HOJE, done_at: null },
    { id: '3', due_date: HOJE, done_at: null },
  ];
  assert.deepEqual(progressoDoDia(umaFeita, HOJE), { pendentes: 2, feitas: 1, total: 3, pct: 33, temPlanejado: true });

  const tresFeitas: TarefaContagem[] = [
    { id: '1', due_date: HOJE, done_at: `${HOJE}T12:00:00` },
    { id: '2', due_date: HOJE, done_at: `${HOJE}T13:00:00` },
    { id: '3', due_date: HOJE, done_at: `${HOJE}T14:00:00` },
  ];
  assert.deepEqual(progressoDoDia(tresFeitas, HOJE), { pendentes: 0, feitas: 3, total: 3, pct: 100, temPlanejado: true });

  // Reabrir uma tarefa: volta para 2/3 (67%)
  const reaberta: TarefaContagem[] = [
    ...tresFeitas.slice(0, 2),
    { id: '3', due_date: HOJE, done_at: null },
  ];
  assert.deepEqual(progressoDoDia(reaberta, HOJE), { pendentes: 1, feitas: 2, total: 3, pct: 67, temPlanejado: true });

  // Adicionar nova tarefa para hoje: 2/4 (50%)
  const adicionada: TarefaContagem[] = [
    ...reaberta,
    { id: '4', due_date: HOJE, done_at: null },
  ];
  assert.deepEqual(progressoDoDia(adicionada, HOJE), { pendentes: 2, feitas: 2, total: 4, pct: 50, temPlanejado: true });
});

test('progressoDoDia: tarefa concluída no fim da noite local (UTC já virou o dia) conta para o dia local', () => {
  const agora = new Date(2026, 11, 17, 22, 30, 0);
  const hojeLocal = ymd(agora);
  const doneIso = agora.toISOString();
  const tasks: TarefaContagem[] = [{ id: '1', due_date: hojeLocal, done_at: doneIso }];
  const res = progressoDoDia(tasks, hojeLocal);
  assert.equal(res.feitas, 1);
  assert.equal(res.total, 1);
  assert.equal(res.pct, 100);
});

test('progressoDoDia: tarefa recorrente concluída hoje gera ocorrência amanhã e não infla total de hoje', () => {
  const tasks: TarefaContagem[] = [
    { id: '1', due_date: HOJE, done_at: `${HOJE}T10:00:00` },
    { id: '2', due_date: '2026-12-18', done_at: null },
  ];
  const res = progressoDoDia(tasks, HOJE);
  assert.deepEqual(res, { pendentes: 0, feitas: 1, total: 1, pct: 100, temPlanejado: true });
});

test('estadoAgendaGoogle: desconectado, carregando, erro e expirado nunca permitem Dia livre', () => {
  assert.equal(estadoAgendaGoogle(GOOGLE_INICIAL).podeMostrarLivre, false);
  assert.equal(estadoAgendaGoogle(GOOGLE_INICIAL).titulo, 'Carregando compromissos…');

  const desc: GoogleState = { ...GOOGLE_INICIAL, status: 'desconectado', loading: false, connected: false };
  const rDesc = estadoAgendaGoogle(desc);
  assert.equal(rDesc.podeMostrarLivre, false);
  assert.equal(rDesc.titulo, 'Google Agenda não conectado');
  assert.equal(rDesc.acao, 'ajustes');

  const err: GoogleState = { ...GOOGLE_INICIAL, status: 'erro', loading: false, connected: true, error: 'Falha de rede' };
  const rErr = estadoAgendaGoogle(err);
  assert.equal(rErr.podeMostrarLivre, false);
  assert.equal(rErr.acao, 'tentar');

  const exp = classificarErroGoogle('O Google recusou. Conecte o Google Agenda de novo.');
  assert.equal(exp.status, 'expirado');
  assert.equal(exp.needsReconnect, true);
  const rExp = estadoAgendaGoogle({ ...GOOGLE_INICIAL, status: exp.status, loading: false, connected: true, error: exp.error, needsReconnect: exp.needsReconnect });
  assert.equal(rExp.podeMostrarLivre, false);
  assert.equal(rExp.acao, 'reconectar');

  const ok: GoogleState = { ...GOOGLE_INICIAL, status: 'conectado', loading: false, connected: true, syncedAt: Date.now() };
  const rOk = estadoAgendaGoogle(ok);
  assert.equal(rOk.podeMostrarLivre, true);
  assert.equal(rOk.eventosConsultados, true);
});

test('calcularBadge: modos nao, atividades e notificacoes', () => {
  const agora = new Date(2026, 11, 17, 10, 30, 0);
  const hoje = ymd(agora);
  const tasks = [
    { done_at: null, due_date: hoje, due_time: '09:00', essential: true },
    { done_at: null, due_date: hoje, due_time: '14:00', essential: false },
    { done_at: null, due_date: null, due_time: null, essential: false },
  ];
  const doses = [
    { tomado: false, hora: '08:00' },
    { tomado: true, hora: '09:00' },
    { tomado: false, hora: '20:00' },
  ];
  assert.equal(calcularBadge('nao', tasks, doses, false, agora), 0);
  assert.equal(calcularBadge('atividades', tasks, doses, false, agora), 2);
  assert.equal(calcularBadge('atividades', tasks, doses, true, agora), 1);
  // Modo notificacoes: 1 dose pendente até 10:30 + 1 tarefa com horário até 10:30 = 2
  assert.equal(calcularBadge('notificacoes', tasks, doses, false, agora), 2);

  // Doses com formato contendo segundos (HH:MM:SS) são devidamente fatiadas e consideradas
  const dosesComSegundos = [
    { tomado: false, hora: '10:30:00' },
    { tomado: false, hora: '10:31:00' },
  ];
  assert.equal(calcularBadge('notificacoes', [], dosesComSegundos, false, agora), 1);
});

test('chavesGemini: retorna chaves configuradas em ordem e filtra vazias', async () => {
  const { chavesGemini } = await import('../api/_controle.ts');
  const backup = { ...process.env };
  try {
    process.env.GEMINI_API_KEY = 'chave-1';
    process.env.GEMINI_API_KEY_2 = '  ';
    process.env.GEMINI_API_KEY_3 = 'chave-3';
    const keys = chavesGemini();
    assert.ok(keys.includes('chave-1'));
    assert.ok(keys.includes('chave-3'));
    assert.ok(!keys.includes('  '));
  } finally {
    process.env = backup;
  }
});

