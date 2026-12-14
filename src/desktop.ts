// Ponte com o app de desktop (Tauri). No navegador comum, nada disso roda.
import type { Task } from './store';
import { relogio, type Contagem, type Destaque } from './alertas';

type TauriWin = { __TAURI__?: { core: { invoke: (cmd: string, args?: Record<string, unknown>) => Promise<unknown> }; event: { listen: (ev: string, cb: (e: { payload: unknown }) => void) => Promise<() => void> } } };
const T = () => (window as unknown as TauriWin).__TAURI__;

export const isDesktop = () => !!T();

const call = <R,>(cmd: string, args?: Record<string, unknown>) => (T() ? (T()!.core.invoke(cmd, args) as Promise<R>) : Promise.resolve(null as R));

// Login guardado também no disco do Mac (não sai nem reiniciando o computador).
// No app de iPhone, guarda no armazenamento do próprio app (não some com o tempo).
type CapW = { Capacitor?: { isNativePlatform?: () => boolean; nativePromise: <R = unknown>(p: string, m: string, o?: Record<string, unknown>) => Promise<R> } };
const capNativo = () => { const c = (window as unknown as CapW).Capacitor; return c && c.isNativePlatform?.() ? c : null; };
export function saveDesktopSession(s: { access_token: string; refresh_token: string } | null) {
  const cap = capNativo();
  if (cap) {
    const p = s ? cap.nativePromise('Preferences', 'set', { key: 'tempus.sessao', value: JSON.stringify({ access_token: s.access_token, refresh_token: s.refresh_token }) }) : cap.nativePromise('Preferences', 'remove', { key: 'tempus.sessao' });
    p.catch(() => {});
    return;
  }
  if (!isDesktop()) return;
  call('save_session', { data: s ? JSON.stringify({ access_token: s.access_token, refresh_token: s.refresh_token }) : null }).catch(() => {});
}
export async function loadDesktopSession(): Promise<{ access_token: string; refresh_token: string } | null> {
  const cap = capNativo();
  if (cap) { try { const r = await cap.nativePromise<{ value: string | null }>('Preferences', 'get', { key: 'tempus.sessao' }); return r.value ? JSON.parse(r.value) : null; } catch { return null; } }
  if (!isDesktop()) return null;
  try { const raw = await call<string | null>('load_session'); return raw ? JSON.parse(raw) : null; } catch { return null; }
}

// Registra este Mac para receber avisos do servidor, mesmo com a janela fechada.
export async function registerDesktop(upsert: (endpoint: string) => Promise<boolean>) {
  if (!isDesktop()) return false;
  let id = (await call<string | null>('get_device').catch(() => null)) || localStorage.getItem('tempus.device');
  if (!id) id = crypto.randomUUID();
  localStorage.setItem('tempus.device', id);
  const ok = await upsert(`desktop:${id}`);
  if (ok) { await call('set_device', { id }).catch(() => {}); localStorage.setItem('tempus.push', '1'); }
  return ok;
}

// Garante a permissão de notificação do macOS para o app.
async function permissaoMac() {
  try {
    const ok = await call<boolean>('plugin:notification|is_permission_granted');
    if (!ok) await call('plugin:notification|request_permission');
  } catch { /* segue */ }
}

// Segunda via dos avisos: além do vigia do app (Rust), a própria tela também busca a fila.
// Quem buscar primeiro mostra; a fila é apagada ao ler, então nunca aparece repetido.
let vigiando = false;
export function vigiarAvisosDesktop() {
  if (!isDesktop() || vigiando) return;
  vigiando = true;
  permissaoMac();
  const buscar = async () => {
    const id = localStorage.getItem('tempus.device');
    if (!id) return;
    try {
      const r = await fetch(`/api/avisos?d=${id}`, { cache: 'no-store' });
      const j = await r.json();
      for (const a of (j.avisos || []) as { title: string; body: string }[]) {
        desktopNotify(a.title, a.body);
      }
    } catch { /* tenta de novo depois */ }
  };
  buscar();
  setInterval(buscar, 30000);
}

// Leva para o app de Mac o som escolhido e o Dock pulando.
export function sincronizarAlerta(som: string, pular: boolean) { call('set_alerta', { som, pular }).catch(() => {}); }
export function tocarSomMac(som: string) { call('tocar_som', { som }).catch(() => {}); }

export function desktopNotify(title: string, body: string) {
  // Notificação do macOS no canto (do jeito que já funcionava) e, à parte, o som e o Dock pulando.
  T()?.core.invoke('plugin:notification|notify', { options: { title, body } }).catch(() => {});
  T()?.core.invoke('alertar_extras').catch(() => {});
}

let last = '';
export function setTray(title: string, tooltip: string) {
  const t = T();
  if (!t) return;
  const key = title + '|' + tooltip;
  if (key === last) return;
  last = key;
  t.core.invoke('set_tray', { title, tooltip }).catch(() => {});
}

type Timer = { taskId: string | null; length: number; endAt: number | null; leftMs: number };

const mmss = (ms: number) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
const short = (s: string, n = 22) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

