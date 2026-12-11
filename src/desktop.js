const T = () => window.__TAURI__;
export const isDesktop = () => !!T();
const call = (cmd, args) => (T() ? T().core.invoke(cmd, args) : Promise.resolve(null));
// Login guardado também no disco do Mac (não sai nem reiniciando o computador).
export function saveDesktopSession(s) {
    if (!isDesktop())
        return;
    call('save_session', { data: s ? JSON.stringify({ access_token: s.access_token, refresh_token: s.refresh_token }) : null }).catch(() => { });
}
export async function loadDesktopSession() {
    if (!isDesktop())
        return null;
    try {
        const raw = await call('load_session');
        return raw ? JSON.parse(raw) : null;
    }
    catch {
        return null;
    }
}
// Registra este Mac para receber avisos do servidor, mesmo com a janela fechada.
export async function registerDesktop(upsert) {
    if (!isDesktop())
        return false;
    let id = (await call('get_device').catch(() => null)) || localStorage.getItem('tempus.device');
    if (!id)
        id = crypto.randomUUID();
    localStorage.setItem('tempus.device', id);
    const ok = await upsert(`desktop:${id}`);
    if (ok) {
        await call('set_device', { id }).catch(() => { });
        localStorage.setItem('tempus.push', '1');
    }
    return ok;
}
export function desktopNotify(title, body) {
    T()?.core.invoke('plugin:notification|notify', { options: { title, body } }).catch(() => { });
}
let last = '';
export function setTray(title, tooltip) {
    const t = T();
    if (!t)
        return;
    const key = title + '|' + tooltip;
    if (key === last)
        return;
    last = key;
    t.core.invoke('set_tray', { title, tooltip }).catch(() => { });
}
const mmss = (ms) => {
    const s = Math.max(0, Math.ceil(ms / 1000));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
const short = (s, n = 22) => (s.length > n ? s.slice(0, n - 1) + '…' : s);
// Calcula o texto da barra de menus: timer do foco ou a próxima tarefa de hoje.
export function trayText(tasks, next) {
    let timer = null;
    try {
        timer = JSON.parse(localStorage.getItem('tempus.foco') || 'null');
    }
    catch {
        timer = null;
    }
    if (timer && timer.endAt) {
        const left = timer.endAt - Date.now();
        const task = tasks.find((x) => x.id === timer?.taskId);
        if (left <= 0)
            return { title: ' Tempo! ✓', tooltip: 'Foco terminado. Que tal uma pausa boa?' };
        return { title: ` ${mmss(left)}${task ? ' · ' + short(task.title, 18) : ''}`, tooltip: task ? `Focando: ${task.title}` : 'Focando' };
    }
    if (timer && timer.leftMs && timer.length && timer.leftMs < timer.length * 60000) {
        return { title: ` ⏸ ${mmss(timer.leftMs)}`, tooltip: 'Foco pausado' };
    }
    if (next)
        return { title: ` ${short(next.title)}`, tooltip: `Próxima: ${next.title}` };
    return { title: '', tooltip: 'Tempus' };
}
// Ações do menu do ícone (Abrir, Foco, Nova tarefa).
export function onTrayAction(cb) {
    const t = T();
    if (!t)
        return () => { };
    let off = null;
    t.event.listen('tray-action', (e) => cb(String(e.payload))).then((f) => { off = f; });
    return () => { if (off)
        off(); };
}
