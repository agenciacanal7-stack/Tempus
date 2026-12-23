// Ponte com o app de desktop (Tauri). No navegador comum, nada disso roda.
import type { Task } from './store';
import { relogio, type Contagem, type Destaque } from './alertas';
import { supabase } from './supabase';
import { comPrazo } from './aberturaSegura';
import { lerItemConta, removerItemConta, salvarItemConta } from './storageConta';
import { registrarDispositivoNoServidor, validarPayloadPushRecebido } from './notificacoesSeguras';
import {
  carregarSessaoNativaSegura,
  ehAmbienteNativo,
  limparSessaoNativaSegura,
  salvarSessaoNativaSegura,
} from './sessaoSegura';

type TauriWin = { __TAURI__?: { core: { invoke: (cmd: string, args?: Record<string, unknown>) => Promise<unknown> }; event: { listen: (ev: string, cb: (e: { payload: unknown }) => void) => Promise<() => void> } } };
const T = () => (window as unknown as TauriWin).__TAURI__;

export const isDesktop = () => !!T();

const call = <R,>(cmd: string, args?: Record<string, unknown>) => (T() ? (T()!.core.invoke(cmd, args) as Promise<R>) : Promise.resolve(null as R));

// Armazenamento seguro de sessão nas plataformas nativas (Keychain no Mac/iOS, Keystore no Android).
// Sem fallback para Preferences, estado.json ou localStorage.
// Aguarda a confirmação do cofre antes de considerar a sessão persistida.
// Coalesce eventos duplicados do SDK (INITIAL_SESSION/SIGNED_IN), sem salvar
// uma versão antiga depois de uma renovação. A fila é apenas em memória.
let pendente: { access: string; refresh: string; promise: Promise<boolean> } | null = null;
let filaCofre: Promise<unknown> = Promise.resolve();
let epocaCofre = 0;
export function saveDesktopSession(
  s: { access_token: string; refresh_token: string; uid?: string; user?: { id?: string }; expires_at?: number | null } | null,
): Promise<boolean> {
  if (!ehAmbienteNativo()) return Promise.resolve(true);
  if (!s) {
    pendente = null;
    epocaCofre++;
    const p = filaCofre.then(() => limparSessaoNativaSegura()).catch(() => false);
    filaCofre = p;
    return comPrazo(() => p, 4000).catch(() => false);
  }
  if (!s.access_token || !s.refresh_token) return Promise.resolve(false);
  if (pendente?.access === s.access_token && pendente.refresh === s.refresh_token) return pendente.promise;
  const epoca = epocaCofre;
  const p = filaCofre.then(async () => epoca === epocaCofre && (await salvarSessaoNativaSegura({
    uid: s.uid || s.user?.id,
    access_token: s.access_token,
    refresh_token: s.refresh_token,
    expires_at: s.expires_at ?? null,
  })).ok).catch(() => false);
  // Não iniciar outra escrita em paralelo se a ponte não respondeu ao prazo.
  filaCofre = p;
  const promise = comPrazo(() => p, 4000).catch(() => false);
  const atual = { access: s.access_token, refresh: s.refresh_token, promise };
  pendente = atual;
  void p.finally(() => { if (pendente === atual) pendente = null; });
  return promise;
}
export class CofreSessaoIndisponivel extends Error {
  constructor() { super('Cofre seguro de sessão indisponível.'); this.name = 'CofreSessaoIndisponivel'; }
}
export async function loadDesktopSession(): Promise<{ access_token: string; refresh_token: string; uid?: string; expires_at?: number | null } | null> {
  if (!ehAmbienteNativo()) return null;
  const r = await carregarSessaoNativaSegura();
  if (r.indisponivel) throw new CofreSessaoIndisponivel();
  return r.sessao
    ? {
        access_token: r.sessao.access_token,
        refresh_token: r.sessao.refresh_token,
        uid: r.sessao.uid,
        expires_at: r.sessao.expires_at,
      }
    : null;
}

// Informa ao processo nativo do Desktop apenas a configuração pública do Supabase Auth (URL e anon key)
// para renovação oficial de sessão em segundo plano quando a janela estiver fechada.
export function configurarAuthDesktop(url: string, anonKey: string) {
  if (!isDesktop() || !url || !anonKey) return;
  call('set_auth_config', { url, anonKey }).catch(() => {});
}

