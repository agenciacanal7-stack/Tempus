import { useEffect, useState } from 'react';
import { useTempus } from './store';
import { notify, once } from './notify';
import { pushOn } from './push';
import { supabase } from './supabase';
import { ymd } from './dates';
import { ehErroRede, enfileirar, estaOffline } from './offline';
import {
  lerItemConta,
  obterGeracaoStorageConta,
  obterUidStorageConta,
  salvarItemConta,
} from './storageConta';

export type Care = { kind: string; text: string; doneLabel: string };

const dayKey = () => `tempus.cuidados.${new Date().toDateString()}`;
const times = (s: string) => s.split(',').map((x) => x.trim()).filter((x) => /^\d{1,2}:\d{2}$/.test(x));
const nowHM = () => { const d = new Date(); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };

// Lembretes de água, remédio e comida, isolados por conta validada (A1 — 1.6.2).
export function useCare() {
  const { session, settings, addXp } = useTempus();
  const uid = session?.user.id || '';
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!uid) return;
    if (!lerItemConta('tempus.agua', uid)) {
      salvarItemConta('tempus.agua', String(Date.now()), uid);
    }
    const id = setInterval(() => setTick((t) => t + 1), 30000);
    const onConta = () => setTick((t) => t + 1);
    window.addEventListener('tempus-conta-mudou', onConta);
    return () => {
      clearInterval(id);
      window.removeEventListener('tempus-conta-mudou', onConta);
    };
  }, [uid]);

  let checked: string[] = [];
  if (uid) {
    try { checked = JSON.parse(lerItemConta(dayKey(), uid) || '[]'); } catch { checked = []; }
  }
  const snoozeUntil = uid ? Number(lerItemConta('tempus.cuidados.soneca', uid) || 0) : 0;
  const now = nowHM();
  let pending: Care | null = null;

  if (uid && Date.now() >= snoozeUntil) {
    for (const r of settings.remedios || []) { for (const t of r.horarios) if (t <= now && !checked.includes(`remedio-${r.nome}@${t}`)) { pending = { kind: `remedio-${r.nome}@${t}`, text: `Hora do remédio: ${r.nome}${r.dose ? ` (${r.dose})` : ''}.`, doneLabel: 'Já tomei' }; break; } if (pending) break; }
    if (!pending) for (const t of times(settings.meal_times)) if (t <= now && !checked.includes(`comida-${t}`)) { pending = { kind: `comida-${t}`, text: 'Hora de comer alguma coisa.', doneLabel: 'Já comi' }; break; }
    if (!pending && settings.water_every_min > 0) {
      const last = Number(lerItemConta('tempus.agua', uid) || 0);
      if (last > 0 && Date.now() - last > settings.water_every_min * 60000) pending = { kind: 'agua', text: 'Hora de beber água.', doneLabel: `Já bebi ${Math.min(settings.agua_copo_ml || 250, 250)} ml` };
    }
  }

  useEffect(() => {
    if (!uid || pushOn()) return;
    if (pending && pending.kind !== 'agua' && once(pending.kind)) notify('Dito', pending.text, pending.kind);
    if (pending?.kind === 'agua' && once(`agua-${Math.floor(Date.now() / (settings.water_every_min * 60000 || 1))}`)) notify('Dito', pending.text, 'agua');
  }, [uid, pending?.kind, tick]);

  const done = async () => {
    if (!pending || !uid) return;
    const geracao = obterGeracaoStorageConta();
    if (obterUidStorageConta() !== uid) return;
    if (pending.kind === 'agua') salvarItemConta('tempus.agua', String(Date.now()), uid);
    else salvarItemConta(dayKey(), JSON.stringify([...checked, pending.kind]), uid);
    const dia = ymd(new Date());
    const row: { dia: string; tipo: 'agua' | 'remedio'; ref: string | null; ml: number | null } | null =
      pending.kind === 'agua'
        ? { dia, tipo: 'agua', ref: null, ml: Math.min(settings.agua_copo_ml || 250, 250) }
        : pending.kind.startsWith('remedio-')
          ? { dia, tipo: 'remedio', ref: pending.kind.slice(8), ml: null }
          : null;
    if (row) {
      if (estaOffline()) {
        if (obterUidStorageConta() === uid && obterGeracaoStorageConta() === geracao) {
          await enfileirar({ uid, tabela: 'cuidados_log', op: 'insert', numId: -Date.now(), dados: { user_id: uid, ...row, created_at: new Date().toISOString() } });
        }
      } else {
        try {
          const { error } = await supabase.from('cuidados_log').insert(row);
          if (error && ehErroRede(error) && obterUidStorageConta() === uid && obterGeracaoStorageConta() === geracao) {
            await enfileirar({ uid, tabela: 'cuidados_log', op: 'insert', numId: -Date.now(), dados: { user_id: uid, ...row, created_at: new Date().toISOString() } });
          }
        } catch (e) {
          if (ehErroRede(e) && obterUidStorageConta() === uid && obterGeracaoStorageConta() === geracao) {
            await enfileirar({ uid, tabela: 'cuidados_log', op: 'insert', numId: -Date.now(), dados: { user_id: uid, ...row, created_at: new Date().toISOString() } });
          }
        }
      }
    }
    if (obterUidStorageConta() !== uid || obterGeracaoStorageConta() !== geracao) return;
    window.dispatchEvent(new Event('tempus-cuidados'));
    await addXp(2, 'Me cuidei');
    setTick((t) => t + 1);
  };
  const snooze = () => {
    if (!uid) return;
    salvarItemConta('tempus.cuidados.soneca', String(Date.now() + 15 * 60000), uid);
    setTick((t) => t + 1);
  };
  return { pending, done, snooze };
}
