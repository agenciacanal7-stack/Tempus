import { useCallback, useEffect, useState } from 'react';
import { supabase } from './supabase';
import { useTempus, type Remedio } from './store';
import { ymd } from './dates';

export type Log = { id: number; tipo: 'agua' | 'remedio' | 'comida'; ref: string | null; ml: number | null; created_at: string };
export type Dose = { key: string; nome: string; dose: string; hora: string; tomado: Log | null };

// Intervalo entre lembretes de água para bater a meta entre 8h e 22h.
export function intervaloAgua(meta: number, copo: number) {
  const copos = Math.max(1, Math.ceil(meta / Math.max(50, copo)));
  return Math.max(20, Math.round((14 * 60) / copos));
}

export function dosesDoDia(remedios: Remedio[], logs: Log[]): Dose[] {
  const out: Dose[] = [];
  for (const r of remedios) for (const h of r.horarios) {
    const key = `${r.nome}@${h}`;
    out.push({ key, nome: r.nome, dose: r.dose, hora: h, tomado: logs.find((l) => l.tipo === 'remedio' && l.ref === key) || null });
  }
  return out.sort((a, b) => a.hora.localeCompare(b.hora));
}

// Registro de hoje: água bebida e remédios tomados.
export function useCuidados() {
  const { session, settings, addXp } = useTempus();
  const [logs, setLogs] = useState<Log[]>([]);
  const dia = ymd(new Date());
  const carregar = useCallback(async () => {
    if (!session) return;
    const { data } = await supabase.from('cuidados_log').select('id,tipo,ref,ml,created_at').eq('dia', dia).order('created_at');
    if (data) setLogs(data as Log[]);
  }, [session, dia]);
  useEffect(() => {
    carregar();
    const on = () => carregar();
    window.addEventListener('focus', on);
    window.addEventListener('tempus-cuidados', on);
    return () => { window.removeEventListener('focus', on); window.removeEventListener('tempus-cuidados', on); };
  }, [carregar]);

  const registrar = async (tipo: Log['tipo'], ref: string | null, ml: number | null) => {
    const { data } = await supabase.from('cuidados_log').insert({ dia, tipo, ref, ml }).select('id,tipo,ref,ml,created_at').single();
    if (data) setLogs((l) => [...l, data as Log]);
    window.dispatchEvent(new Event('tempus-cuidados'));
    await addXp(2, 'Me cuidei');
  };
  const apagar = async (id: number) => {
    setLogs((l) => l.filter((x) => x.id !== id));
    await supabase.from('cuidados_log').delete().eq('id', id);
    window.dispatchEvent(new Event('tempus-cuidados'));
  };

  const agua = logs.filter((l) => l.tipo === 'agua').reduce((a, l) => a + (l.ml || 0), 0);
  useEffect(() => {
    const ult = [...logs].reverse().find((l) => l.tipo === 'agua');
    localStorage.setItem('tempus.agua.hoje', JSON.stringify({ dia, ml: agua, meta: settings.agua_meta_ml || 0, recipiente: settings.agua_copo_ml || 250, ultimo: ult ? ult.created_at : null }));
  }, [logs, agua, dia, settings.agua_meta_ml, settings.agua_copo_ml]);
  const doses = dosesDoDia(settings.remedios || [], logs);
  const beber = (ml?: number) => registrar('agua', null, ml || settings.agua_copo_ml || 250);
  const desbeber = () => { const ult = [...logs].reverse().find((l) => l.tipo === 'agua'); if (ult) apagar(ult.id); };
  const tomar = (d: Dose) => (d.tomado ? apagar(d.tomado.id) : registrar('remedio', d.key, null));
  return { logs, agua, meta: settings.agua_meta_ml || 2000, copo: settings.agua_copo_ml || 250, doses, beber, desbeber, tomar };
}