export type RespostaRenovacaoDesktop = {
  status: 'refreshed' | 'still_valid' | 'no_session' | 'backoff' | 'network_error' | 'revoked' | 'storage_unavailable' | 'discarded';
  uid?: string | null;
  expires_at?: number | null;
};

export async function renovarSessaoDesktopCoordenada(force = false): Promise<RespostaRenovacaoDesktop> {
  if (!isDesktop()) return { status: 'no_session' };
  try {
    const r = await call<RespostaRenovacaoDesktop>('refresh_session_coordinated', { force });
    return r || { status: 'network_error' };
  } catch (e) {
    // App Mac antigo (sem o coordenador nativo): renova pelo próprio navegador embutido,
    // para a sessão não expirar após 1 hora.
    const msg = String((e as { message?: unknown })?.message ?? e ?? '').toLowerCase();
    if (/not found|not allowed|unknown|undefined|nao encontrado/.test(msg)) {
      try {
        const { data, error } = await supabase.auth.refreshSession();
        if (!error && data.session) return { status: 'refreshed', uid: data.session.user.id, expires_at: data.session.expires_at ?? null };
      } catch { /* cai no retorno abaixo */ }
    }
    return { status: 'network_error' };
  }
}

// Registra este Mac para receber avisos do servidor, com ID isolado por conta e rotação em caso de colisão (M3).
export async function registerDesktop(upsert?: (endpoint: string) => Promise<boolean>) {
  if (!isDesktop()) return false;
  let id = lerItemConta('tempus.device');
  if (!id) id = crypto.randomUUID();

  const tentarRegistrar = async (deviceId: string): Promise<{ ok: boolean; colisao?: boolean }> => {
    const endpoint = `desktop:${deviceId}`;
    if (upsert) {
      return { ok: await upsert(endpoint) };
    }
    const { data } = await supabase.auth.getSession();
    const accessToken = data.session?.access_token || '';
    if (!accessToken) return { ok: false };
    const res = await registrarDispositivoNoServidor({ endpoint, p256dh: '-', auth: '-' }, accessToken);
    return { ok: res.ok, colisao: res.code === 'ENDPOINT_COLLISION' };
  };

  let res = await tentarRegistrar(id);
  if (!res.ok && res.colisao) {
    // Colisão com conta anterior no mesmo Mac: gera novo ID exclusivo para esta conta e tenta uma vez.
    id = crypto.randomUUID();
    res = await tentarRegistrar(id);
  }

  if (res.ok) {
    salvarItemConta('tempus.device', id);
    await call('set_device', { id }).catch(() => {});
    salvarItemConta('tempus.push', '1');
  } else {
    removerItemConta('tempus.push');
  }
  return res.ok;
}

// Garante a permissão de notificação do macOS para o app.
async function permissaoMac() {
  try {
    const ok = await call<boolean>('plugin:notification|is_permission_granted');
    if (!ok) await call('plugin:notification|request_permission');
  } catch { /* segue */ }
}

export async function limparDispositivoDesktop(): Promise<void> {
  if (!isDesktop()) return;
  await call('clear_device').catch(() => {});
}

