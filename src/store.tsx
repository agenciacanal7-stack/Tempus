import { createContext, useRef, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase, supabaseAnonKey, supabaseUrl } from './supabase';
import { PRAZO_SESSAO_MS } from './aberturaSegura';
import { CofreSessaoIndisponivel, configurarAuthDesktop, limparDispositivoDesktop, loadDesktopSession, ouvirDesktop, registerDesktop, renovarSessaoDesktopCoordenada, saveDesktopSession, vigiarAvisosDesktop } from './desktop';
import { ehErroSessaoRevogada, iniciarCoordenacaoSessao, marcarGeracaoSessao } from './renovacaoSessao';
import { applyTheme, type Mode, type ThemeId } from './themes';
import { today, ymd } from './dates';
import { bonusAntes, marcarGanho, MOTIVO_ANTES } from './bonusAntes';
import { parseTask } from './parse';
import { desconectarGoogle, lerHashRetornoGoogle, listEvents, obterStatusGoogle, syncTask, vincularNovaAgendaDito, type ErroGoogleBackend, type GEvent } from './google';
import { GOOGLE_INICIAL, classificarErroGoogle, type GoogleState } from './agendaEstado';
import { registrarTempo } from './estimativa';
import {
  contarPendenciasConta, definirContaAtivaOffline, ehErroRede, enfileirar, estaOffline, gerarUuid, iniciarMonitorOffline,
  lerCache, lerSessaoOffline, limparCacheRecuperavelConta, salvarCache, salvarSessaoOffline, sincronizarFila, temPendenciasTabela,
} from './offline';
import {
  limparStorageContaRecuperavel,
  registrarSettingsSincronizadoNoServidor,
  type ResultadoLimpezaRecuperavel,
} from './politicaArmazenamento';
import { iniciarSincronizacaoAbasConta, isolarContaLocal, limparGrantOffline } from './acessoOffline';
import { detectarEstadoRetornoAuth, limparParametrosAuthUrl } from './segurancaAuth';
import { cancelarNotificacoesIOS } from './ios';
import { desinscreverWebPushLocal, fecharNotificacoesWebAbertas } from './push';
import { desvincularNotificacoesDaConta, processarDesvinculacoesPendentes, revogarDispositivosNoServidor, vincularContaNotificacoes } from './notificacoesSeguras';
import { ehAmbienteNativo } from './sessaoSegura';
import { consultarStatusCriptoLocal, verificarChaveCriptoLocal } from './criptoLocalNativa';
import { auditarCoberturaArmazenamentoLocal, avaliarCompatibilidadeVersaoNativa } from './recuperacaoSegura';
import { executarLogoutExplicito, logoutExplicitoEmCurso, obterContadorLogoutExplicito, type ResultadoLogoutExplicito } from './logoutSeguro';
import { lerItemConta, removerItemConta, salvarItemConta } from './storageConta';
import {
  invalidarGeracaoSessaoItens,
  obterGeracaoSessaoItens,
  obterUidSessaoItens,
  sincronizarSessaoItens,
  validarEventoRealtimePorConta,
  type PayloadRealtimeLike,
} from './sessaoItens';

export type Task = {
  id: string;
  title: string;
  notes: string | null;
  first_step: string | null;
  list: string;
  due_date: string | null;
  end_date?: string | null;
  all_day?: boolean;
  due_time: string | null;
  minutes: number | null;
  essential: boolean;
  planned: boolean;
  postponed: number;
  done_at: string | null;
  created_at: string;
  gcal_event_id?: string | null;
  source?: string;
  repeat?: string | null;
  status?: 'arquivada' | 'nao_farei' | null;
  status_at?: string | null;
  subtasks?: Subtarefa[];
  tags?: string[];
  priority?: Prioridade;
  kind?: 'tarefa' | 'nota' | 'compromisso';
};

export type Subtarefa = { t: string; done: boolean };
// dias: 0 = domingo … 6 = sábado. Vazio ou ausente = todo dia.
export type Remedio = { nome: string; dose: string; horarios: string[]; dias?: number[] };
export type Prioridade = 'essencial' | 'importante' | 'normal' | 'pode_esperar';
export const PRIORIDADES: { id: Prioridade; nome: string; cor: string }[] = [
  { id: 'essencial', nome: 'Essencial', cor: '#C8664C' },
  { id: 'importante', nome: 'Importante', cor: '#D19A3A' },
  { id: 'normal', nome: 'Normal', cor: '#6F8F7A' },
  { id: 'pode_esperar', nome: 'Pode esperar', cor: '#8A93A6' },
];

export type Settings = {
  theme: ThemeId;
  mode: Mode;
  auto_mode: boolean;
  daily_limit: number;
  hyperfocus_min: number;
  water_every_min: number;
  meds_times: string;
  meal_times: string;
  sounds: boolean;
  remedios: Remedio[];
  agua_meta_ml: number;
  agua_copo_ml: number;
  prefs: Record<string, unknown>;
};

export const DEFAULT_SETTINGS: Settings = {
  theme: 'sereno', mode: 'claro', auto_mode: true, daily_limit: 5, hyperfocus_min: 120,
  water_every_min: 105, meds_times: '08:00', meal_times: '12:30, 19:30', sounds: true, remedios: [], agua_meta_ml: 2000, agua_copo_ml: 250, prefs: {},
};

type XpEvent = { points: number; reason: string; created_at: string };

type Ctx = {
  session: Session | null;
  loading: boolean;
  erroInicializacao: boolean;
  reautenticarAbertura: boolean;
  avisoSessaoNativa: boolean;
  tasksLoaded: boolean;
  tasks: Task[];
  xp: number;
  xpEvents: XpEvent[];
  settings: Settings;
  badDay: boolean;
  setBadDay: (on: boolean) => void;
  saveSettings: (patch: Partial<Settings>) => Promise<void>;
  addTask: (text: string, extra?: Partial<Task>) => Promise<void>;
  updateTask: (id: string, patch: Partial<Task>) => Promise<void>;
  completeTask: (t: Task) => Promise<number>;
  reopenTask: (t: Task) => Promise<void>;
  deleteTask: (id: string) => Promise<void>;
  setStatus: (t: Task, status: Task['status']) => Promise<void>;
  postpone: (t: Task, date: string) => Promise<void>;
  logUnplanned: (title: string) => Promise<void>;
  addXp: (points: number, reason: string) => Promise<void>;
  celebrate: number;
  name: string;
  setName: (n: string) => Promise<void>;
  google: GoogleState;
  events: GEvent[];
  reloadGoogle: () => Promise<void>;
  recarregar: () => Promise<void>;
  disconnectGoogle: () => Promise<void>;
  confirmarNovaAgendaGoogle: () => Promise<void>;
  dbOk: boolean | null;
  realtime: string;
  recuperandoSenha: boolean;
  erroRecuperacao: string | null;
  concluirRecuperacaoSenha: () => void;
  sairDaConta: () => Promise<ResultadoLogoutExplicito>;
};

const TempusCtx = createContext<Ctx | null>(null);

function loadLocalSettings(uid?: string | null): Settings {
  if (!uid) return DEFAULT_SETTINGS;
  try { return { ...DEFAULT_SETTINGS, ...JSON.parse(lerItemConta('tempus.settings', uid) || '{}') }; }
  catch { return DEFAULT_SETTINGS; }
}

function effectiveMode(s: Settings): Mode {
  if (!s.auto_mode) return s.mode;
  const h = new Date().getHours();
  return h >= 19 || h < 6 ? 'escuro' : 'claro';
}

