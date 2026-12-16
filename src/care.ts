import { useEffect, useState } from 'react';
import { useTempus } from './store';
import { notify, once } from './notify';
import { pushOn } from './push';
import { supabase } from './supabase';
import { ymd } from './dates';
import { ehErroRede, enfileirar, estaOffline } from './offline';

export type Care = { kind: string; text: string; doneLabel: string };

const dayKey = () => `tempus.cuidados.${new Date().toDateString()}`;
const times = (s: string) => s.split(',').map((x) => x.trim()).filter((x) => /^\d{1,2}:\d{2}$/.test(x));
const nowHM = () => { const d = new Date(); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };

// Lembretes de água, remédio e comida.
export function useCare() {
  if (!localStorage.getItem('tempus.agua')) localStorage.setItem('tempus.agua', String(Date.now()));
  const { session, settings, addXp } = useTempus();
  const uid = session?.user.id || '';
  const [tick, setTick] = useState(0);
  useEffect(() => { const id = setInterval(() => setTick((t) => t + 1), 30000); return () => clearInterval(id); }, []);

  const checked: string[] = JSON.parse(localStorage.getItem(dayKey()) || '[]');
  const snoozeUntil = Number(localStorage.getItem('tempus.cuidados.soneca') || 0);
  const now = nowHM();
  let pending: Care | null = null;

  if (Date.now() >= snoozeUntil) {
    for (const r of settings.remedios || []) { for (const t of r.horarios) if (t <= now && !checked.includes(`remedio-${r.nome}@${t}`)) { pending = { kind: `remedio-${r.nome}@${t}`, text: `Hora do remédio: ${r.nome}${r.dose ? ` (${r.dose})` : ''}.`, doneLabel: 'Já tomei' }; break; } if (pending) break; }
    if (!pending) for (const t of times(settings.meal_times)) if (t <= now && !checked.includes(`comida-${t}`)) { pending = { kind: `comida-${t}`, text: 'Hora de comer alguma coisa.', doneLabel: 'Já comi' }; break; }
    if (!pending && settings.water_every_min > 0) {
      const last = Number(localStorage.getItem('tempus.agua') || 0);
      if (Date.now() - last > settings.water_every_min * 60000) pending = { kind: 'agua', text: 'Hora de beber água.', doneLabel: `Já bebi ${Math.min(settings.agua_copo_ml || 250, 250)} ml` };
    }
  }

  useEffect(() => {
    if (pushOn()) return;
    if (pending && pending.kind !== 'agua' && once(pending.kind)) notify('Dito', pending.text, pending.kind);
    if (pending?.kind === 'agua' && once(`agua-${Math.floor(Date.now() / (settings.water_every_min * 60000 || 1))}`)) notify('Dito', pending.text, 'agua');
  }, [pending?.kind, tick]);

  const done = async () => {
    if (!pending) return;
    if (pending.kind === 'agua') localStorage.setItem('tempus.agua', String(Date.now()));
    else localStorage.setItem(dayKey(), JSON.stringify([...checked, pending.kind]));
    const dia = ymd(new Date());
    const row: { dia: string; tipo: 'agua' | 'remedio'; ref: string | null; ml: number | null } | null =
      pending.kind === 'agua'
        ? { dia, tipo: 'agua', ref: null, ml: Math.min(settings.agua_copo_ml || 250, 250) }
        : pending.kind.startsWith('remedio-')
          ? { dia, tipo: 'remedio', ref: pending.kind.slice(8), ml: null }
          : null;
    if (row) {
      if (estaOffline()) {
        if (uid) await enfileirar({ uid, tabela: 'cuidados_log', op: 'insert', numId: -Date.now(), dados: { user_id: uid, ...row, created_at: new Date().toISOString() } });
      } else {
        try {
          const { error } = await supabase.from('cuidados_log').insert(row);
          if (error && ehErroRede(error) && uid) await enfileirar({ uid, tabela: 'cuidados_log', op: 'insert', numId: -Date.now(), dados: { user_id: uid, ...row, created_at: new Date().toISOString() } });
        } catch (e) {
          if (ehErroRede(e) && uid) await enfileirar({ uid, tabela: 'cuidados_log', op: 'insert', numId: -Date.now(), dados: { user_id: uid, ...row, created_at: new Date().toISOString() } });
        }
      }
    }
    window.dispatchEvent(new Event('tempus-cuidados'));
    await addXp(2, 'Me cuidei');
    setTick((t) => t + 1);
  };
  const snooze = () => { localStorage.setItem('tempus.cuidados.soneca', String(Date.now() + 15 * 60000)); setTick((t) => t + 1); };
  return { pending, done, snooze };
}