// Segunda via dos avisos: além do vigia do app (Rust), a própria tela também busca a fila.
// Quem buscar primeiro mostra; a fila é apagada ao ler, então nunca aparece repetido.
// Verifica titularidade da conta antes e depois do fetch para descartar avisos atrasados em troca de conta/logout.
let vigiando = false;
export function vigiarAvisosDesktop() {
  if (!isDesktop() || vigiando) return;
  vigiando = true;
  permissaoMac();
  const buscar = async () => {
    const id = lerItemConta('tempus.device');
    if (!id) return;
    try {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      const uidAntes = data.session?.user?.id;
      if (!token || !uidAntes) return;
      const r = await fetch('/api/avisos', {
        cache: 'no-store',
        headers: {
          Authorization: `Bearer ${token}`,
          'X-Dito-Device': id,
        },
      });
      if (!r.ok) return;
      const j = await r.json();
      const { data: depois } = await supabase.auth.getSession();
      const uidDepois = depois.session?.user?.id;
      if (!uidDepois || uidDepois !== uidAntes) return;
      for (const a of (j.avisos || []) as { uid?: string; escopo?: string; title: string; body: string }[]) {
        const v = validarPayloadPushRecebido({ uid: a.uid, escopo: a.escopo || 'individual', title: a.title, body: a.body }, uidDepois);
        if (!v.aceitar) continue;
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
  const t = T();
  if (!t) return;
  t.core.invoke('alertar', { title, body }).catch(() => {
    t.core.invoke('plugin:notification|notify', { options: { title, body } }).catch(() => {});
    t.core.invoke('alertar_extras').catch(() => {});
  });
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
  try { timer = JSON.parse(lerItemConta('tempus.foco') || 'null'); } catch { timer = null; }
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
export const CHAVE_MINI_DESTAQUE = 'tempus.mini.destaque';
export const CHAVE_MINI_FECHADA = 'tempus.mini.fechada';
export const CANAL_MINI_CONTAGEM = 'dito-contagem-mini';
let canalMini: BroadcastChannel | null = null;
let ouvinteMiniAtivo = false;
let fechadaLocal = '';

function garantirCanalMini(): BroadcastChannel | null {
  try {
    if (typeof BroadcastChannel === 'undefined') return null;
    if (!canalMini) canalMini = new BroadcastChannel(CANAL_MINI_CONTAGEM);
    return canalMini;
  } catch {
    return null;
  }
}

function lerMiniFechada(): string {
  if (fechadaLocal) return fechadaLocal;
  try {
    const direta = localStorage.getItem(CHAVE_MINI_FECHADA) || '';
    if (direta) return direta;
  } catch { /* ignora */ }
  return lerItemConta(CHAVE_MINI_FECHADA) || '';
}

function marcarMiniFechada(chave: string) {
  fechadaLocal = chave;
  try {
    localStorage.setItem(CHAVE_MINI_FECHADA, chave);
  } catch { /* ignora */ }
  try {
    salvarItemConta(CHAVE_MINI_FECHADA, chave);
  } catch { /* ignora */ }
}

function iniciarOuvinteMainMini() {
  if (ouvinteMiniAtivo || !isDesktop() || window.location.hash.startsWith('#contagem-mini')) return;
  ouvinteMiniAtivo = true;
  const processarFechamento = (chaveRaw?: string) => {
    const chave = typeof chaveRaw === 'string' && chaveRaw ? chaveRaw : janelaAberta;
    if (chave) marcarMiniFechada(chave);
    janelaAberta = chave || '';
    fecharJanelaContagem();
  };
  const bc = garantirCanalMini();
  if (bc) {
    bc.addEventListener('message', (ev) => {
      const msg = ev.data as { acao?: string; chave?: string } | null;
      if (msg && msg.acao === 'fechar') processarFechamento(msg.chave);
    });
  }
  window.addEventListener('storage', (e) => {
    if (e.key === CHAVE_MINI_FECHADA && e.newValue) {
      processarFechamento(e.newValue);
    }
  });
}

function publicarContagemMini(c: Destaque | null) {
  try {
    const bc = garantirCanalMini();
    if (c) {
      const payload = {
        chave: c.chave,
        titulo: c.titulo,
        hora: c.hora,
        inicio: c.inicio,
        fim: c.fim,
        foco: c.foco,
        atualizadoEm: Date.now(),
      };
      localStorage.setItem(CHAVE_MINI_DESTAQUE, JSON.stringify(payload));
      bc?.postMessage(payload);
    } else {
      localStorage.removeItem(CHAVE_MINI_DESTAQUE);
      bc?.postMessage(null);
    }
  } catch { /* ignora se storage bloqueado */ }
}

export function fecharJanelaContagem() { call('janela_contagem', { abrir: false }).catch(() => {}); }
let janelaAberta = '';
export function janelaContagem(c: Destaque | null) {
  if (!isDesktop() || window.location.hash.startsWith('#contagem-mini')) return;
  iniciarOuvinteMainMini();
  publicarContagemMini(c);
  const chave = c ? c.chave : '';
  const fechada = lerMiniFechada();
  if (!c || (fechada && fechada === chave)) {
    if (janelaAberta !== '__fechada__') {
      janelaAberta = '__fechada__';
      fecharJanelaContagem();
    }
    return;
  }
  if (chave === janelaAberta) return;
  janelaAberta = chave;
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