export function TempusProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [erroInicializacao, setErroInicializacao] = useState(false);
  const [reautenticarAbertura, setReautenticarAbertura] = useState(false);
  const [avisoSessaoNativa, setAvisoSessaoNativa] = useState(false);
  const [tasksLoaded, setTasksLoaded] = useState(false);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [xpEvents, setXpEvents] = useState<XpEvent[]>([]);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [badDayDate, setBadDayDate] = useState<string | null>(null);
  const [celebrate, setCelebrate] = useState(0);
  const [google, setGoogle] = useState<GoogleState>(GOOGLE_INICIAL);
  const [events, setEvents] = useState<GEvent[]>([]);
  const [dbOk, setDbOk] = useState<boolean | null>(null);
  const [realtime, setRealtime] = useState('conectando');
  const [recuperandoSenha, setRecuperandoSenha] = useState<boolean>(() => detectarEstadoRetornoAuth(window.location.href).modoRecuperacao);
  const [erroRecuperacao, setErroRecuperacao] = useState<string | null>(() => detectarEstadoRetornoAuth(window.location.href).mensagemErro);

  useEffect(() => { applyTheme(settings.theme, effectiveMode(settings)); }, [settings]);
  useEffect(() => {
    const id = setInterval(() => applyTheme(settings.theme, effectiveMode(settings)), 5 * 60000);
    return () => clearInterval(id);
  }, [settings]);

  useEffect(() => {
    iniciarMonitorOffline();
    configurarAuthDesktop(supabaseUrl, supabaseAnonKey);
    const retornoInicial = detectarEstadoRetornoAuth(window.location.href);
    if (retornoInicial.linkExpiradoOuInvalido) {
      setErroRecuperacao(retornoInicial.mensagemErro);
      setRecuperandoSenha(false);
      limparParametrosAuthUrl(false);
    }
    let ativo = true;
    let revisaoAuth = 0;
    const logoutAntesInit = obterContadorLogoutExplicito();
    // Se o SDK ou a ponte nativa não responder, exibe uma recuperação segura
    // em vez de abrir a tela branca ou descartar o cofre da sessão.
    const prazoInicial = setTimeout(() => { if (ativo) setErroInicializacao(true); }, PRAZO_SESSAO_MS);
    const terminarInit = () => {
      if (!ativo) return;
      clearTimeout(prazoInicial);
      setErroInicializacao(false);
      setReautenticarAbertura(false);
      setLoading(false);
    };
    const initAindaValida = () => ativo && revisaoAuth === 0
      && obterContadorLogoutExplicito() === logoutAntesInit && !logoutExplicitoEmCurso();
    supabase.auth.getSession().then(async ({ data, error }) => {
      if (!initAindaValida()) return;
      if (error && !estaOffline() && !ehErroRede(error)) {
        // Não ressuscitar snapshot diante de sessão rejeitada.
        setSession(null); terminarInit(); return;
      }
      let s = data.session;
      if (retornoInicial.temCodigoPkce || retornoInicial.temTokensHash) {
        limparParametrosAuthUrl(retornoInicial.modoRecuperacao);
        if (retornoInicial.modoRecuperacao && !s) {
          setRecuperandoSenha(false);
          setErroRecuperacao('Este link de recuperação expirou ou já foi usado. Solicite um novo link em "Esqueci minha senha".');
        }
      }
      if (!s) {
        if (ehAmbienteNativo() && retornoInicial.temCodigoPkce && !retornoInicial.modoRecuperacao) {
          setErroRecuperacao('Não foi possível concluir o retorno do Google. Tente entrar novamente.');
        }
        const saved = await loadDesktopSession();
        if (!initAindaValida()) return;
        if (saved && !estaOffline()) {
          try {
            const r = await supabase.auth.setSession({
              access_token: saved.access_token,
              refresh_token: saved.refresh_token,
            });
            s = r.data.session;
          } catch { /* sem rede */ }
        }
      }
      if (!initAindaValida()) return;
      if (!s) {
        // Sem internet (ou refresh falhou): mantém a última sessão válida para o app abrir offline.
        const offline = lerSessaoOffline();
        if (offline && estaOffline()) { s = offline; marcarGeracaoSessao(offline.user.id); }
      } else {
        marcarGeracaoSessao(s.user.id);
        salvarSessaoOffline(s);
        const salvo = await saveDesktopSession(s);
        if (!initAindaValida()) return;
        setAvisoSessaoNativa(!salvo);
      }
      setSession(s); terminarInit();
    }).catch((err) => {
      if (!initAindaValida()) return;
      if (err instanceof CofreSessaoIndisponivel) {
        // Não é logout: não apaga dados, grant ou cofre e não anuncia mudança
        // de conta. Permite novo login real somente após encerrar a leitura.
        // A aprovação do servidor continua obrigatória antes de acessar a UI.
        clearTimeout(prazoInicial);
        setSession(null);
        setErroInicializacao(false);
        setReautenticarAbertura(true);
        return;
      }
      const offline = (estaOffline() || ehErroRede(err)) ? lerSessaoOffline() : null;
      if (offline?.user?.id) marcarGeracaoSessao(offline.user.id);
      setSession(offline);
      terminarInit();
    });
    const { data } = supabase.auth.onAuthStateChange((e, s) => {
      if (!ativo) return;
      if (e !== 'INITIAL_SESSION') revisaoAuth++;
      if (e === 'PASSWORD_RECOVERY') {
        setRecuperandoSenha(true);
        setErroRecuperacao(null);
        limparParametrosAuthUrl(true);
      }
      if (s) {
        // Bloqueia ressurreição por evento atrasado durante logout explícito em curso.
        if (logoutExplicitoEmCurso()) return;
        marcarGeracaoSessao(s.user.id);
        setSession(s);
        salvarSessaoOffline(s);
        const revisao = revisaoAuth;
        // INITIAL_SESSION é tratada na inicialização acima. Para SIGNED_IN e
        // refresh, aguarda a confirmação sem prender o lock do SDK.
        if (e !== 'INITIAL_SESSION') {
          void saveDesktopSession(s).then(ok => {
            if (!ativo || revisao !== revisaoAuth || logoutExplicitoEmCurso()) return;
            setAvisoSessaoNativa(!ok);
            terminarInit();
          });
        }
      } else if (e === 'SIGNED_OUT') {
        setRecuperandoSenha(false);
        // Queda involuntária de rede sem logout explícito mantém acesso offline autorizado (grant 72h).
        // Logout explícito SEMPRE limpa sessão local mesmo offline.
        if (!estaOffline() || logoutExplicitoEmCurso()) {
          marcarGeracaoSessao(null);
          setSession(null);
          salvarSessaoOffline(null);
          void saveDesktopSession(null);
          setAvisoSessaoNativa(false);
          terminarInit();
        } else { terminarInit(); }
      }
      // Retorno OAuth (?google=...) é tratado no efeito dedicado após hidratar o usuário (uid).
    });

    // Coordena renovação de sessão entre primeiro e segundo plano (Desktop, iOS, futuro Android e Web).
    const pararCoordenacao = iniciarCoordenacaoSessao({
      deps: {
        estaOffline,
        renovarViaDesktopNativo: (forcar) => renovarSessaoDesktopCoordenada(forcar),
        renovarViaSupabaseJs: async () => {
          try {
            const { data: r, error } = await supabase.auth.refreshSession();
            if (error) {
              return { ok: false, revogada: ehErroSessaoRevogada(error), erroRede: ehErroRede(error) };
            }
            if (!r.session?.access_token || !r.session?.refresh_token) {
              return { ok: false, revogada: false };
            }
            return {
              ok: true,
              sessao: {
                uid: r.session.user.id,
                access_token: r.session.access_token,
                refresh_token: r.session.refresh_token,
                expires_at: r.session.expires_at ?? null,
              },
            };
          } catch (err) {
            return { ok: false, revogada: ehErroSessaoRevogada(err), erroRede: ehErroRede(err) };
          }
        },
        aplicarSessaoNoCliente: async ({ access_token, refresh_token }) => {
          await supabase.auth.setSession({ access_token, refresh_token });
        },
        limparSessaoLocal: () => {
          setSession(null);
          salvarSessaoOffline(null);
        },
      },
      ouvirEventoDesktop: ouvirDesktop,
      onSessaoSincronizadaDoKeychain: async (s) => {
        try {
          await supabase.auth.setSession({ access_token: s.access_token, refresh_token: s.refresh_token });
        } catch { /* ignora se offline */ }
      },
    });
    return () => {
      ativo = false;
      clearTimeout(prazoInicial);
      data.subscription.unsubscribe();
      pararCoordenacao();
    };
  }, []);

  const uid = loading ? undefined : session?.user.id;
  const uidAnteriorRef = useRef<string | null>(null);
  const reloadInFlight = useRef<Promise<void> | null>(null);
  const lastReloadAt = useRef(0);
  const tasksRef = useRef<Task[]>([]);
  tasksRef.current = tasks;

  // Hidrata tarefas, XP e compromissos do cache local isolado por conta, limpando estado anterior, caches e notificações em troca de conta/logout.
  useEffect(() => {
    // Sessão ainda não hidratada não significa logout. Não apagar grant nem
    // transmitir logout para outras abas enquanto o SDK/cofre está carregando.
    if (loading) return;
    const uidAnterior = uidAnteriorRef.current;
    uidAnteriorRef.current = uid || null;
    const geracaoAtual = sincronizarSessaoItens(uid || null);
    reloadInFlight.current = null;
    isolarContaLocal(uid);
    definirContaAtivaOffline(uid).catch(() => {});
    const removerInscricoesRemotas = async (contaId: string, endpoints: string[]) => {
      if (!endpoints.length) return true;
      const { data } = await supabase.auth.getSession();
      const sAtual = data.session;
      // Só revoga remotamente se a sessão autenticada pertencer exatamente à conta titular (nunca com token de outra conta).
      if (!sAtual?.access_token || sAtual.user?.id !== contaId) return false;
      return revogarDispositivosNoServidor(endpoints, sAtual.access_token);
    };
    if (uidAnterior && uidAnterior !== (uid || null)) {
      // Opção A (1.6.3): na troca de conta, após invalidar geração/sessão da conta anterior,
      // remove apenas cópias de leitura comprovadamente recuperáveis de uidAnterior.
      (async () => {
        try {
          const [resCache, pendSettings] = await Promise.all([
            limparCacheRecuperavelConta(uidAnterior),
            temPendenciasTabela(uidAnterior, 'settings'),
          ]);
          limparStorageContaRecuperavel(uidAnterior, { temPendenciaSettings: pendSettings });
          void resCache;
        } catch { /* tolerante a erro de IDB/quota */ }
      })();
      desvincularNotificacoesDaConta(uidAnterior, {
        estaOffline,
        cancelarNotificacoesNativas: cancelarNotificacoesIOS,
        desinscreverWebPushLocal,
        fecharNotificacoesAbertas: fecharNotificacoesWebAbertas,
        limparDispositivoDesktop,
        removerInscricoesRemotas,
      }).then(() => {
        if (uid && obterUidSessaoItens() === uid) vincularContaNotificacoes(uid);
      }).catch(() => {});
    } else {
      vincularContaNotificacoes(uid || null);
    }
    if (uid && !estaOffline()) {
      processarDesvinculacoesPendentes(uid, removerInscricoesRemotas).catch(() => {});
    }
    setTasks([]);
    setXpEvents([]);
    setEvents([]);
    setGoogle(GOOGLE_INICIAL);
    setSettings(uid ? loadLocalSettings(uid) : DEFAULT_SETTINGS);
    setBadDayDate(uid ? lerItemConta('tempus.diaRuim', uid) : null);
    if (!uid) { setTasksLoaded(false); return; }
    setTasksLoaded(false);
    let ativo = true;
    // 1.7.3/1.7.4: integra verificação de compatibilidade entre versões, anti-downgrade,
    // disponibilidade do cofre nativo (iOS/Desktop) e auditoria local ao ciclo real da conta.
    (async () => {
      try {
        const statusCripto = await consultarStatusCriptoLocal();
        if (!ativo || obterUidSessaoItens() !== uid || obterGeracaoSessaoItens() !== geracaoAtual) return;
        let versaoShellAtual: string | null = null;
        if (statusCripto.plataforma === 'desktop') {
          const w = window as Window & { __TAURI__?: { core?: { invoke?: <T>(cmd: string) => Promise<T> } } };
          try {
            const info = await w.__TAURI__?.core?.invoke?.<{ atual?: string }>('info_atualizacao');
            if (info?.atual) versaoShellAtual = String(info.atual);
          } catch { /* ignora fora do shell Desktop */ }
        }
        const compat = avaliarCompatibilidadeVersaoNativa({
          uid,
          plataforma: statusCripto.plataforma,
          versaoShellAtual,
          shellSuportaOpcaoC: statusCripto.shellCompativelOpcaoC,
          cofreDisponivel: statusCripto.cofreDisponivel,
        });
        if (compat.avisoUsuario) {
          window.dispatchEvent(new CustomEvent('tempus-compat-alerta', { detail: compat }));
        }
        if (statusCripto.opcaoCAtiva) {
          const ch = await verificarChaveCriptoLocal(uid);
          if (ch && ch.estado === 'temporariamente_indisponivel') {
            window.dispatchEvent(new CustomEvent('tempus-recuperacao-alerta', {
              detail: { uidDono: uid, acao: 'aguardar_desbloqueio', podeApagarAutomaticamente: false, permitirFallbackTextoClaro: false },
            }));
          }
        }
        auditarCoberturaArmazenamentoLocal({ uidAtivo: uid, ambienteNativo: ehAmbienteNativo() });
      } catch { /* não bloqueia hidratação da conta */ }
    })();
    Promise.all([
      lerCache<Task[]>(`${uid}:tasks`),
      lerCache<XpEvent[]>(`${uid}:xp`),
      lerCache<GEvent[]>(`${uid}:events`),
    ]).then(([t, x, ev]) => {
      if (!ativo || obterUidSessaoItens() !== uid || obterGeracaoSessaoItens() !== geracaoAtual) return;
      if (t) { setTasks(t); setTasksLoaded(true); }
      if (x) setXpEvents(x);
      if (ev) setEvents(ev);
      if (estaOffline()) setTasksLoaded(true);
    });
    const pararAbas = iniciarSincronizacaoAbasConta(
      () => uid || null,
      {
        onLogoutOutraAba: () => {
          marcarGeracaoSessao(null);
          sincronizarSessaoItens(null);
          invalidarGeracaoSessaoItens();
          isolarContaLocal(null);
          definirContaAtivaOffline(null).catch(() => {});
          setSession(null);
          setTasks([]);
          setXpEvents([]);
          setEvents([]);
          setGoogle(GOOGLE_INICIAL);
          setSettings(DEFAULT_SETTINGS);
          setBadDayDate(null);
        },
        onTrocaContaOutraAba: () => {
          invalidarGeracaoSessaoItens();
          setTasks([]);
          setXpEvents([]);
          setEvents([]);
          setGoogle(GOOGLE_INICIAL);
          setSettings(DEFAULT_SETTINGS);
          setBadDayDate(null);
          supabase.auth.getSession().then(({ data }) => {
            setSession(data.session ?? null);
          }).catch(() => {});
        },
      },
    );
    return () => { ativo = false; pararAbas(); };
  }, [uid, loading]);

  const reload = useCallback(async () => {
    if (!uid) return;
    const geracao = obterGeracaoSessaoItens();
    const aindaValido = () => obterUidSessaoItens() === uid && obterGeracaoSessaoItens() === geracao;
    if (estaOffline()) {
      if (!aindaValido()) return;
      setDbOk(false);
      setRealtime('offline');
      setTasksLoaded(true);
      return;
    }
    if (reloadInFlight.current) return reloadInFlight.current;
    let p: Promise<void> | null = null;
    p = (async () => {
      try {
        // Sobe alterações feitas offline antes de ler do servidor, para nunca sobrescrever nada local.
        if (await temPendenciasTabela(uid)) {
          await sincronizarFila(uid);
        }
        if (!aindaValido()) return;
        const [pendTasks, pendXp, pendSettings] = await Promise.all([
          temPendenciasTabela(uid, 'tasks'),
          temPendenciasTabela(uid, 'xp_events'),
          temPendenciasTabela(uid, 'settings'),
        ]);
        const [t, x, s] = await Promise.all([
          supabase.from('tasks').select('*').eq('user_id', uid).order('created_at', { ascending: true }),
          supabase.from('xp_events').select('points, reason, created_at').eq('user_id', uid).order('created_at', { ascending: false }).limit(1000),
          supabase.from('settings').select('*').eq('user_id', uid).maybeSingle(),
        ]);
        if (!aindaValido()) return;
        setDbOk(!t.error);
        if (t.data && !pendTasks) {
          const lista = t.data as Task[];
          setTasks(lista);
          salvarCache(`${uid}:tasks`, lista, { sincronizadoComServidor: true, tabela: 'tasks' });
        }
        if (x.data && !pendXp) {
          const listaXp = x.data as XpEvent[];
          setXpEvents(listaXp);
          salvarCache(`${uid}:xp`, listaXp, { sincronizadoComServidor: true, tabela: 'xp_events' });
        }
        if (s.data && !pendSettings) {
          const merged = { ...DEFAULT_SETTINGS, ...(s.data as Partial<Settings>) };
          setSettings((prev) => (JSON.stringify(prev) === JSON.stringify(merged) ? prev : merged));
          salvarItemConta('tempus.settings', JSON.stringify(merged), uid);
          registrarSettingsSincronizadoNoServidor(uid, true);
        }
        lastReloadAt.current = Date.now();
      } catch {
        if (aindaValido()) setDbOk(false);
      } finally {
        if (aindaValido()) setTasksLoaded(true);
        if (reloadInFlight.current === p) reloadInFlight.current = null;
      }
    })();
    reloadInFlight.current = p;
    return p;
  }, [uid]);

  useEffect(() => {
    if (!uid) return;
    const geracao = obterGeracaoSessaoItens();
    reload();
    let timer: ReturnType<typeof setTimeout> | null = null;
    const agendarReload = (tabela: 'tasks' | 'xp_events' | 'settings', payload: unknown) => {
      if (estaOffline()) return;
      const idsLocais = tabela === 'tasks' ? new Set(tasksRef.current.map((t) => t.id)) : null;
      const v = validarEventoRealtimePorConta(payload as PayloadRealtimeLike, uid, geracao, {
        idsLocaisConhecidos: idsLocais,
      });
      if (!v.aceitar) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        if (obterUidSessaoItens() !== uid || obterGeracaoSessaoItens() !== geracao) return;
        reload();
      }, 450);
    };
    const ch = supabase
      .channel(`tempus-sync-${uid}-${geracao}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'tasks', filter: `user_id=eq.${uid}` }, (p) => agendarReload('tasks', p))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'xp_events', filter: `user_id=eq.${uid}` }, (p) => agendarReload('xp_events', p))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'settings', filter: `user_id=eq.${uid}` }, (p) => agendarReload('settings', p))
      .subscribe((st) => {
        if (obterUidSessaoItens() === uid && obterGeracaoSessaoItens() === geracao) {
          setRealtime(st === 'SUBSCRIBED' ? 'ativo' : st.toLowerCase());
        }
      });
    const onFocus = () => {
      if (estaOffline()) return;
      if (obterUidSessaoItens() !== uid || obterGeracaoSessaoItens() !== geracao) return;
      if (Date.now() - lastReloadAt.current < 15000) return;
      reload();
      reloadGoogle();
    };
    const onOnline = () => {
      if (obterUidSessaoItens() !== uid || obterGeracaoSessaoItens() !== geracao) return;
      reload();
      reloadGoogle();
    };
    window.addEventListener('focus', onFocus);
    window.addEventListener('online', onOnline);
    return () => {
      if (timer) clearTimeout(timer);
      supabase.removeChannel(ch);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('online', onOnline);
    };
  }, [uid, reload]);

  useEffect(() => {
    if (!uid || estaOffline()) return;
    registerDesktop().then(() => vigiarAvisosDesktop()).catch(() => {});
  }, [uid]);

  const reloadGoogle = useCallback(async () => {
    if (!uid) {
      setGoogle({ ...GOOGLE_INICIAL, status: 'desconectado', loading: false });
      return;
    }
    const geracao = obterGeracaoSessaoItens();
    const aindaValido = () => obterUidSessaoItens() === uid && obterGeracaoSessaoItens() === geracao;
    if (estaOffline()) {
      if (!aindaValido()) return;
      setGoogle((prev) => ({
        ...prev,
        status: 'erro',
        loading: false,
        error: 'Sem internet. Os eventos do Google não foram consultados.',
        needsReconnect: false,
      }));
      return;
    }
    setGoogle((prev) => ({ ...prev, status: prev.connected ? prev.status : 'carregando', loading: true, error: null }));
    try {
      const st = await obterStatusGoogle();
      if (!aindaValido()) return;
      if (!st.connected) {
        setEvents([]);
        salvarCache(`${uid}:events`, [], { sincronizadoComServidor: true, tabela: 'events' });
        setGoogle({ status: 'desconectado', connected: false, loading: false, email: null, calendarId: null, error: null, needsReconnect: false, syncedAt: null });
        return;
      }
      try {
        const ev = await listEvents(new Date(), 8, st.calendarId);
        if (!aindaValido()) return;
        setEvents(ev);
        salvarCache(`${uid}:events`, ev, { sincronizadoComServidor: true, tabela: 'events' });
        setGoogle({ status: 'conectado', connected: true, loading: false, email: st.email, calendarId: st.calendarId, error: null, needsReconnect: false, syncedAt: Date.now() });
      } catch (e) {
        if (!aindaValido()) return;
        const c = classificarErroGoogle((e as Error).message);
        setGoogle({ status: c.status, connected: true, loading: false, email: st.email, calendarId: st.calendarId, error: c.error, needsReconnect: c.needsReconnect, syncedAt: null });
      }
    } catch (e) {
      if (!aindaValido()) return;
      const msg = (e as Error)?.message || '';
      if (/desativad|bloquead|pendente|permiss/i.test(msg)) {
        setEvents([]);
        salvarCache(`${uid}:events`, [], { sincronizadoComServidor: true, tabela: 'events' });
        setGoogle({ status: 'desconectado', connected: false, loading: false, email: null, calendarId: null, error: null, needsReconnect: false, syncedAt: null });
        return;
      }
      setGoogle((prev) => ({ ...prev, status: 'erro', loading: false, error: 'Não foi possível consultar o Google Agenda agora.', needsReconnect: false }));
    }
  }, [uid]);

  useEffect(() => {
    if (!uid) return;
    reloadGoogle();
    const on = () => reloadGoogle();
    window.addEventListener('tempus-google', on);
    const id = setInterval(reloadGoogle, 5 * 60000);
    return () => { window.removeEventListener('tempus-google', on); clearInterval(id); };
  }, [uid, reloadGoogle]);

  // Trata retorno do fluxo OAuth em modo redirecionamento (iOS, Android, PWA standalone ou popup bloqueado).
  useEffect(() => {
    if (!uid || !window.location.search.includes('google=')) return;
    const params = new URLSearchParams(window.location.search);
    const statusRetorno = params.get('google');
    const destinoHash = lerHashRetornoGoogle();
    window.history.replaceState(null, '', `/${destinoHash}`);
    const avisar = (text: string) => window.dispatchEvent(new CustomEvent('tempus-toast', { detail: { text } }));
    if (statusRetorno === 'ok' || statusRetorno === '1') {
      reloadGoogle().then(() => avisar('Google Agenda conectado!'));
    } else if (statusRetorno === 'cancelado') {
      avisar('Conexão com o Google Agenda cancelada.');
    } else if (statusRetorno === 'escopo_parcial') {
      avisar('Faltou autorizar todas as permissões do Google Agenda. Conecte novamente e confirme os 3 acessos.');
    } else if (statusRetorno === 'sem_refresh') {
      avisar('O Google não liberou uma nova permissão permanente. Tente reconectar e confirme o acesso.');
    } else if (statusRetorno === 'bloqueado') {
      avisar('Integração com Google Agenda indisponível para esta conta.');
    } else {
      avisar('Não foi possível concluir a conexão com o Google Agenda. Tente novamente.');
    }
  }, [uid, reloadGoogle]);

  // Puxar para atualizar: sobe o que estava na fila e lê tudo de novo (tarefas, XP, ajustes, Google e itens das ferramentas).
  const recarregar = useCallback(async () => {
    if (uid && !estaOffline()) await sincronizarFila(uid);
    window.dispatchEvent(new Event('tempus-recarregar'));
    await Promise.all([reload(), reloadGoogle()]);
  }, [uid, reload, reloadGoogle]);

  const disconnectGoogle = useCallback(async () => {
    try {
      await desconectarGoogle();
    } finally {
      setEvents([]);
      if (uid) salvarCache(`${uid}:events`, [], { sincronizadoComServidor: true, tabela: 'events' });
      setGoogle({ status: 'desconectado', connected: false, loading: false, email: null, calendarId: null, error: null, needsReconnect: false, needsCalendarConfirm: false, syncedAt: null });
    }
  }, [uid]);

  const confirmarNovaAgendaGoogle = useCallback(async () => {
    const res = await vincularNovaAgendaDito();
    setGoogle((g) => ({
      ...g,
      calendarId: res.calendarId || g.calendarId,
      error: null,
      needsCalendarConfirm: false,
      needsReconnect: false,
      status: 'conectado',
    }));
    await reloadGoogle();
  }, [reloadGoogle]);

  // Leva tarefas com horário ou compromissos de dia inteiro/vários dias para a agenda "Dito" no Google.
  const pushToGoogle = useCallback(async (t: Task, deleted = false) => {
    if (!google.connected || estaOffline()) return;
    const sincronizavel = Boolean(t.due_date && (t.due_time || t.all_day || t.end_date));
    if (!sincronizavel && !t.gcal_event_id) return;
    try {
      const id = await syncTask(t, deleted);
      if (!deleted && id !== (t.gcal_event_id || null)) {
        setTasks((ts) => {
          const next = ts.map((x) => (x.id === t.id ? { ...x, gcal_event_id: id } : x));
          if (uid) salvarCache(`${uid}:tasks`, next, { sincronizadoComServidor: false, tabela: 'tasks' });
          return next;
        });
        await supabase.from('tasks').update({ gcal_event_id: id }).eq('id', t.id);
      }
    } catch (e) {
      const err = e as ErroGoogleBackend;
      setGoogle((g) => ({
        ...g,
        error: err.message,
        needsReconnect: Boolean(err.needsReconnect || g.needsReconnect),
        needsCalendarConfirm: Boolean(err.needsCalendarConfirm),
      }));
    }
  }, [google.connected, uid]);

  // Quando alterações offline sobem para o Supabase, sincroniza também com o Google Agenda.
  useEffect(() => {
    if (!google.connected) return;
    const onSync = (ev: Event) => {
      const detail = (ev as CustomEvent<{ tasksAfetadas?: string[] }>).detail;
      const ids = detail?.tasksAfetadas || [];
      for (const id of ids) {
        const t = tasksRef.current.find((x) => x.id === id);
        if (t && (t.due_time || t.all_day || t.end_date || t.gcal_event_id)) pushToGoogle(t);
      }
    };
    window.addEventListener('tempus-sincronizado', onSync);
    return () => window.removeEventListener('tempus-sincronizado', onSync);
  }, [google.connected, pushToGoogle]);

  // Tarefas criadas pelas IAs (no servidor) também vão para o Google Agenda.
  const iaSynced = useRef(new Set<string>());
  useEffect(() => {
    if (!google.connected || estaOffline()) return;
    for (const t of tasks) {
      const elegivel = Boolean(t.due_date && (t.due_time || t.all_day || t.end_date));
      if (t.source !== 'ia' || !elegivel || t.gcal_event_id || t.done_at || iaSynced.current.has(t.id)) continue;
      iaSynced.current.add(t.id);
      supabase.from('tasks').select('gcal_event_id').eq('id', t.id).maybeSingle().then(({ data }) => { if (!data?.gcal_event_id) pushToGoogle(t); });
    }
  }, [tasks, google.connected, pushToGoogle]);

  const setTasksComCache = useCallback((fn: (prev: Task[]) => Task[]) => {
    setTasks((prev) => {
      const next = fn(prev);
      if (uid) salvarCache(`${uid}:tasks`, next, { sincronizadoComServidor: false, tabela: 'tasks' });
      return next;
    });
  }, [uid]);

  const saveSettings = useCallback(async (patch: Partial<Settings>) => {
    const next = { ...settings, ...patch };
    setSettings(next);
    if (uid) {
      salvarItemConta('tempus.settings', JSON.stringify(next), uid);
      registrarSettingsSincronizadoNoServidor(uid, false);
    }
    if (!uid) return;
    const payload = { user_id: uid, ...next, updated_at: new Date().toISOString() };
    if (estaOffline()) {
      await enfileirar({ uid, tabela: 'settings', op: 'upsert', dados: payload });
      return;
    }
    try {
      const { error } = await supabase.from('settings').upsert(payload);
      if (!error) {
        registrarSettingsSincronizadoNoServidor(uid, true);
      } else if (ehErroRede(error)) {
        await enfileirar({ uid, tabela: 'settings', op: 'upsert', dados: payload });
      }
    } catch (e) {
      if (ehErroRede(e)) await enfileirar({ uid, tabela: 'settings', op: 'upsert', dados: payload });
    }
  }, [settings, uid]);

  const addXp = useCallback(async (points: number, reason: string) => {
    const now = new Date().toISOString();
    const id = gerarUuid();
    setXpEvents((e) => {
      const antes = e.reduce((a, x) => a + x.points, 0);
      const de = levelInfo(antes).level; const para = levelInfo(antes + points).level;
      // Festa de novo nível: só quando sobe por uma ação agora, e uma vez por nível.
      if (points > 0 && para > de && uid && para > Number(lerItemConta('tempus.nivelFesta', uid) || 0)) {
        salvarItemConta('tempus.nivelFesta', String(para), uid);
        setTimeout(() => window.dispatchEvent(new CustomEvent('tempus-nivel', { detail: { de, para } })), 700);
      }
      const next = [{ points, reason, created_at: now }, ...e];
      if (uid) salvarCache(`${uid}:xp`, next, { sincronizadoComServidor: false, tabela: 'xp_events' });
      return next;
    });
    if (!uid) return;
    const payload = { id, user_id: uid, points, reason, created_at: now };
    if (estaOffline()) {
      await enfileirar({ uid, tabela: 'xp_events', op: 'insert', rowId: id, dados: payload });
      return;
    }
    try {
      const { error } = await supabase.from('xp_events').insert(payload);
      if (error && ehErroRede(error)) await enfileirar({ uid, tabela: 'xp_events', op: 'insert', rowId: id, dados: payload });
    } catch (e) {
      if (ehErroRede(e)) await enfileirar({ uid, tabela: 'xp_events', op: 'insert', rowId: id, dados: payload });
    }
  }, [uid]);

  const inserirTarefaComOffline = useCallback(async (rowParcial: Partial<Task> & { title: string }): Promise<Task> => {
    const id = gerarUuid();
    const now = new Date().toISOString();
    const endLimpo = rowParcial.end_date && rowParcial.due_date && rowParcial.end_date > rowParcial.due_date
      ? rowParcial.end_date
      : null;
    const allDayLimpo = Boolean(rowParcial.all_day || (endLimpo && !rowParcial.due_time));
    const local: Task = {
      id,
      title: rowParcial.title,
      notes: rowParcial.notes ?? null,
      first_step: rowParcial.first_step ?? null,
      list: rowParcial.list || 'Geral',
      due_date: rowParcial.due_date ?? null,
      end_date: endLimpo,
      all_day: allDayLimpo,
      due_time: allDayLimpo ? null : (rowParcial.due_time ?? null),
      minutes: allDayLimpo ? null : (rowParcial.minutes ?? null),
      essential: Boolean(rowParcial.essential),
      planned: rowParcial.planned ?? true,
      postponed: rowParcial.postponed ?? 0,
      done_at: rowParcial.done_at ?? null,
      created_at: now,
      gcal_event_id: rowParcial.gcal_event_id ?? null,
      source: rowParcial.source || 'app',
      repeat: endLimpo ? null : (rowParcial.repeat ?? null),
      status: rowParcial.status ?? null,
      status_at: rowParcial.status_at ?? null,
      subtasks: rowParcial.subtasks ?? [],
      tags: rowParcial.tags ?? [],
      priority: rowParcial.priority || (rowParcial.essential ? 'essencial' : 'normal'),
      kind: rowParcial.kind || 'tarefa',
    };
    const dbRow: Record<string, unknown> = { id, ...rowParcial };
    if (endLimpo) dbRow.end_date = endLimpo; else delete dbRow.end_date;
    if (allDayLimpo) { dbRow.all_day = true; dbRow.due_time = null; dbRow.minutes = null; } else if (rowParcial.all_day === undefined) delete dbRow.all_day;
    if (uid) dbRow.user_id = uid;

    setTasksComCache((ts) => [...ts, local]);

    if (estaOffline()) {
      if (uid) await enfileirar({ uid, tabela: 'tasks', op: 'insert', rowId: id, dados: dbRow });
      return local;
    }
    try {
      let { data, error } = await supabase.from('tasks').insert(dbRow).select().single();
      if (error && /(end_date|all_day)/i.test(error.message || '')) {
        const fallbackRow = { ...dbRow };
        delete fallbackRow.end_date;
        delete fallbackRow.all_day;
        const retry = await supabase.from('tasks').insert(fallbackRow).select().single();
        data = retry.data;
        error = retry.error;
      }
      if (error) {
        if (ehErroRede(error) && uid) {
          await enfileirar({ uid, tabela: 'tasks', op: 'insert', rowId: id, dados: dbRow });
          return local;
        }
        setTasksComCache((ts) => ts.filter((x) => x.id !== id));
        throw new Error(error.message);
      }
      const salvo = ({ ...local, ...(data as Task) }) as Task;
      setTasksComCache((ts) => ts.map((x) => (x.id === id ? salvo : x)));
      return salvo;
    } catch (e) {
      if (ehErroRede(e) && uid) {
        await enfileirar({ uid, tabela: 'tasks', op: 'insert', rowId: id, dados: dbRow });
        return local;
      }
      setTasksComCache((ts) => ts.filter((x) => x.id !== id));
      throw e;
    }
  }, [uid, setTasksComCache]);

  const addTask = useCallback(async (text: string, extra: Partial<Task> = {}) => {
    const p = parseTask(text);
    const row: Partial<Task> & { title: string } = {
      title: p.title,
      due_date: p.due_date,
      end_date: p.end_date,
      all_day: p.all_day,
      due_time: p.due_time,
      minutes: p.minutes,
      ...(p.kind ? { kind: p.kind } : {}),
      ...extra,
    };
    const salvo = await inserirTarefaComOffline(row);
    pushToGoogle(salvo);
  }, [inserirTarefaComOffline, pushToGoogle]);

  const updateTask = useCallback(async (id: string, patch: Partial<Task>) => {
    if (patch.priority) patch = { ...patch, essential: patch.priority === 'essencial' };
    if (patch.all_day) patch = { ...patch, due_time: null, minutes: null };
    const old = tasksRef.current.find((t) => t.id === id);
    setTasksComCache((ts) => ts.map((t) => (t.id === id ? { ...t, ...patch } : t)));
    if (estaOffline()) {
      if (uid) await enfileirar({ uid, tabela: 'tasks', op: 'update', rowId: id, dados: patch as Record<string, unknown> });
      return;
    }
    try {
      let { error } = await supabase.from('tasks').update(patch).eq('id', id);
      if (error && /(end_date|all_day)/i.test(error.message || '')) {
        const fallbackPatch = { ...patch } as Record<string, unknown>;
        delete fallbackPatch.end_date;
        delete fallbackPatch.all_day;
        const retry = await supabase.from('tasks').update(fallbackPatch).eq('id', id);
        error = retry.error;
      }
      if (error) {
        if (ehErroRede(error) && uid) {
          await enfileirar({ uid, tabela: 'tasks', op: 'update', rowId: id, dados: patch as Record<string, unknown> });
          return;
        }
        throw new Error(error.message);
      }
      if (old) pushToGoogle({ ...old, ...patch });
    } catch (e) {
      if (ehErroRede(e) && uid) {
        await enfileirar({ uid, tabela: 'tasks', op: 'update', rowId: id, dados: patch as Record<string, unknown> });
        return;
      }
      throw e;
    }
  }, [uid, setTasksComCache, pushToGoogle]);

  const completeTask = useCallback(async (t: Task) => {
    const chata = (t.tags || []).includes('chata');
    const points = 10 + (t.postponed > 0 ? 5 : 0) + (t.minutes && t.minutes >= 30 ? 5 : 0) + (chata ? 15 : 0);
    await updateTask(t.id, { done_at: new Date().toISOString() });
    registrarTempo(t).catch(() => {});
    const ult = tasksRef.current.filter((x) => x.done_at && x.id !== t.id).map((x) => x.done_at as string).sort().pop();
    if (ult && Date.now() - new Date(ult).getTime() >= 3 * 864e5) setTimeout(() => window.dispatchEvent(new CustomEvent('tempus-toast', { detail: { text: '🌱 Que bom te ver de volta! Mais um recomeço.' } })), 3200);
    // Tarefas que se repetem: já cria a próxima (também funciona offline).
    if (t.repeat) {
      const base = t.due_date ? new Date(`${t.due_date}T12:00:00`) : new Date();
      const d = new Date(Math.max(base.getTime(), Date.now()));
      do { d.setDate(d.getDate() + (t.repeat === 'semanal' ? 7 : 1)); } while (t.repeat === 'dias_uteis' && (d.getDay() === 0 || d.getDay() === 6));
      const next = ymd(d);
      await inserirTarefaComOffline({
        title: t.title, notes: t.notes, first_step: t.first_step, list: t.list, due_date: next, due_time: t.due_time,
        minutes: t.minutes, essential: t.essential, repeat: t.repeat, source: t.source || 'app', tags: t.tags || [],
        priority: t.priority || 'normal', kind: t.kind || 'tarefa', subtasks: (t.subtasks || []).map((x) => ({ t: x.t, done: false })),
      });
    }
    await addXp(points, chata ? 'Tesouro: tarefa chata vencida' : t.postponed > 0 ? 'Tarefa que vinha adiando' : 'Tarefa feita');
    // Bônus por entregar antes do prazo (proporcional à antecedência, com teto por dia).
    const hoje = new Date().toDateString();
    const ganhoHoje = xpEvents.filter((e) => e.reason === MOTIVO_ANTES && new Date(e.created_at).toDateString() === hoje).reduce((a, e) => a + e.points, 0);
    const b = bonusAntes(t, ganhoHoje);
    if (b.pontos > 0) {
      marcarGanho(t.id);
      await addXp(b.pontos, MOTIVO_ANTES);
      window.dispatchEvent(new CustomEvent('tempus-antes', { detail: { pontos: b.pontos, antes: b.antes } }));
    }
    setCelebrate((c) => c + 1);
    return points + b.pontos;
  }, [updateTask, inserirTarefaComOffline, addXp, xpEvents]);

  const reopenTask = useCallback(async (t: Task) => { await updateTask(t.id, { done_at: null }); }, [updateTask]);

  const deleteTask = useCallback(async (id: string) => {
    const old = tasksRef.current.find((t) => t.id === id);
    setTasksComCache((ts) => ts.filter((t) => t.id !== id));
    if (estaOffline()) {
      if (uid) await enfileirar({ uid, tabela: 'tasks', op: 'delete', rowId: id });
      return;
    }
    try {
      const { error } = await supabase.from('tasks').delete().eq('id', id);
      if (error && ehErroRede(error) && uid) {
        await enfileirar({ uid, tabela: 'tasks', op: 'delete', rowId: id });
        return;
      }
      if (old) pushToGoogle(old, true);
    } catch (e) {
      if (ehErroRede(e) && uid) await enfileirar({ uid, tabela: 'tasks', op: 'delete', rowId: id });
    }
  }, [uid, setTasksComCache, pushToGoogle]);

  // Arquivar / Não farei: sai das listas e do Google Agenda, sem apagar. null devolve.
  const setStatus = useCallback(async (t: Task, status: Task['status']) => {
    const patch: Partial<Task> = { status: status || null, status_at: status ? new Date().toISOString() : null };
    setTasksComCache((ts) => ts.map((x) => (x.id === t.id ? { ...x, ...patch } : x)));
    if (estaOffline()) {
      if (uid) await enfileirar({ uid, tabela: 'tasks', op: 'update', rowId: t.id, dados: patch as Record<string, unknown> });
      return;
    }
    try {
      const { error } = await supabase.from('tasks').update(patch).eq('id', t.id);
      if (error && ehErroRede(error) && uid) {
        await enfileirar({ uid, tabela: 'tasks', op: 'update', rowId: t.id, dados: patch as Record<string, unknown> });
        return;
      }
      if (status) {
        if (t.gcal_event_id) {
          await pushToGoogle(t, true);
          setTasksComCache((ts) => ts.map((x) => (x.id === t.id ? { ...x, gcal_event_id: null } : x)));
          await supabase.from('tasks').update({ gcal_event_id: null }).eq('id', t.id);
        }
      } else pushToGoogle({ ...t, ...patch, gcal_event_id: null });
    } catch (e) {
      if (ehErroRede(e) && uid) await enfileirar({ uid, tabela: 'tasks', op: 'update', rowId: t.id, dados: patch as Record<string, unknown> });
    }
  }, [uid, setTasksComCache, pushToGoogle]);

  const postpone = useCallback(async (t: Task, date: string) => {
    await updateTask(t.id, { due_date: date, postponed: (t.postponed || 0) + 1 });
  }, [updateTask]);

  const logUnplanned = useCallback(async (title: string) => {
    const now = new Date().toISOString();
    await inserirTarefaComOffline({ title, planned: false, due_date: today(), done_at: now });
    await addXp(5, 'Fiz algo fora do plano');
    setCelebrate((c) => c + 1);
  }, [inserirTarefaComOffline, addXp]);

  const badDay = badDayDate === today();
  const setBadDay = useCallback((on: boolean) => {
    const v = on ? today() : null;
    setBadDayDate(v);
    if (!uid) return;
    if (v) salvarItemConta('tempus.diaRuim', v, uid); else removerItemConta('tempus.diaRuim', uid);
  }, [uid]);

  const name = (session?.user.user_metadata?.name as string | undefined) || '';
  const setName = useCallback(async (n: string) => { await supabase.auth.updateUser({ data: { name: n.trim() } }); }, []);

  const xp = useMemo(() => xpEvents.reduce((a, e) => a + e.points, 0), [xpEvents]);

  const concluirRecuperacaoSenha = useCallback(() => {
    setRecuperandoSenha(false);
    setErroRecuperacao(null);
    limparParametrosAuthUrl(false);
  }, []);

  const sairDaConta = useCallback(async (): Promise<ResultadoLogoutExplicito> => {
    const uidAtual = session?.user?.id ?? uidAnteriorRef.current ?? null;
    const tokenAtual = session?.access_token || '';
    return executarLogoutExplicito({
      uid: uidAtual,
      estaOffline,
      contarPendencias: contarPendenciasConta,
      desvincularNotificacoes: (contaId) => desvincularNotificacoesDaConta(contaId, {
        estaOffline,
        cancelarNotificacoesNativas: cancelarNotificacoesIOS,
        desinscreverWebPushLocal,
        fecharNotificacoesAbertas: fecharNotificacoesWebAbertas,
        limparDispositivoDesktop,
        removerInscricoesRemotas: async (cId, endpoints) => {
          if (!endpoints.length || !tokenAtual || cId !== uidAtual) return false;
          return revogarDispositivosNoServidor(endpoints, tokenAtual);
        },
      }),
      signOutRemoto: () => supabase.auth.signOut(),
      limparTokensClienteLocal: async () => {
        await supabase.auth.signOut({ scope: 'local' });
      },
      marcarGeracaoSessao,
      sincronizarSessaoItens,
      invalidarGeracaoSessaoItens,
      limparSessaoOffline: () => salvarSessaoOffline(null),
      limparGrantOffline,
      limparSessaoNativa: async () => {
        await saveDesktopSession(null);
      },
      isolarContaLocal,
      definirContaAtivaOffline,
      limparDadosRecuperaveis: async (contaId): Promise<ResultadoLimpezaRecuperavel> => {
        const [resCache, pendSettings, totalPend] = await Promise.all([
          limparCacheRecuperavelConta(contaId),
          temPendenciasTabela(contaId, 'settings'),
          contarPendenciasConta(contaId),
        ]);
        const resSt = limparStorageContaRecuperavel(contaId, { temPendenciaSettings: pendSettings });
        return {
          ok: !resCache.falhaParcial && !resSt.erro,
          uid: contaId,
          cacheRemovido: resCache.removidas,
          cachePreservado: resCache.preservadas,
          storageRemovido: resSt.removidas.length,
          storagePreservado: resSt.preservadas.length,
          pendenciasPreservadas: totalPend,
          falhaParcial: resCache.falhaParcial || resSt.erro,
        };
      },
      limparEstadoMemoriaUI: () => {
        reloadInFlight.current = null;
        uidAnteriorRef.current = null;
        setRecuperandoSenha(false);
        setSession(null);
        setTasks([]);
        setTasksLoaded(false);
        setXpEvents([]);
        setEvents([]);
        setGoogle(GOOGLE_INICIAL);
        setSettings(DEFAULT_SETTINGS);
        setBadDayDate(null);
      },
    });
  }, [session]);

  const value: Ctx = {
    session, loading, erroInicializacao, reautenticarAbertura, avisoSessaoNativa, tasksLoaded, tasks, xp, xpEvents, settings, badDay, setBadDay, saveSettings, addTask, updateTask,
    completeTask, reopenTask, deleteTask, setStatus, postpone, logUnplanned, addXp, celebrate,
    name, setName, google, events, reloadGoogle, recarregar, disconnectGoogle, confirmarNovaAgendaGoogle, dbOk, realtime,
    recuperandoSenha, erroRecuperacao, concluirRecuperacaoSenha, sairDaConta,
  };
  return <TempusCtx.Provider value={value}>{children}</TempusCtx.Provider>;
}

export function useTempus(): Ctx {
  const c = useContext(TempusCtx);
  if (!c) throw new Error('useTempus fora do TempusProvider');
  return c;
}

// Seleções usadas pelas telas.
export function rank(t: Task) { const p = t.priority || (t.essential ? 'essencial' : 'normal'); return ['essencial', 'importante', 'normal', 'pode_esperar'].indexOf(p); }
export function openTasks(tasks: Task[]) { return tasks.filter((t) => !t.done_at && !t.status && t.kind !== 'nota'); }
export function notesOf(tasks: Task[]) { return tasks.filter((t) => t.kind === 'nota' && !t.status).sort((a, b) => b.created_at.localeCompare(a.created_at)); }
export function setAsideTasks(tasks: Task[]) { return tasks.filter((t) => t.status).sort((a, b) => (b.status_at || '').localeCompare(a.status_at || '')); }

export function tarefaNoDia(t: Pick<Task, 'due_date' | 'end_date'>, d: string): boolean {
  if (!t.due_date) return false;
  const fim = t.end_date && t.end_date >= t.due_date ? t.end_date : t.due_date;
  return d >= t.due_date && d <= fim;
}

export function eventoGoogleNoDia(e: Pick<GEvent, 'date' | 'endDate'>, d: string): boolean {
  if (!e.date) return false;
  const fim = e.endDate && e.endDate >= e.date ? e.endDate : e.date;
  return d >= e.date && d <= fim;
}

export function contarDiasPeriodo(inicio?: string | null, fim?: string | null): number {
  if (!inicio) return 0;
  const fimEfetivo = fim && fim >= inicio ? fim : inicio;
  const [y1, m1, d1] = inicio.split('-').map(Number);
  const [y2, m2, d2] = fimEfetivo.split('-').map(Number);
  const a = Date.UTC(y1, m1 - 1, d1);
  const b = Date.UTC(y2, m2 - 1, d2);
  return Math.max(1, Math.round((b - a) / 86400000) + 1);
}

export function conflitosDoPeriodo(
  tasks: Task[],
  events: GEvent[],
  inicio: string,
  fim?: string | null,
  ignorarId?: string,
): { titulo: string; data: string; origem: 'dito' | 'google' }[] {
  if (!inicio) return [];
  const fimEfetivo = fim && fim >= inicio ? fim : inicio;
  const res: { titulo: string; data: string; origem: 'dito' | 'google' }[] = [];
  for (const t of openTasks(tasks)) {
    if (ignorarId && t.id === ignorarId) continue;
    if (!t.due_date) continue;
    const tFim = t.end_date && t.end_date >= t.due_date ? t.end_date : t.due_date;
    if (t.due_date <= fimEfetivo && tFim >= inicio) {
      res.push({ titulo: t.title, data: t.due_date, origem: 'dito' });
    }
  }
  for (const e of events) {
    if (!e.date) continue;
    const eFim = e.endDate && e.endDate >= e.date ? e.endDate : e.date;
    if (e.date <= fimEfetivo && eFim >= inicio) {
      res.push({ titulo: e.title, data: e.date, origem: 'google' });
    }
  }
  return res;
}

export function todayTasks(tasks: Task[], badDay: boolean): Task[] {
  const d = today();
  let list = openTasks(tasks).filter((t) => tarefaNoDia(t, d));
  list.sort((a, b) => rank(a) - rank(b) || (a.due_time || '99').localeCompare(b.due_time || '99'));
  if (badDay) {
    const ess = list.filter((t) => t.essential);
    list = ess.length ? ess : list.slice(0, 1);
  }
  return list;
}

export function lateTasks(tasks: Task[]) {
  const d = today();
  return openTasks(tasks).filter((t) => {
    if (!t.due_date) return false;
    const fim = t.end_date && t.end_date >= t.due_date ? t.end_date : t.due_date;
    return fim < d;
  });
}

export function inboxTasks(tasks: Task[]) { return openTasks(tasks).filter((t) => !t.due_date); }

export function doneToday(tasks: Task[], d: string = today()) {
  return tasks.filter((t) => t.done_at && ymd(new Date(t.done_at)) === d);
}

export function levelInfo(xp: number) {
  // Cada nível pede um pouco mais: 100, 150, 200...
  let level = 1; let need = 100; let rest = xp;
  while (rest >= need) { rest -= need; level += 1; need += 50; }
  return { level, inLevel: rest, need };
}

export function streak(tasks: Task[]): number {
  const days = new Set(tasks.filter((t) => t.done_at).map((t) => new Date(t.done_at as string).toDateString()));
  let n = 0;
  const d = new Date();
  if (!days.has(d.toDateString())) d.setDate(d.getDate() - 1);
  while (days.has(d.toDateString())) { n += 1; d.setDate(d.getDate() - 1); }
  return n;
}
