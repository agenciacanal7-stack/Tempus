// Ponte com o app de iPhone (Capacitor). No navegador comum, nada disso roda.
// Sem conta paga da Apple não existe push do servidor, então o próprio iPhone agenda
// os lembretes (tarefas com horário, remédios e comida) e eles chegam mesmo com o app fechado.
import type { Task, Settings } from './store';
import { lerPrefs } from './prefs';
import { ymd } from './dates';
import type { Item as ItemSalvo } from './itens';
import { quandoTarefa, textoAviso, nomeAntes, focoRodando, type AlertaTarefa } from './alertas';
import { lerItemConta, salvarItemConta } from './storageConta';
import { obterGeracaoSessaoItens, obterUidSessaoItens } from './sessaoItens';
import { validarUrlExternaSegura } from './segurancaIos';

type Cap = { isNativePlatform?: () => boolean; getPlatform?: () => string; nativePromise: <R = unknown>(plugin: string, method: string, options?: Record<string, unknown>) => Promise<R> };
const C = () => (window as unknown as { Capacitor?: Cap }).Capacitor;

export const isIOSApp = () => { const c = C(); return !!c && !!c.isNativePlatform?.() && c.getPlatform?.() === 'ios'; };

const LN = <R = unknown,>(method: string, options?: Record<string, unknown>) => C()!.nativePromise<R>('LocalNotifications', method, options);

export async function permissaoIOS(): Promise<boolean> {
  if (!isIOSApp()) return false;
  try {
    const p = await LN<{ display: string }>('checkPermissions');
    if (p.display === 'granted') return true;
    const r = await LN<{ display: string }>('requestPermissions');
    if (r.display === 'granted') {
      window.dispatchEvent(new Event('tempus-permissao-ios'));
      return true;
    }
    return false;
  } catch { return false; }
}

// Notificação imediata (timer, foco, teste...).
export function iosNotify(title: string, body: string) {
  if (!isIOSApp()) return;
  const id = Math.floor(Math.random() * 1_000_000) + 1_000_000;
  LN('schedule', { notifications: [{ id, title, body, sound: 'default' }] }).catch(() => {});
}

export async function trocarIconeIOS(nome: string | null): Promise<boolean> {
  if (!isIOSApp()) return false;
  try {
    const r = await C()!.nativePromise<{ ok?: boolean }>('ContagemAoVivo', 'trocarIcone', { nome: nome || '' });
    return !!r?.ok;
  } catch { return false; }
}

// Tags que o iPhone já agenda sozinho: não repetir quando o app está aberto.
export const agendadoNoIOS = (tag?: string) => isIOSApp() && !!tag && /^(antes-|hora-|remedio|comida|lemb-|cont-)/.test(tag);

const toMin = (hm: string) => { const [h, m] = hm.split(':').map(Number); return h * 60 + m; };
const dentroSilencio = (min: number, de: string, ate: string) => {
  const a = toMin(de), b = toMin(ate);
  return a <= b ? min >= a && min < b : min >= a || min < b;
};
const horarios = (s: string) => (s || '').split(',').map((x) => x.trim()).filter((x) => /^\d{1,2}:\d{2}$/.test(x));

type Item = { id: number; title: string; body: string; at?: Date; on?: { weekday?: number; hour: number; minute: number } };
let ultimo = '';
let ultArgs: Parameters<typeof agendarIOS> | null = null;
// Marcou um remédio: refaz a agenda para cancelar as repetições daquela dose.
if (typeof window !== 'undefined') window.addEventListener('tempus-remedios', () => { if (ultArgs) agendarIOS(...ultArgs); });

