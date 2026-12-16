import { createContext, useRef, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from './supabase';
import { loadDesktopSession, saveDesktopSession, registerDesktop, vigiarAvisosDesktop } from './desktop';
import { applyTheme, type Mode, type ThemeId } from './themes';
import { today, ymd } from './dates';
import { bonusAntes, marcarGanho, MOTIVO_ANTES } from './bonusAntes';
import { parseTask } from './parse';
import { listEvents, syncTask, type GEvent } from './google';
import { registrarTempo } from './estimativa';
import {
  aplicarFilaTarefas,
  aplicarFilaXp,
  contarPendentes,
  definirUidOffline,
  ehErroRede,
  enfileirarOp,
  estaOnline,
  lerCache,
  lerSessaoOffline,
  limparCachesUsuario,
  novoId,
  salvarCache,
  salvarSessaoOffline,
  sincronizarFila,
  temPendenteTabela,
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
  google: { connected: boolean; email: string | null; calendarId: string | null; error: string | null; syncedAt: number | null };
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
  const [tasks, setTasks] = useState<Task[]>([]);
  const [xpEvents, setXpEvents] = useState<XpEvent[]>([]);
  const [settings, setSettings] = useState<Settings>(loadLocalSettings);
  const [badDayDate, setBadDayDate] = useState<string | null>(() => localStorage.getItem('tempus.diaRuim'));
  const [celebrate, setCelebrate] = useState(0);
  const [google, setGoogle] = useState<Ctx['google']>({ connected: false, email: null, calendarId: null, error: null, syncedAt: null });
  const [events, setEvents] = useState<GEvent[]>([]);
  const [dbOk, setDbOk] = useState<boolean | null>(null);
  const [realtime, setRealtime] = useState(() => (estaOnline() ? 'conectando' : 'offline'));
  const lastUidRef = useRef<string | null>(null);
  const tasksRef = useRef<Task[]>([]);
  tasksRef.current = tasks;

  useEffect(() => { applyTheme(settings.theme, effectiveMode(settings)); }, [settings]);
  useEffect(() => {
    const id = setInterval(() => applyTheme(settings.theme, effectiveMode(settings)), 5 * 60000);
    return () => clearInterval(id);
  }, [settings]);

  useEffect(() => {
    let ativo = true;
    (async () => {
      let s: Session | null = null;
      try {
        const { data } = await supabase.auth.getSession();
        s = data.session;
      } catch {
        // Sem rede durante refresh automático do token: usa a última sessão válida salva.
        s = lerSessaoOffline();
      }
      if (!s && estaOnline()) {
        const saved = await loadDesktopSession().catch(() => null);
        if (saved) {
          const r = await supabase.auth.setSession(saved).catch(() => null);
          s = r?.data?.session || null;
        }
      }
      if (!s && !estaOnline()) {
        s = lerSessaoOffline();
      }
      if (s) salvarSessaoOffline(s);
      if (ativo) { setSession(s); setLoading(false); }
    })();

    const { data } = supabase.auth.onAuthStateChange((e, s) => {
      if (e === 'SIGNED_OUT') {
        if (lastUidRef.current) limparCachesUsuario(lastUidRef.current);
        salvarSessaoOffline(null);
        saveDesktopSession(null);
        setSession(null);
        return;
      }
      if (s) {
        salvarSessaoOffline(s);
        saveDesktopSession(s);
        setSession(s);
      } else if (estaOnline()) {
        setSession(null);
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
    return () => { ativo = false; data.subscription.unsubscribe(); };
  }, []);

  const uid = session?.user.id;
  const reloadInFlight = useRef<Promise<void> | null>(null);
  const lastReloadAt = useRef(0);

  // Hidratação instantânea do cache local ao abrir (funciona 100% sem internet).
  useEffect(() => {
    definirUidOffline(uid || null);
    if (!uid) return;
    lastUidRef.current = uid;
    const cachedTasks = lerCache<Task[]>(uid, 'tasks');
    if (cachedTasks) setTasks(aplicarFilaTarefas(uid, cachedTasks));
    const cachedXp = lerCache<XpEvent[]>(uid, 'xp');
    if (cachedXp) setXpEvents(aplicarFilaXp(uid, cachedXp));
    const cachedEvents = lerCache<GEvent[]>(uid, 'events');
    if (cachedEvents) setEvents(cachedEvents);
  }, [uid]);

  const setTasksComCache = useCallback((updater: (prev: Task[]) => Task[]) => {
    setTasks((prev) => {
      const next = updater(prev);
      if (uid) salvarCache(uid, 'tasks', next);
      return next;
    });
  }, [uid]);

  const reload = useCallback(async () => {
    if (!uid) return;
    if (!estaOnline()) {
      setRealtime('offline');
      return;
    }
    if (reloadInFlight.current) return reloadInFlight.current;
    const p = (async () => {
      try {
        // Sempre envia alterações offline pendentes ANTES de puxar do servidor.
        if (contarPendentes(uid) > 0) {
          await sincronizarFila(uid);
        }
        const [t, x, s] = await Promise.all([
          supabase.from('tasks').select('*').order('created_at', { ascending: true }),
          supabase.from('xp_events').select('points, reason, created_at').order('created_at', { ascending: false }).limit(1000),
          supabase.from('settings').select('*').maybeSingle(),
        ]);
        setDbOk(!t.error);
        if (t.data) {
          const mergedTasks = aplicarFilaTarefas(uid, t.data as Task[]);
          setTasks(mergedTasks);
          salvarCache(uid, 'tasks', mergedTasks);
        }
        if (x.data) {
          const mergedXp = aplicarFilaXp(uid, x.data as XpEvent[]);
          setXpEvents(mergedXp);
          salvarCache(uid, 'xp', mergedXp);
        }
        if (s.data && !temPendenteTabela(uid, 'settings')) {
          const merged = { ...DEFAULT_SETTINGS, ...(s.data as Partial<Settings>) };
          setSettings((prev) => (JSON.stringify(prev) === JSON.stringify(merged) ? prev : merged));
          localStorage.setItem('tempus.settings', JSON.stringify(merged));
        }
        lastReloadAt.current = Date.now();
      } catch (e) {
        if (!ehErroRede(e)) console.error('reload', e);
      } finally {
        reloadInFlight.current = null;
      }
    })();
    reloadInFlight.current = p;
    return p;
  }, [uid]);

  const reloadGoogle = useCallback(async () => {
    if (!uid || !estaOnline()) return;
    try {
      const { data } = await supabase.from('google_tokens').select('email, calendar_id, refresh_token').maybeSingle();
      if (!data?.refresh_token) { setGoogle({ connected: false, email: null, calendarId: null, error: null, syncedAt: null }); return; }
      try {
        const ev = await listEvents(new Date(), 8, data.calendar_id);
        setEvents(ev);
        salvarCache(uid, 'events', ev);
        setGoogle({ connected: true, email: data.email, calendarId: data.calendar_id, error: null, syncedAt: Date.now() });
      } catch (e) {
        if (!ehErroRede(e)) {
          setGoogle({ connected: true, email: data.email, calendarId: data.calendar_id, error: (e as Error).message, syncedAt: null });
        }
      }
    } catch { /* sem rede: mantém eventos em cache */ }
  }, [uid]);

  // Leva tarefas com horário para a agenda "Dito" no Google.
  const pushToGoogle = useCallback(async (t: Task, deleted = false) => {
    if (!google.connected || !estaOnline()) return;
    if (!t.due_time && !t.gcal_event_id) return;
    try {
      const id = await syncTask(t, deleted);
      if (!deleted && id !== (t.gcal_event_id || null)) {
        setTasksComCache((ts) => ts.map((x) => (x.id === t.id ? { ...x, gcal_event_id: id } : x)));
        await supabase.from('tasks').update({ gcal_event_id: id }).eq('id', t.id);
      }
    } catch (e) {
      if (!ehErroRede(e)) setGoogle((g) => ({ ...g, error: (e as Error).message }));
    }
  }, [google.connected, setTasksComCache]);

  // Puxar para atualizar: envia pendentes e lê tudo de novo (tarefas, XP, ajustes, Google e itens).
  const recarregar = useCallback(async () => {
    if (uid && estaOnline() && contarPendentes(uid) > 0) {
      await sincronizarFila(uid);
    }
    window.dispatchEvent(new Event('tempus-recarregar'));
    await Promise.all([reload(), reloadGoogle()]);
  }, [uid, reload, reloadGoogle]);

  useEffect(() => {
    if (!uid) return;
    reload();
    let timer: ReturnType<typeof setTimeout> | null = null;
    const agendarReload = () => {
      if (!estaOnline()) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => { reload(); }, 450);
    };
    const ch = supabase
      .channel('tempus-sync')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'tasks' }, agendarReload)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'xp_events' }, agendarReload)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'settings' }, agendarReload)
      .subscribe((st) => setRealtime(!estaOnline() ? 'offline' : st === 'SUBSCRIBED' ? 'ativo' : st.toLowerCase()));

    const tentarSync = async (avisar = false) => {
      if (!estaOnline()) return;
      const res = await sincronizarFila(uid);
      if (res.sincronizadas > 0) {
        if (avisar) {
          const n = res.sincronizadas;
          window.dispatchEvent(new CustomEvent('tempus-toast', {
            detail: { text: `Conexão voltou · ${n} ${n === 1 ? 'alteração sincronizada' : 'alterações sincronizadas'}` },
          }));
        }
        window.dispatchEvent(new Event('tempus-recarregar'));
        window.dispatchEvent(new Event('tempus-cuidados'));
        await reload();
        // Leva tarefas com horário alteradas offline para o Google Agenda.
        for (const tid of res.tarefasAlteradas) {
          const t = tasksRef.current.find((x) => x.id === tid);
          if (t && t.due_time && !t.done_at && !t.status) pushToGoogle(t);
        }
      }
    };

    const onOnline = () => {
      setRealtime('conectando');
      tentarSync(true).then(() => {
        reload();
        reloadGoogle();
      });
    };
    const onOffline = () => { setRealtime('offline'); };
    const onFocus = () => {
      if (!estaOnline()) return;
      if (contarPendentes(uid) > 0) {
        tentarSync(false);
        return;
      }
      if (Date.now() - lastReloadAt.current < 15000) return;
      reload();
      reloadGoogle();
    };
    const onVis = () => {
      if (document.visibilityState === 'visible' && estaOnline() && contarPendentes(uid) > 0) {
        tentarSync(false);
      }
    };
    // Retentativa automática periódica caso a rede estabilize sem disparar o evento "online".
    const retryId = setInterval(() => {
      if (estaOnline() && contarPendentes(uid) > 0) tentarSync(true);
    }, 20000);

    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVis);
    return () => {
      if (timer) clearTimeout(timer);
      clearInterval(retryId);
      supabase.removeChannel(ch);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [uid, reload, reloadGoogle, pushToGoogle]);

  useEffect(() => {
    if (!uid) return;
    registerDesktop(async (endpoint) => {
      if (!estaOnline()) return false;
      const { error } = await supabase.from('push_subscriptions').upsert({ endpoint, p256dh: '-', auth: '-', tz: Intl.DateTimeFormat().resolvedOptions().timeZone }, { onConflict: 'endpoint' });
      return !error;
    }).then(() => vigiarAvisosDesktop());
  }, [uid]);

  useEffect(() => {
    if (!uid) return;
    reloadGoogle();
    const on = () => reloadGoogle();
    window.addEventListener('tempus-google', on);
    const id = setInterval(reloadGoogle, 5 * 60000);
    return () => { window.removeEventListener('tempus-google', on); clearInterval(id); };
  }, [uid, reloadGoogle]);

  const disconnectGoogle = useCallback(async () => {
    await supabase.from('google_tokens').delete().not('user_id', 'is', null);
    setEvents([]);
    if (uid) salvarCache(uid, 'events', []);
    setGoogle({ connected: false, email: null, calendarId: null, error: null, syncedAt: null });
  }, [uid]);

  // Tarefas criadas pelas IAs (no servidor) também vão para o Google Agenda.
  const iaSynced = useRef(new Set<string>());
  useEffect(() => {
    if (!google.connected || !estaOnline()) return;
    for (const t of tasks) {
      if (t.source !== 'ia' || !t.due_time || t.gcal_event_id || t.done_at || iaSynced.current.has(t.id)) continue;
      iaSynced.current.add(t.id);
      supabase.from('tasks').select('gcal_event_id').eq('id', t.id).maybeSingle().then(({ data }) => { if (!data?.gcal_event_id) pushToGoogle(t); });
    }
  }, [tasks, google.connected, pushToGoogle]);

  const saveSettings = useCallback(async (patch: Partial<Settings>) => {
    const next = { ...settings, ...patch };
    const updated_at = new Date().toISOString();
    setSettings(next);
    localStorage.setItem('tempus.settings', JSON.stringify(next));
    if (!uid) return;
    const payload = { ...next, updated_at };
    if (!estaOnline()) {
      enfileirarOp(uid, { tabela: 'settings', acao: 'upsert', dados: payload });
      return;
    }
    try {
      const { error } = await supabase.from('settings').upsert({ user_id: uid, ...payload });
      if (error && ehErroRede(error)) enfileirarOp(uid, { tabela: 'settings', acao: 'upsert', dados: payload });
    } catch (e) {
      if (ehErroRede(e)) enfileirarOp(uid, { tabela: 'settings', acao: 'upsert', dados: payload });
    }
  }, [settings, uid]);

  const addXp = useCallback(async (points: number, reason: string) => {
    const id = novoId();
    const created_at = new Date().toISOString();
    setXpEvents((e) => {
      const antes = e.reduce((a, x) => a + x.points, 0);
      const de = levelInfo(antes).level; const para = levelInfo(antes + points).level;
      // Festa de novo nível: só quando sobe por uma ação agora, e uma vez por nível.
      if (points > 0 && para > de && para > Number(localStorage.getItem('tempus.nivelFesta') || 0)) {
        localStorage.setItem('tempus.nivelFesta', String(para));
        setTimeout(() => window.dispatchEvent(new CustomEvent('tempus-nivel', { detail: { de, para } })), 700);
      }
      const next = [{ points, reason, created_at }, ...e];
      if (uid) salvarCache(uid, 'xp', next);
      return next;
    });
    if (!uid) return;
    const payload = { points, reason, created_at };
    if (!estaOnline()) {
      enfileirarOp(uid, { tabela: 'xp_events', acao: 'insert', rowId: id, dados: payload });
      return;
    }
    try {
      const { error } = await supabase.from('xp_events').upsert({ id, ...payload }, { onConflict: 'id' });
      if (error && ehErroRede(error)) enfileirarOp(uid, { tabela: 'xp_events', acao: 'insert', rowId: id, dados: payload });
    } catch (e) {
      if (ehErroRede(e)) enfileirarOp(uid, { tabela: 'xp_events', acao: 'insert', rowId: id, dados: payload });
    }
  }, [uid]);

  const inserirTarefaResiliente = useCallback(async (row: Record<string, unknown>): Promise<Task> => {
    const id = novoId();
    const created_at = new Date().toISOString();
    const localTask: Task = {
      id,
      title: String(row.title || ''),
      notes: (row.notes as string | null) ?? null,
      first_step: (row.first_step as string | null) ?? null,
      list: String(row.list || 'Geral'),
      due_date: (row.due_date as string | null) ?? null,
      due_time: (row.due_time as string | null) ?? null,
      minutes: (row.minutes as number | null) ?? null,
      essential: Boolean(row.essential),
      planned: row.planned !== undefined ? Boolean(row.planned) : true,
      postponed: Number(row.postponed || 0),
      done_at: (row.done_at as string | null) ?? null,
      created_at,
      source: (row.source as string | undefined) || 'app',
      repeat: (row.repeat as string | null | undefined) ?? null,
      status: (row.status as Task['status']) ?? null,
      status_at: (row.status_at as string | null | undefined) ?? null,
      subtasks: (row.subtasks as Subtarefa[] | undefined) || [],
      tags: (row.tags as string[] | undefined) || [],
      priority: (row.priority as Prioridade | undefined) || (row.essential ? 'essencial' : 'normal'),
      kind: (row.kind as Task['kind']) || 'tarefa',
    };

    setTasksComCache((ts) => [...ts, localTask]);
    const payload = { ...row, created_at };

    if (!uid) return localTask;
    if (!estaOnline()) {
      enfileirarOp(uid, { tabela: 'tasks', acao: 'insert', rowId: id, dados: payload });
      return localTask;
    }

    try {
      const { data, error } = await supabase.from('tasks').upsert({ id, ...payload }, { onConflict: 'id' }).select().single();
      if (error) {
        if (ehErroRede(error)) {
          enfileirarOp(uid, { tabela: 'tasks', acao: 'insert', rowId: id, dados: payload });
          return localTask;
        }
        setTasksComCache((ts) => ts.filter((x) => x.id !== id));
        throw new Error(error.message);
      }
      if (data) {
        const real = data as Task;
        setTasksComCache((ts) => ts.map((x) => (x.id === id ? real : x)));
        return real;
      }
      return localTask;
    } catch (e) {
      if (ehErroRede(e)) {
        enfileirarOp(uid, { tabela: 'tasks', acao: 'insert', rowId: id, dados: payload });
        return localTask;
      }
      setTasksComCache((ts) => ts.filter((x) => x.id !== id));
      throw e;
    }
  }, [uid, setTasksComCache]);

  const addTask = useCallback(async (text: string, extra: Partial<Task> = {}) => {
    const p = parseTask(text);
    const row = { title: p.title, due_date: p.due_date, due_time: p.due_time, minutes: p.minutes, ...extra };
    const created = await inserirTarefaResiliente(row);
    pushToGoogle(created);
  }, [inserirTarefaResiliente, pushToGoogle]);

  const updateTask = useCallback(async (id: string, patch: Partial<Task>) => {
    if (patch.priority) patch = { ...patch, essential: patch.priority === 'essencial' };
    const old = tasksRef.current.find((t) => t.id === id);
    setTasksComCache((ts) => ts.map((t) => (t.id === id ? { ...t, ...patch } : t)));
    if (!uid) return;
    if (!estaOnline()) {
      enfileirarOp(uid, { tabela: 'tasks', acao: 'update', rowId: id, dados: patch as Record<string, unknown> });
      return;
    }
    try {
      const { error } = await supabase.from('tasks').update(patch).eq('id', id);
      if (error) {
        if (ehErroRede(error)) {
          enfileirarOp(uid, { tabela: 'tasks', acao: 'update', rowId: id, dados: patch as Record<string, unknown> });
          return;
        }
        throw new Error(error.message);
      }
      if (old) pushToGoogle({ ...old, ...patch });
    } catch (e) {
      if (ehErroRede(e)) {
        enfileirarOp(uid, { tabela: 'tasks', acao: 'update', rowId: id, dados: patch as Record<string, unknown> });
        return;
      }
      throw e;
    }
  }, [uid, setTasksComCache, pushToGoogle]);

  const completeTask = useCallback(async (t: Task) => {
    const chata = (t.tags || []).includes('chata');
    const points = 10 + (t.postponed > 0 ? 5 : 0) + (t.minutes && t.minutes >= 30 ? 5 : 0) + (chata ? 15 : 0);
    await updateTask(t.id, { done_at: new Date().toISOString() });
    registrarTempo(t, 0, uid).catch(() => {});
    const ult = tasksRef.current.filter((x) => x.done_at && x.id !== t.id).map((x) => x.done_at as string).sort().pop();
    if (ult && Date.now() - new Date(ult).getTime() >= 3 * 864e5) setTimeout(() => window.dispatchEvent(new CustomEvent('tempus-toast', { detail: { text: '🌱 Que bom te ver de volta! Mais um recomeço.' } })), 3200);
    // Tarefas que se repetem: já cria a próxima (também funciona offline).
    if (t.repeat) {
      const base = t.due_date ? new Date(`${t.due_date}T12:00:00`) : new Date();
      const d = new Date(Math.max(base.getTime(), Date.now()));
      do { d.setDate(d.getDate() + (t.repeat === 'semanal' ? 7 : 1)); } while (t.repeat === 'dias_uteis' && (d.getDay() === 0 || d.getDay() === 6));
      const next = ymd(d);
      const criada = await inserirTarefaResiliente({
        title: t.title, notes: t.notes, first_step: t.first_step, list: t.list, due_date: next, due_time: t.due_time,
        minutes: t.minutes, essential: t.essential, repeat: t.repeat, source: t.source || 'app',
        tags: t.tags || [], priority: t.priority || 'normal', kind: t.kind || 'tarefa',
        subtasks: (t.subtasks || []).map((x) => ({ t: x.t, done: false })),
      });
      pushToGoogle(criada);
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
  }, [uid, updateTask, addXp, xpEvents, inserirTarefaResiliente, pushToGoogle]);

  const reopenTask = useCallback(async (t: Task) => { await updateTask(t.id, { done_at: null }); }, [updateTask]);

  const deleteTask = useCallback(async (id: string) => {
    const old = tasksRef.current.find((t) => t.id === id);
    setTasksComCache((ts) => ts.filter((t) => t.id !== id));
    if (!uid) return;
    if (!estaOnline()) {
      enfileirarOp(uid, { tabela: 'tasks', acao: 'delete', rowId: id });
      return;
    }
    try {
      const { error } = await supabase.from('tasks').delete().eq('id', id);
      if (error && ehErroRede(error)) {
        enfileirarOp(uid, { tabela: 'tasks', acao: 'delete', rowId: id });
        return;
      }
      if (old) pushToGoogle(old, true);
    } catch (e) {
      if (ehErroRede(e)) enfileirarOp(uid, { tabela: 'tasks', acao: 'delete', rowId: id });
    }
  }, [uid, setTasksComCache, pushToGoogle]);

  // Arquivar / Não farei: sai das listas e do Google Agenda, sem apagar. null devolve.
  const setStatus = useCallback(async (t: Task, status: Task['status']) => {
    const patch: Partial<Task> = { status: status || null, status_at: status ? new Date().toISOString() : null };
    setTasksComCache((ts) => ts.map((x) => (x.id === t.id ? { ...x, ...patch } : x)));
    if (!uid) return;
    if (!estaOnline()) {
      enfileirarOp(uid, { tabela: 'tasks', acao: 'update', rowId: t.id, dados: patch as Record<string, unknown> });
      return;
    }
    try {
      const { error } = await supabase.from('tasks').update(patch).eq('id', t.id);
      if (error && ehErroRede(error)) {
        enfileirarOp(uid, { tabela: 'tasks', acao: 'update', rowId: t.id, dados: patch as Record<string, unknown> });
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
      if (ehErroRede(e)) enfileirarOp(uid, { tabela: 'tasks', acao: 'update', rowId: t.id, dados: patch as Record<string, unknown> });
    }
  }, [uid, setTasksComCache, pushToGoogle]);

  const postpone = useCallback(async (t: Task, date: string) => {
    await updateTask(t.id, { due_date: date, postponed: (t.postponed || 0) + 1 });
  }, [updateTask]);

  const logUnplanned = useCallback(async (title: string) => {
    const now = new Date().toISOString();
    await inserirTarefaResiliente({ title, planned: false, due_date: today(), done_at: now });
    await addXp(5, 'Fiz algo fora do plano');
    setCelebrate((c) => c + 1);
  }, [inserirTarefaResiliente, addXp]);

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
    session, loading, tasks, xp, xpEvents, settings, badDay, setBadDay, saveSettings, addTask, updateTask,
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

export function doneToday(tasks: Task[]) {
  const d = today();
  return tasks.filter((t) => t.done_at && t.done_at.slice(0, 10) <= d && new Date(t.done_at).toDateString() === new Date().toDateString());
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
