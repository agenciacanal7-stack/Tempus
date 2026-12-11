import { useState } from 'react';
import { useTempus } from '../store';
import { PALETTES, THEME_NAMES, type Mode, type ThemeId } from '../themes';
import { Help } from '../components/Help';
import { askPermission, canNotify, notify } from '../notify';
import { supabase } from '../supabase';
import { toast } from '../components/Toast';

export function Ajustes() {
  const { settings, saveSettings, session } = useTempus();
  const [perm, setPerm] = useState(canNotify());
  const num = (v: string, min: number) => Math.max(min, Number(v) || min);
  return (
    <>
      <h1 className="title">Ajustes</h1>

      <section className="card col">
        <h2 className="h2">Aparência</h2>
        <div className="grid3">
          {(Object.keys(PALETTES) as ThemeId[]).flatMap((id) => (['claro', 'escuro'] as Mode[]).map((m) => {
            const p = PALETTES[id][m];
            const on = settings.theme === id && (settings.auto_mode || settings.mode === m);
            return (
              <button key={id + m} onClick={() => saveSettings({ theme: id, mode: m, auto_mode: false })} aria-pressed={on}
                style={{ background: p.bg, color: p.text, border: `2px solid ${on ? p.primary : p.line}`, borderRadius: 18, padding: 14, textAlign: 'left', display: 'flex', flexDirection: 'column', gap: 8 }}>
                <b>{THEME_NAMES[id]}</b><span style={{ fontSize: 14, color: p.muted }}>{m === 'claro' ? 'Claro' : 'Escuro'}</span>
                <span style={{ display: 'flex', gap: 6 }}>{[p.primary, p.accent, p.soft, p.card].map((c) => <i key={c} style={{ width: 22, height: 22, borderRadius: 99, background: c, border: `1px solid ${p.line}` }} />)}</span>
              </button>
            );
          }))}
        </div>
        <label className="row"><input type="checkbox" checked={settings.auto_mode} onChange={(e) => saveSettings({ auto_mode: e.target.checked })} style={{ width: 22, height: 22 }} />Escurecer sozinho à noite (das 19h às 6h)</label>
        <label className="row"><input type="checkbox" checked={settings.sounds} onChange={(e) => saveSettings({ sounds: e.target.checked })} style={{ width: 22, height: 22 }} />Sons suaves ao concluir</label>
      </section>

      <section className="card col">
        <h2 className="h2">Ritmo do dia</h2>
        <label className="row">Limite de tarefas por dia <input className="input" style={{ width: 90 }} type="number" min={1} value={settings.daily_limit} onChange={(e) => saveSettings({ daily_limit: num(e.target.value, 1) })} /></label>
        <label className="row">Avisar de hiperfoco depois de <input className="input" style={{ width: 90 }} type="number" min={15} step={15} value={settings.hyperfocus_min} onChange={(e) => saveSettings({ hyperfocus_min: num(e.target.value, 15) })} /> min</label>
      </section>

      <section className="card col">
        <div className="row" style={{ gap: 8 }}><h2 className="h2 grow">Cuidados</h2><Help label="Como funcionam os cuidados?">Lembretes gentis de água, remédio e comida. Para desligar a água, coloque 0. Horários separados por vírgula, como 08:00, 20:00.</Help></div>
        <label className="row">Água a cada <input className="input" style={{ width: 90 }} type="number" min={0} value={settings.water_every_min} onChange={(e) => saveSettings({ water_every_min: Math.max(0, Number(e.target.value) || 0) })} /> min</label>
        <label className="col">Remédio nos horários<input className="input" value={settings.meds_times} onChange={(e) => saveSettings({ meds_times: e.target.value })} placeholder="08:00, 20:00" /></label>
        <label className="col">Comer nos horários<input className="input" value={settings.meal_times} onChange={(e) => saveSettings({ meal_times: e.target.value })} placeholder="12:30, 19:30" /></label>
      </section>

      <section className="card col">
        <div className="row" style={{ gap: 8 }}><h2 className="h2 grow">Notificações</h2><Help label="Como recebo notificações?">No Mac: no Safari, use Arquivo e depois Adicionar ao Dock. No iPhone: no Safari, toque em Compartilhar e depois em Adicionar à Tela de Início. Abra o Tempus por esse ícone e ative aqui.</Help></div>
        {perm ? (
          <div className="row"><span className="grow">Notificações ativas.</span><button className="btn" onClick={() => notify('Tempus', 'Teste: está funcionando!')}>Testar</button></div>
        ) : (
          <button className="btn primary" style={{ alignSelf: 'flex-start' }} onClick={async () => { const p = await askPermission(); setPerm(p === 'granted'); toast(p === 'granted' ? 'Notificações ativas' : 'Notificações bloqueadas no navegador'); }}>Ativar notificações</button>
        )}
      </section>

      <section className="card row">
        <span className="grow muted">Conta: {session?.user.email}</span>
        <button className="btn ghost" onClick={() => supabase.auth.signOut()}>Sair</button>
      </section>
    </>
  );
}