// Refaz a agenda de lembretes do iPhone. Chamado sempre que tarefas ou ajustes mudam.
export async function agendarIOS(tasks: Task[], settings: Settings, alertas: ItemSalvo<AlertaTarefa>[] = []) {
  if (!isIOSApp()) return;
  ultArgs = [tasks, settings, alertas];
  const n = lerPrefs(settings.prefs).notif;
  const agora = Date.now();
  const ant = Number(n.antecedencia) || 10;
  const fora = (d: Date, remedio = false) => !remedio && n.silencio && dentroSilencio(d.getHours() * 60 + d.getMinutes(), n.silencio_de, n.silencio_ate);
  const itens: Item[] = [];
  let id = 1;

  // Tarefas com horário dos próximos 7 dias.
  const limite = agora + 7 * 86400000;
  for (const t of tasks) {
    if (t.done_at || t.status || t.kind === 'nota' || !t.due_date || !t.due_time) continue;
    const [y, mo, d] = t.due_date.split('-').map(Number);
    const [h, mi] = t.due_time.slice(0, 5).split(':').map(Number);
    const quando = new Date(y, mo - 1, d, h, mi, 0);
    if (quando.getTime() > limite) continue;
    const antes = new Date(quando.getTime() - ant * 60000);
    const proprios = alertas.some((a) => a.dados.task_id === t.id && a.dados.antes.length);
    if (!proprios && n.tarefa_antes && antes.getTime() > agora && !fora(antes)) itens.push({ id: id++, at: antes, title: `⏳ Começa em ${ant} min`, body: `${t.title}. Dá tempo de beber água e encerrar o que está fazendo.` });
    if (n.tarefa_agora && quando.getTime() > agora && !fora(quando)) itens.push({ id: id++, at: quando, title: '▶️ Começa agora', body: `${t.title}. Um passo pequeno já vale.` });
  }
  // Avisos escolhidos em cada tarefa (até 1 semana antes) e início da contagem regressiva.
  for (const a of alertas) {
    const t = tasks.find((x) => x.id === a.dados.task_id);
    const q = t && !t.done_at && !t.status ? quandoTarefa(t) : null;
    if (!t || !q) continue;
    for (const m of a.dados.antes) {
      const at = new Date(q.getTime() - m * 60000);
      if (at.getTime() <= agora || at.getTime() > limite || fora(at)) continue;
      const x = textoAviso(t, m);
      itens.push({ id: id++, at, title: x.title, body: x.body });
    }
    if (a.dados.contagem) {
      const at = new Date(q.getTime() - a.dados.contagem * 60000);
      if (at.getTime() > agora && at.getTime() <= limite && !fora(at)) itens.push({ id: id++, at, title: '⏱️ Contagem começou', body: `Faltam ${nomeAntes(a.dados.contagem)} para ${t.title}. Abra o Dito para ver o tempo correndo.` });
    }
  }
  itens.sort((a, b) => a.at!.getTime() - b.at!.getTime());

  // Remédios e comida: todo dia no mesmo horário.
  const diarios: Item[] = [];
  if (n.remedio) for (const r of settings.remedios || []) for (const hm of r.horarios || []) {
    if (!r.nome) continue;
    const [hour, minute] = hm.split(':').map(Number);
    const body = `${r.nome}${r.dose ? ` (${r.dose})` : ''}. Toque em Tomei no Dito.`;
    // Só nos dias escolhidos (no iOS, weekday 1 = domingo).
    const dias = r.dias && r.dias.length && r.dias.length < 7 ? r.dias : null;
    if (dias) for (const d of dias) diarios.push({ id: 0, on: { weekday: d + 1, hour, minute }, title: '💊 Hora do remédio', body });
    else diarios.push({ id: 0, on: { hour, minute }, title: '💊 Hora do remédio', body });
  }
  // Repetir até marcar: com o ntfy ligado quem repete é o servidor (para no instante em que você marca
  // em qualquer aparelho). Sem ntfy, o próprio iPhone agenda as repetições das doses de hoje ainda abertas.
  if (n.remedio && n.remedio_lembrete && !ntfyLigado()) {
    const intervalo = Math.max(5, Number(n.remedio_intervalo) || 5);
    let tomados: string[] = [];
    try { const t = JSON.parse(lerItemConta('tempus.remedios.tomados') || 'null'); if (t && t.dia === ymd(new Date())) tomados = t.keys || []; } catch { /* nada */ }
    const hoje = new Date();
    const fim = new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate(), 23, 59).getTime();
    const reps: Item[] = [];
    for (const r of settings.remedios || []) {
      if (!r.nome || (r.dias && r.dias.length && !r.dias.includes(hoje.getDay()))) continue;
      for (const hm of r.horarios || []) {
        if (tomados.includes(`${r.nome}@${hm}`)) continue;
        const [hour, minute] = hm.split(':').map(Number);
        const base = new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate(), hour, minute).getTime();
        for (let k = 1; k <= 24; k++) {
          const at = base + k * intervalo * 60000;
          if (at <= agora) continue;
          if (at > fim) break;
          reps.push({ id: 0, at: new Date(at), title: '💊 Ainda falta marcar o remédio', body: `${r.nome}${r.dose ? ` (${r.dose})` : ''}, das ${hm}. Já tomou? Toque em Tomei e eu paro de avisar.` });
        }
      }
    }
    reps.sort((a, b) => a.at!.getTime() - b.at!.getTime());
    diarios.push(...reps.slice(0, 24));
  }
  if (n.comida) for (const hm of horarios(settings.meal_times)) {
    const [hour, minute] = hm.split(':').map(Number);
    if (n.silencio && dentroSilencio(hour * 60 + minute, n.silencio_de, n.silencio_ate)) continue;
    diarios.push({ id: 0, on: { hour, minute }, title: '🍽️ Cuidado', body: 'Hora de comer alguma coisa.' });
  }

  // O iOS guarda no máximo 64 lembretes pendentes.
  const todos = [...diarios, ...itens].slice(0, 60).map((x, i) => ({ ...x, id: i + 1 }));
  const chave = JSON.stringify(todos.map((x) => [x.title, x.body, x.at?.getTime(), x.on]));
  if (chave === ultimo) return;
  ultimo = chave;

  try {
    const pend = await LN<{ notifications: { id: number }[] }>('getPending');
    const velhos = (pend.notifications || []).filter((x) => Number(x.id) < 1_000_000);
    if (velhos.length) await LN('cancel', { notifications: velhos.map((x) => ({ id: Number(x.id) })) });
    if (!todos.length) return;
    await LN('schedule', {
      notifications: todos.map((x) => ({
        id: x.id, title: x.title, body: x.body, sound: 'default',
        schedule: x.at ? { at: x.at, allowWhileIdle: true } : { on: x.on, allowWhileIdle: true },
      })),
    });
  } catch { ultimo = ''; }
}

