import { createContext, useRef, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from './supabase';
import { loadDesktopSession, saveDesktopSession, registerDesktop, vigiarAvisosDesktop } from './desktop';
import { applyTheme, type Mode, type ThemeId } from './themes';
import { today, ymd } from './dates';
import { bonusAntes, marcarGanho, MOTIVO_ANTES } from './bonusAntes';
import { parseTask } from './parse';
import { listEvents, syncTask, type GEvent } from './google';
import { GOOGLE_INICIAL, classificarErroGoogle, type GoogleState } from './agendaEstado';
import { registrarTempo } from './estimativa';
import {
  ehErroRede, enfileirar, estaOffline, gerarUuid, iniciarMonitorOffline,
  lerCache, lerSessaoOffline, salvarCache, salvarSessaoOffline, sincronizarFila, temPendenciasTabela,
} from './offline';

export type Task = {
  id: string;
  title: string;
  notes: string | null;
  first_step: string | null;
  list: string;
  due_date: string | null;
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
  dbOk: boolean | null;
  realtime: string;
};

const TempusCtx = createContext<Ctx | null>(null);

function loadLocalSettings(): Settings {
  try { return { ...DEFAULT_SETTINGS, ...JSON.parse(localStorage.getItem('tempus.settings') || '{}') }; }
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
  const [tasksLoaded, setTasksLoaded] = useState(false);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [xpEvents, setXpEvents] = useState<XpEvent[]>([]);
  const [settings, setSettings] = useState<Settings>(loadLocalSettings);
  const [badDayDate, setBadDayDate] = useState<string | null>(() => localStorage.getItem('tempus.diaRuim'));
  const [celebrate, setCelebrate] = useState(0);
  const [google, setGoogle] = useState<GoogleState>(GOOGLE_INICIAL);
  const [events, setEvents] = useState<GEvent[]>([]);
  const [dbOk, setDbOk] = useState<boolean | null>(null);
  const [realtime, setRealtime] = useState('conectando');

  useEffect(() => { applyTheme(settings.theme, effectiveMode(settings)); }, [settings]);
  useEffect(() => {
    const id = setInterval(() => applyTheme(settings.theme, effectiveMode(settings)), 5 * 60000);
    return () => clearInterval(id);
  }, [settings]);

  useEffect(() => {
    iniciarMonitorOffline();
    supabase.auth.getSession().then(async ({ data }) => {
      let s = data.session;
      if (!s && !estaOffline()) {
        const saved = await loadDesktopSession();
        if (saved) {
          try {
            const r = await supabase.auth.setSession(saved);
            s = r.data.session;
          } catch { /* sem rede */ }
        }
      }
      if (!s) {
        // Sem internet (ou refresh falhou): mantém a última sessão válida para o app abrir offline.
        const offline = lerSessaoOffline();
        if (offline && estaOffline()) s = offline;
      } else {
        salvarSessaoOffline(s);
      }
      setSession(s); setLoading(false);
    }).catch(() => {
      const offline = lerSessaoOffline();
      setSession(offline);
      setLoading(false);
    });
    const { data } = supabase.auth.onAuthStateChange((e, s) => {
      if (s) {
        setSession(s);
        salvarSessaoOffline(s);
        saveDesktopSession(s);
      } else if (e === 'SIGNED_OUT') {
        // Se foi queda de rede sem logout intencional, não joga para a tela de login offline.
        if (!estaOffline()) {
          setSession(null);
          salvarSessaoOffline(null);
          saveDesktopSession(null);
        }
      }
      if (s?.provider_refresh_token) {
        const gid = s.user.identities?.find((i) => i.provider === 'google');
        const email = (gid?.identity_data?.email as string | undefined) || null;
        setTimeout(() => {
          supabase.from('google_tokens').upsert({ user_id: s.user.id, refresh_token: s.provider_refresh_token, email, updated_at: new Date().toISOString() })
            .then(({ error }) => {
              if (error) console.error('google_tokens', error);
              window.dispatchEvent(new Event('tempus-google'));
              if (window.location.search.includes('google=1')) { window.history.replaceState(null, '', '/'); window.location.hash = 'ajustes'; }
            });
        }, 0);
      }
    });
    return () => data.subscription.unsubscribe();
  }, []);

  const uid = session?.user.id;
  const reloadInFlight = useRef<Promise<void> | null>(null);
  const lastReloadAt = useRef(0);
  const tasksRef = useRef<Task[]>([]);
  tasksRef.current = tasks;

  // Hidrata tarefas, XP e compromissos do cache local assim que o usuário entra (instantâneo e 100% offline).
  useEffect(() => {
    if (!uid) { setTasksLoaded(false); return; }
    setTasksLoaded(false);
    let ativo = true;
    Promise.all([
      lerCache<Task[]>(`${uid}:tasks`),
      lerCache<XpEvent[]>(`${uid}:xp`),
      lerCache<GEvent[]>(`${uid}:events`),
    ]).then(([t, x, ev]) => {
      if (!ativo) return;
      if (t) { setTasks((prev) => (prev.length ? prev : t)); setTasksLoaded(true); }
      if (x) setXpEvents((prev) => (prev.length ? prev : x));
      if (ev) setEvents((prev) => (prev.length ? prev : ev));
      if (estaOffline()) setTasksLoaded(true);
    });
    return () => { ativo = false; };
  }, [uid]);

  const reload = useCallback(async () => {
    if (!uid) return;
    if (estaOffline()) {
      setDbOk(false);
      setRealtime('offline');
      setTasksLoaded(true);
      return;
    }
    if (reloadInFlight.current) return reloadInFlight.current;
    const p = (async () => {
      try {
        // Sobe alterações feitas offline antes de ler do servidor, para nunca sobrescrever nada local.
        if (await temPendenciasTabela(uid)) {
          await sincronizarFila(uid);
        }
        const [pendTasks, pendXp, pendSettings] = await Promise.all([
          temPendenciasTabela(uid, 'tasks'),
          temPendenciasTabela(uid, 'xp_events'),
          temPendenciasTabela(uid, 'settings'),
        ]);
        const [t, x, s] = await Promise.all([
          supabase.from('tasks').select('*').order('created_at', { ascending: true }),
          supabase.from('xp_events').select('points, reason, created_at').order('created_at', { ascending: false }).limit(1000),
          supabase.from('settings').select('*').maybeSingle(),
        ]);
        setDbOk(!t.error);
        if (t.data && !pendTasks) {
          const lista = t.data as Task[];
          setTasks(lista);
          salvarCache(`${uid}:tasks`, lista);
        }
        if (x.data && !pendXp) {
          const listaXp = x.data as XpEvent[];
          setXpEvents(listaXp);
          salvarCache(`${uid}:xp`, listaXp);
        }
        if (s.data && !pendSettings) {
          const merged = { ...DEFAULT_SETTINGS, ...(s.data as Partial<Settings>) };
          setSettings((prev) => (JSON.stringify(prev) === JSON.stringify(merged) ? prev : merged));
          localStorage.setItem('tempus.settings', JSON.stringify(merged));
        }
        lastReloadAt.current = Date.now();
      } catch {
        setDbOk(false);
      } finally {
        setTasksLoaded(true);
        reloadInFlight.current = null;
      }
    })();
    reloadInFlight.current = p;
    return p;
  }, [uid]);

  useEffect(() => {
    if (!uid) return;
    reload();
    let timer: ReturnType<typeof setTimeout> | null = null;
    const agendarReload = () => {
      if (estaOffline()) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => { reload(); }, 450);
    };
    const ch = supabase
      .channel('tempus-sync')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'tasks' }, agendarReload)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'xp_events' }, agendarReload)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'settings' }, agendarReload)
      .subscribe((st) => setRealtime(st === 'SUBSCRIBED' ? 'ativo' : st.toLowerCase()));
    const onFocus = () => {
      if (estaOffline()) return;
      if (Date.now() - lastReloadAt.current < 15000) return;
      reload();
      reloadGoogle();
    };
    const onOnline = () => { reload(); reloadGoogle(); };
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
    registerDesktop(async (endpoint) => {
      const { error } = await supabase.from('push_subscriptions').upsert({ endpoint, p256dh: '-', auth: '-', tz: Intl.DateTimeFormat().resolvedOptions().timeZone }, { onConflict: 'endpoint' });
      return !error;
    }).then(() => vigiarAvisosDesktop()).catch(() => {});
  }, [uid]);

  const reloadGoogle = useCallback(async () => {
    if (!uid) {
      setGoogle({ ...GOOGLE_INICIAL, status: 'desconectado', loading: false });
      return;
    }
    if (estaOffline()) {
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
      const { data, error } = await supabase.from('google_tokens').select('email, calendar_id, refresh_token').maybeSingle();
      if (error) {
        setGoogle({ status: 'erro', connected: false, loading: false, email: null, calendarId: null, error: 'Não foi possível verificar sua conexão com o Google Agenda.', needsReconnect: false, syncedAt: null });
        return;
      }
      if (!data?.refresh_token) {
        setEvents([]);
        salvarCache(`${uid}:events`, []);
        setGoogle({ status: 'desconectado', connected: false, loading: false, email: null, calendarId: null, error: null, needsReconnect: false, syncedAt: null });
        return;
      }
      try {
        const ev = await listEvents(new Date(), 8, data.calendar_id);
        setEvents(ev);
        salvarCache(`${uid}:events`, ev);
        setGoogle({ status: 'conectado', connected: true, loading: false, email: data.email, calendarId: data.calendar_id, error: null, needsReconnect: false, syncedAt: Date.now() });
      } catch (e) {
        const c = classificarErroGoogle((e as Error).message);
        setGoogle({ status: c.status, connected: true, loading: false, email: data.email, calendarId: data.calendar_id, error: c.error, needsReconnect: c.needsReconnect, syncedAt: null });
      }
    } catch {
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

  // Puxar para atualizar: sobe o que estava na fila e lê tudo de novo (tarefas, XP, ajustes, Google e itens das ferramentas).
  const recarregar = useCallback(async () => {
    if (uid && !estaOffline()) await sincronizarFila(uid);
    window.dispatchEvent(new Event('tempus-recarregar'));
    await Promise.all([reload(), reloadGoogle()]);
  }, [uid, reload, reloadGoogle]);

  const disconnectGoogle = useCallback(async () => {
    await supabase.from('google_tokens').delete().not('user_id', 'is', null);
    setEvents([]);
    if (uid) salvarCache(`${uid}:events`, []);
    setGoogle({ status: 'desconectado', connected: false, loading: false, email: null, calendarId: null, error: null, needsReconnect: false, syncedAt: null });
  }, [uid]);

  // Leva tarefas com horário para a agenda "Dito" no Google.
  const pushToGoogle = useCallback(async (t: Task, deleted = false) => {
    if (!google.connected || estaOffline()) return;
    if (!t.due_time && !t.gcal_event_id) return;
    try {
      const id = await syncTask(t, deleted);
      if (!deleted && id !== (t.gcal_event_id || null)) {
        setTasks((ts) => {
          const next = ts.map((x) => (x.id === t.id ? { ...x, gcal_event_id: id } : x));
          if (uid) salvarCache(`${uid}:tasks`, next);
          return next;
        });
        await supabase.from('tasks').update({ gcal_event_id: id }).eq('id', t.id);
      }
    } catch (e) { setGoogle((g) => ({ ...g, error: (e as Error).message })); }
  }, [google.connected, uid]);

  // Quando alterações offline sobem para o Supabase, sincroniza também com o Google Agenda.
  useEffect(() => {
    if (!google.connected) return;
    const onSync = (ev: Event) => {
      const detail = (ev as CustomEvent<{ tasksAfetadas?: string[] }>).detail;
      const ids = detail?.tasksAfetadas || [];
      for (const id of ids) {
        const t = tasksRef.current.find((x) => x.id === id);
        if (t && (t.due_time || t.gcal_event_id)) pushToGoogle(t);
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
      if (t.source !== 'ia' || !t.due_time || t.gcal_event_id || t.done_at || iaSynced.current.has(t.id)) continue;
      iaSynced.current.add(t.id);
      supabase.from('tasks').select('gcal_event_id').eq('id', t.id).maybeSingle().then(({ data }) => { if (!data?.gcal_event_id) pushToGoogle(t); });
    }
  }, [tasks, google.connected, pushToGoogle]);

  const setTasksComCache = useCallback((fn: (prev: Task[]) => Task[]) => {
    setTasks((prev) => {
      const next = fn(prev);
      if (uid) salvarCache(`${uid}:tasks`, next);
      return next;
    });
  }, [uid]);

  const saveSettings = useCallback(async (patch: Partial<Settings>) => {
    const next = { ...settings, ...patch };
    setSettings(next);
    localStorage.setItem('tempus.settings', JSON.stringify(next));
    if (!uid) return;
    const payload = { user_id: uid, ...next, updated_at: new Date().toISOString() };
    if (estaOffline()) {
      await enfileirar({ uid, tabela: 'settings', op: 'upsert', dados: payload });
      return;
    }
    try {
      const { error } = await supabase.from('settings').upsert(payload);
      if (error && ehErroRede(error)) await enfileirar({ uid, tabela: 'settings', op: 'upsert', dados: payload });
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
      if (points > 0 && para > de && para > Number(localStorage.getItem('tempus.nivelFesta') || 0)) {
        localStorage.setItem('tempus.nivelFesta', String(para));
        setTimeout(() => window.dispatchEvent(new CustomEvent('tempus-nivel', { detail: { de, para } })), 700);
      }
      const next = [{ points, reason, created_at: now }, ...e];
      if (uid) salvarCache(`${uid}:xp`, next);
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
    const local: Task = {
      id,
      title: rowParcial.title,
      notes: rowParcial.notes ?? null,
      first_step: rowParcial.first_step ?? null,
      list: rowParcial.list || 'Geral',
      due_date: rowParcial.due_date ?? null,
      due_time: rowParcial.due_time ?? null,
      minutes: rowParcial.minutes ?? null,
      essential: Boolean(rowParcial.essential),
      planned: rowParcial.planned ?? true,
      postponed: rowParcial.postponed ?? 0,
      done_at: rowParcial.done_at ?? null,
      created_at: now,
      gcal_event_id: rowParcial.gcal_event_id ?? null,
      source: rowParcial.source || 'app',
      repeat: rowParcial.repeat ?? null,
      status: rowParcial.status ?? null,
      status_at: rowParcial.status_at ?? null,
      subtasks: rowParcial.subtasks ?? [],
      tags: rowParcial.tags ?? [],
      priority: rowParcial.priority || (rowParcial.essential ? 'essencial' : 'normal'),
      kind: rowParcial.kind || 'tarefa',
    };
    const dbRow: Record<string, unknown> = { id, ...rowParcial };
    if (uid) dbRow.user_id = uid;

    setTasksComCache((ts) => [...ts, local]);

    if (estaOffline()) {
      if (uid) await enfileirar({ uid, tabela: 'tasks', op: 'insert', rowId: id, dados: dbRow });
      return local;
    }
    try {
      const { data, error } = await supabase.from('tasks').insert(dbRow).select().single();
      if (error) {
        if (ehErroRede(error) && uid) {
          await enfileirar({ uid, tabela: 'tasks', op: 'insert', rowId: id, dados: dbRow });
          return local;
        }
        setTasksComCache((ts) => ts.filter((x) => x.id !== id));
        throw new Error(error.message);
      }
      const salvo = (data as Task) || local;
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
    const row = { title: p.title, due_date: p.due_date, due_time: p.due_time, minutes: p.minutes, ...extra };
    const salvo = await inserirTarefaComOffline(row);
    pushToGoogle(salvo);
  }, [inserirTarefaComOffline, pushToGoogle]);

  const updateTask = useCallback(async (id: string, patch: Partial<Task>) => {
    if (patch.priority) patch = { ...patch, essential: patch.priority === 'essencial' };
    const old = tasksRef.current.find((t) => t.id === id);
    setTasksComCache((ts) => ts.map((t) => (t.id === id ? { ...t, ...patch } : t)));
    if (estaOffline()) {
      if (uid) await enfileirar({ uid, tabela: 'tasks', op: 'update', rowId: id, dados: patch as Record<string, unknown> });
      return;
    }
    try {
      const { error } = await supabase.from('tasks').update(patch).eq('id', id);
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
    if (v) localStorage.setItem('tempus.diaRuim', v); else localStorage.removeItem('tempus.diaRuim');
  }, []);

  const name = (session?.user.user_metadata?.name as string | undefined) || '';
  const setName = useCallback(async (n: string) => { await supabase.auth.updateUser({ data: { name: n.trim() } }); }, []);

  const xp = useMemo(() => xpEvents.reduce((a, e) => a + e.points, 0), [xpEvents]);

  const value: Ctx = {
    session, loading, tasksLoaded, tasks, xp, xpEvents, settings, badDay, setBadDay, saveSettings, addTask, updateTask,
    completeTask, reopenTask, deleteTask, setStatus, postpone, logUnplanned, addXp, celebrate,
    name, setName, google, events, reloadGoogle, recarregar, disconnectGoogle, dbOk, realtime,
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

export function todayTasks(tasks: Task[], badDay: boolean): Task[] {
  const d = today();
  let list = openTasks(tasks).filter((t) => t.due_date === d);
  list.sort((a, b) => rank(a) - rank(b) || (a.due_time || '99').localeCompare(b.due_time || '99'));
  if (badDay) {
    const ess = list.filter((t) => t.essential);
    list = ess.length ? ess : list.slice(0, 1);
  }
  return list;
}

export function lateTasks(tasks: Task[]) {
  const d = today();
  return openTasks(tasks).filter((t) => t.due_date && t.due_date < d);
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