// Calcula o texto da barra de menus: timer do foco ou a próxima tarefa de hoje.
export function trayText(tasks: Task[], next: Task | null, contagem?: Contagem | null): { title: string; tooltip: string } {
  let timer: Timer | null = null;
  try { timer = JSON.parse(localStorage.getItem('tempus.foco') || 'null'); } catch { timer = null; }
  if (timer && timer.endAt) {
    const left = timer.endAt - Date.now();
    const task = tasks.find((x) => x.id === timer?.taskId);
    if (left <= 0) return { title: ' Tempo! ✓', tooltip: 'Foco terminado. Que tal uma pausa boa?' };
    return { title: ` ${mmss(left)}${task ? ' · ' + short(task.title, 18) : ''}`, tooltip: task ? `Focando: ${task.title}` : 'Focando' };
  }
  if (timer && timer.leftMs && timer.length && timer.leftMs < timer.length * 60000) {
    return { title: ` ⏸ ${mmss(timer.leftMs)}`, tooltip: 'Foco pausado' };
  }
  // Contagem regressiva de tarefa importante (ligada na própria tarefa).
  if (contagem) {
    if (contagem.falta <= 0) return { title: ` ⏰ Agora · ${short(contagem.task.title, 18)}`, tooltip: `Está na hora: ${contagem.task.title}` };
    return { title: ` ⏱ ${relogio(contagem.falta)} · ${short(contagem.task.title, 18)}`, tooltip: `Faltam ${relogio(contagem.falta)} para ${contagem.task.title}` };
  }
  if (next) return { title: ` ${short(next.title)}`, tooltip: `Próxima: ${next.title}` };
  return { title: '', tooltip: 'Dito' };
}

// Ações do menu do ícone (Abrir, Foco, Nova tarefa).
export function onTrayAction(cb: (action: string) => void) {
  const t = T();
  if (!t) return () => {};
  let off: (() => void) | null = null;
  t.event.listen('tray-action', (e) => cb(String(e.payload))).then((f) => { off = f; });
  return () => { if (off) off(); };
}

// Janelinha flutuante da contagem regressiva (app de Mac 1.2.6 em diante).
export function fecharJanelaContagem() { call('janela_contagem', { abrir: false }).catch(() => {}); }
let janelaAberta = '';
export function janelaContagem(c: Destaque | null) {
  if (!isDesktop() || window.location.hash.startsWith('#contagem-mini')) return;
  const chave = c ? c.chave : '';
  if (chave === janelaAberta) return;
  janelaAberta = chave;
  if (!c || localStorage.getItem('tempus.mini.fechada') === chave) { fecharJanelaContagem(); return; }
  call('janela_contagem', { abrir: true }).catch(() => {});
}

// ===== Atualização automática do app de Mac (nativo na 1.3.0+; fallback de download na <= 1.2.8) =====
export type InfoAtualizacao = { atual: string; nova: string | null; instalando: boolean; dmgUrl?: string | null };

async function checarMacLegado(): Promise<InfoAtualizacao | null> {
  const cmp = (a: string, b: string) => {
    const pa = a.split('.').map((n) => parseInt(n, 10) || 0);
    const pb = b.split('.').map((n) => parseInt(n, 10) || 0);
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0);
    return 0;
  };
  try {
    const r = await fetch('https://api.github.com/repos/agenciacanal7-stack/Tempus/releases?per_page=15', { cache: 'no-store' });
    if (!r.ok) return { atual: '1.2.8', nova: null, instalando: false };
    const lista = (await r.json()) as { tag_name?: string; draft?: boolean; assets?: { name?: string; browser_download_url?: string }[] }[];
    for (const rel of lista) {
      if (rel.draft || !rel.tag_name?.startsWith('mac-v')) continue;
      const v = rel.tag_name.slice(5);
      const dmg = (rel.assets || []).find((a) => a.name?.endsWith('.dmg') && a.browser_download_url);
      if (dmg?.browser_download_url && cmp(v, '1.2.8') > 0) {
        return { atual: '1.2.8', nova: v, instalando: false, dmgUrl: dmg.browser_download_url };
      }
    }
  } catch { /* sem rede */ }
  return { atual: '1.2.8', nova: null, instalando: false };
}

export async function lerInfoAtualizacao(): Promise<InfoAtualizacao | null> {
  if (!isDesktop()) return null;
  try {
    const r = await call<InfoAtualizacao>('info_atualizacao');
    if (r?.atual) return r;
  } catch { /* Mac <= 1.2.8 */ }
  return checarMacLegado();
}

export async function checarAtualizacao(): Promise<InfoAtualizacao | null> {
  if (!isDesktop()) return null;
  try {
    return await call<InfoAtualizacao>('checar_atualizacao');
  } catch {
    return checarMacLegado();
  }
}

export function instalarAtualizacao(): Promise<unknown> { return call('instalar_atualizacao'); }

export function ouvirDesktop<P>(evento: string, cb: (p: P) => void) {
  const t = T();
  if (!t) return () => {};
  let off: (() => void) | null = null;
  let vivo = true;
  t.event.listen(evento, (e) => cb(e.payload as P)).then((f) => { if (vivo) off = f; else f(); });
  return () => { vivo = false; if (off) off(); };
}