// Cancela todas as notificações locais agendadas e encerra Live Activity ao sair ou trocar de conta (iOS/Android).
export async function cancelarNotificacoesIOS(): Promise<void> {
  ultimo = '';
  ultArgs = null;
  ultimaAoVivo = '';
  if (!isIOSApp()) return;
  try {
    const pend = await LN<{ notifications: { id: number }[] }>('getPending');
    const lista = (pend.notifications || []).map((x) => ({ id: Number(x.id) }));
    if (lista.length) await LN('cancel', { notifications: lista });
  } catch { /* ignora */ }
  try {
    await C()!.nativePromise('ContagemAoVivo', 'parar');
  } catch { /* ignora */ }
}

// Avisos do servidor (coach, bom dia, água...) no iPhone, pelo app grátis ntfy (isolado por uid).
export function topicoNtfy(): string {
  let t = lerItemConta('tempus.ntfy');
  if (!t) {
    t = `dito-${crypto.randomUUID().replace(/-/g, '')}`;
    salvarItemConta('tempus.ntfy', t);
  }
  return t;
}
export const ntfyLigado = () => lerItemConta('tempus.ntfy.on') === '1';
export async function ligarNtfy(upsert: (endpoint: string) => Promise<boolean>): Promise<boolean> {
  const ok = await upsert(`ntfy:${topicoNtfy()}`);
  if (ok) salvarItemConta('tempus.ntfy.on', '1');
  return ok;
}

// Contagem regressiva ao vivo na tela bloqueada (Live Activity).
// O iPhone só deixa começar com o app aberto: então começa assim que o app abre, se a tarefa
// está nas próximas 8 horas. O relógio fica parado no tempo escolhido e corre sozinho a partir do início.
export type PayloadLiveActivity = {
  uid: string;
  tipo: 'foco' | 'contagem';
  taskId: string;
  titulo: string;
  hora: string;
  inicio: number;
  fim: number;
  exibirTitulo: boolean;
  modoPrivado: boolean;
};

export type ResultadoPayloadLiveActivity =
  | { acao: 'iniciar'; chave: string; payload: PayloadLiveActivity }
  | { acao: 'parar'; motivo: 'sem_sessao' | 'sessao_desatualizada' | 'sem_atividade' };

// Montagem pura e validada do payload da Live Activity (privacidade por padrão + isolamento por conta/geração).
export function montarPayloadLiveActivity(params: {
  tasks: Task[];
  alertas: ItemSalvo<AlertaTarefa>[];
  uid?: string | null;
  geracao?: number;
  exibirTitulo?: boolean;
  agora?: number;
  uidAtivoAtual?: string | null;
  geracaoAtual?: number;
}): ResultadoPayloadLiveActivity {
  const uidAtivo = params.uidAtivoAtual !== undefined ? params.uidAtivoAtual : obterUidSessaoItens();
  const geracaoAtual = params.geracaoAtual !== undefined ? params.geracaoAtual : obterGeracaoSessaoItens();
  const uid = (params.uid ?? uidAtivo ?? '').trim();
  if (!uid || !uidAtivo) return { acao: 'parar', motivo: 'sem_sessao' };
  if (uid !== uidAtivo) return { acao: 'parar', motivo: 'sessao_desatualizada' };
  if (params.geracao !== undefined && params.geracao !== geracaoAtual) {
    return { acao: 'parar', motivo: 'sessao_desatualizada' };
  }

  const exibirTitulo = params.exibirTitulo === true;
  const modoPrivado = !exibirTitulo;
  const agora = params.agora ?? Date.now();

  // Foco rodando tem prioridade: o timer do foco aparece grande na tela bloqueada.
  const foco = focoRodando(params.tasks, agora);
  if (foco) {
    const titulo = modoPrivado ? 'Foco em andamento' : foco.titulo;
    const taskId = modoPrivado ? 'privado-foco' : 'foco';
    const hora = `até ${foco.hora}`;
    const chave = `${uid}|${geracaoAtual}|foco|${modoPrivado ? 'priv' : 'pub'}|${foco.inicio}|${foco.fim}|${titulo}`;
    return {
      acao: 'iniciar',
      chave,
      payload: { uid, tipo: 'foco', taskId, titulo, hora, inicio: foco.inicio, fim: foco.fim, exibirTitulo, modoPrivado },
    };
  }

  let melhor: { t: Task; fim: number; inicio: number } | null = null;
  for (const a of params.alertas) {
    if (!a.dados.contagem) continue;
    const t = params.tasks.find((x) => x.id === a.dados.task_id);
    const q = t && !t.done_at && !t.status ? quandoTarefa(t) : null;
    if (!t || !q) continue;
    const fim = q.getTime();
    if (fim < agora - 5 * 60000 || fim > agora + 8 * 3600000) continue;
    if (!melhor || fim < melhor.fim) melhor = { t, fim, inicio: fim - a.dados.contagem * 60000 };
  }
  if (!melhor) return { acao: 'parar', motivo: 'sem_atividade' };

  const titulo = modoPrivado ? 'Contagem em andamento' : melhor.t.title;
  const taskId = modoPrivado ? 'privado-contagem' : melhor.t.id;
  const hora = (melhor.t.due_time || '09:00').slice(0, 5);
  const chave = `${uid}|${geracaoAtual}|contagem|${modoPrivado ? 'priv' : 'pub'}|${taskId}|${melhor.fim}|${melhor.inicio}|${titulo}`;
  return {
    acao: 'iniciar',
    chave,
    payload: { uid, tipo: 'contagem', taskId, titulo, hora, inicio: melhor.inicio, fim: melhor.fim, exibirTitulo, modoPrivado },
  };
}

let ultimaAoVivo = '';

export async function pararLiveActivityIOS(): Promise<void> {
  ultimaAoVivo = '';
  if (!isIOSApp()) return;
  try {
    await C()!.nativePromise('ContagemAoVivo', 'parar');
  } catch { /* ignora */ }
}

export function contagemAoVivoIOS(
  tasks: Task[],
  alertas: ItemSalvo<AlertaTarefa>[],
  opts?: { uid?: string | null; geracao?: number; exibirTitulo?: boolean },
) {
  if (!isIOSApp()) return;
  const P = <R = unknown,>(m: string, o?: Record<string, unknown>) => C()!.nativePromise<R>('ContagemAoVivo', m, o);
  const res = montarPayloadLiveActivity({
    tasks,
    alertas,
    uid: opts?.uid,
    geracao: opts?.geracao,
    exibirTitulo: opts?.exibirTitulo,
  });
  if (res.acao === 'parar') {
    if (ultimaAoVivo !== '' || res.motivo !== 'sem_atividade') {
      ultimaAoVivo = '';
      P('parar').catch(() => {});
    }
    return;
  }
  if (res.chave === ultimaAoVivo) return;
  ultimaAoVivo = res.chave;
  P('iniciar', res.payload).catch(() => { ultimaAoVivo = ''; });
}

// ===== Verificador de atualizações do app de iPhone (GitHub Releases + AltStore) =====
export type InfoAtualizacaoIOS = { atual: string; nova: string | null; url: string | null };

export function compararVersao(a: string, b: string): number {
  const pa = a.replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  const pb = b.replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const da = pa[i] || 0, db = pb[i] || 0;
    if (da !== db) return da - db;
  }
  return 0;
}

export async function versaoIOS(): Promise<string> {
  if (!isIOSApp()) return '';
  try {
    const r = await C()!.nativePromise<{ versao?: string }>('ContagemAoVivo', 'versao');
    return r?.versao || '1.0.7';
  } catch {
    return '1.0.7';
  }
}

type ReleaseGH = { tag_name?: string; draft?: boolean; assets?: { name?: string; browser_download_url?: string }[] };

export async function checarAtualizacaoIOS(notificar = false): Promise<InfoAtualizacaoIOS | null> {
  if (!isIOSApp()) return null;
  const atual = await versaoIOS();
  const r = await fetch('https://api.github.com/repos/agenciacanal7-stack/Tempus/releases?per_page=15', { cache: 'no-store' });
  if (!r.ok) throw new Error('Sem conexão com o servidor de atualizações.');
  const lista = (await r.json()) as ReleaseGH[];
  let melhorV: string | null = null;
  let melhorUrl: string | null = null;
  for (const rel of lista) {
    if (rel.draft || !rel.tag_name?.startsWith('ios-v')) continue;
    const v = rel.tag_name.slice(5);
    const ipa = (rel.assets || []).find((a) => a.name?.endsWith('.ipa') && a.browser_download_url);
    if (!ipa?.browser_download_url) continue;
    if (!melhorV || compararVersao(v, melhorV) > 0) {
      melhorV = v;
      melhorUrl = ipa.browser_download_url;
    }
  }
  if (melhorV && compararVersao(melhorV, atual) > 0) {
    if (notificar && localStorage.getItem('tempus.ios.upd.avisado') !== melhorV) {
      localStorage.setItem('tempus.ios.upd.avisado', melhorV);
      iosNotify('Atualização disponível', `Dito ${melhorV} está pronto para instalar no iPhone.`);
    }
    return { atual, nova: melhorV, url: melhorUrl };
  }
  return { atual, nova: null, url: null };
}

export async function abrirUrlExternaIOS(url: string): Promise<boolean> {
  const segura = validarUrlExternaSegura(url);
  if (!segura) return false;
  if (isIOSApp()) {
    try {
      const r = await C()!.nativePromise<{ ok?: boolean }>('ContagemAoVivo', 'abrirExterno', { url: segura });
      if (r?.ok) return true;
      return false;
    } catch {
      return false;
    }
  }
  window.open(segura, '_blank', 'noopener,noreferrer');
  return true;
}

export async function instalarPeloAltStore(ipaUrl: string): Promise<'altstore' | 'download'> {
  const ipaSegura = validarUrlExternaSegura(ipaUrl);
  if (!ipaSegura) return 'download';
  const altUrl = validarUrlExternaSegura(`altstore://install?url=${encodeURIComponent(ipaSegura)}`);
  if (isIOSApp() && altUrl) {
    try {
      const r = await C()!.nativePromise<{ ok?: boolean }>('ContagemAoVivo', 'abrirExterno', { url: altUrl });
      if (r?.ok) return 'altstore';
    } catch {
      return 'download';
    }
  }
  await abrirUrlExternaIOS(ipaSegura);
  return 'download';
}
