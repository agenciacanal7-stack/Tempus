import { useCallback, useEffect, useState } from 'react';
import { supabase } from './supabase';
import { useTempus, type Remedio } from './store';
import { ymd } from './dates';
import { ehErroRede, enfileirar, estaOffline, lerCache, salvarCache, temPendenciasTabela } from './offline';

export type Log = { id: number; tipo: 'agua' | 'remedio' | 'comida'; ref: string | null; ml: number | null; created_at: string };
export type Dose = { key: string; nome: string; dose: string; hora: string; tomado: Log | null };

// Intervalo entre lembretes de água para bater a meta entre 8h e 22h.
export function intervaloAgua(meta: number, copo: number) {
  const copos = Math.max(1, Math.ceil(meta / Math.max(50, copo)));
  return Math.max(20, Math.round((14 * 60) / copos));
}

export const DIAS_SEMANA = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
// O remédio vale neste dia da semana? Sem dias escolhidos = todo dia.
export const tomaNoDia = (r: Remedio, data: Date) => !r.dias || !r.dias.length || r.dias.includes(data.getDay());
export function nomeDias(dias?: number[]) {
  if (!dias || !dias.length || dias.length === 7) return 'Todo dia';
  const s = [...dias].sort();
  if (s.join() === '1,2,3,4,5') return 'Dias úteis';
  if (s.join() === '0,6') return 'Fim de semana';
  return s.map((d) => DIAS_SEMANA[d]).join(', ');
}
// Remédios de um dia qualquer (para a Agenda).
export function remediosDoDia(remedios: Remedio[], data: Date) {
  const out: { key: string; nome: string; dose: string; hora: string }[] = [];
  for (const r of remedios) if (r.nome && tomaNoDia(r, data)) for (const h of r.horarios || []) out.push({ key: `${r.nome}@${h}`, nome: r.nome, dose: r.dose, hora: h });
  return out.sort((a, b) => a.hora.localeCompare(b.hora));
}

export function dosesDoDia(remedios: Remedio[], logs: Log[], data = new Date()): Dose[] {
  const out: Dose[] = [];
  for (const r of remedios) if (r.nome && tomaNoDia(r, data)) for (const h of r.horarios || []) {
    const key = `${r.nome}@${h}`;
    out.push({ key, nome: r.nome, dose: r.dose, hora: h, tomado: logs.find((l) => l.tipo === 'remedio' && l.ref === key) || null });
  }
  return out.sort((a, b) => a.hora.localeCompare(b.hora));
}

// Registro de hoje: água bebida e remédios tomados (com suporte completo offline + sync).
export function useCuidados() {
  const { session, settings, addXp } = useTempus();
  const uid = session?.user.id || '';
  const [logs, setLogs] = useState<Log[]>([]);
  const dia = ymd(new Date());
  const cacheChave = uid ? `${uid}:cuidados:${dia}` : '';

  const atualizarLogs = useCallback((fn: (prev: Log[]) => Log[]) => {
    setLogs((prev) => {
      const next = fn(prev);
      if (cacheChave) salvarCache(cacheChave, next);
      return next;
    });
  }, [cacheChave]);

  useEffect(() => {
    if (!cacheChave) return;
    let ativo = true;
    lerCache<Log[]>(cacheChave).then((cached) => {
      if (ativo && cached) setLogs((prev) => (prev.length ? prev : cached));
    });
    return () => { ativo = false; };
  }, [cacheChave]);

  const carregar = useCallback(async () => {
    if (!uid) return;
    if (estaOffline()) {
      const cached = await lerCache<Log[]>(cacheChave);
      if (cached) setLogs(cached);
      return;
    }
    try {
      if (await temPendenciasTabela(uid, 'cuidados_log')) {
        const cached = await lerCache<Log[]>(cacheChave);
        if (cached) setLogs(cached);
        return;
      }
      const { data, error } = await supabase.from('cuidados_log').select('id,tipo,ref,ml,created_at').eq('dia', dia).order('created_at');
      if (!error && data) {
        const lista = data as Log[];
        setLogs(lista);
        salvarCache(cacheChave, lista);
      }
    } catch {
      const cached = await lerCache<Log[]>(cacheChave);
      if (cached) setLogs(cached);
    }
  }, [uid, dia, cacheChave]);

  useEffect(() => {
    carregar();
    const on = () => carregar();
    window.addEventListener('focus', on);
    window.addEventListener('tempus-cuidados', on);
    window.addEventListener('tempus-recarregar', on);
    // Marcou no outro aparelho? Em até 1 min some daqui também.
    const id = setInterval(() => { if (document.visibilityState === 'visible') carregar(); }, 60000);
    return () => {
      window.removeEventListener('focus', on);
      window.removeEventListener('tempus-cuidados', on);
      window.removeEventListener('tempus-recarregar', on);
      clearInterval(id);
    };
  }, [carregar]);

  const registrar = async (tipo: Log['tipo'], ref: string | null, ml: number | null) => {
    const tempId = -(Date.now() * 100 + Math.floor(Math.random() * 100));
    const now = new Date().toISOString();
    const local: Log = { id: tempId, tipo, ref, ml, created_at: now };
    atualizarLogs((l) => [...l, local]);

    const payload = { user_id: uid, dia, tipo, ref, ml, created_at: now };
    if (estaOffline()) {
      if (uid) await enfileirar({ uid, tabela: 'cuidados_log', op: 'insert', numId: tempId, dados: payload });
    } else {
      try {
        const { data, error } = await supabase.from('cuidados_log').insert({ dia, tipo, ref, ml }).select('id,tipo,ref,ml,created_at').single();
        if (error) {
          if (ehErroRede(error) && uid) await enfileirar({ uid, tabela: 'cuidados_log', op: 'insert', numId: tempId, dados: payload });
        } else if (data) {
          atualizarLogs((l) => l.map((x) => (x.id === tempId ? (data as Log) : x)));
        }
      } catch (e) {
        if (ehErroRede(e) && uid) await enfileirar({ uid, tabela: 'cuidados_log', op: 'insert', numId: tempId, dados: payload });
      }
    }
    window.dispatchEvent(new Event('tempus-cuidados'));
    await addXp(2, 'Me cuidei');
  };

  const apagar = async (id: number) => {
    atualizarLogs((l) => l.filter((x) => x.id !== id));
    if (id < 0 || estaOffline()) {
      if (uid) await enfileirar({ uid, tabela: 'cuidados_log', op: 'delete', numId: id });
    } else {
      try {
        const { error } = await supabase.from('cuidados_log').delete().eq('id', id);
        if (error && ehErroRede(error) && uid) await enfileirar({ uid, tabela: 'cuidados_log', op: 'delete', numId: id });
      } catch (e) {
        if (ehErroRede(e) && uid) await enfileirar({ uid, tabela: 'cuidados_log', op: 'delete', numId: id });
      }
    }
    window.dispatchEvent(new Event('tempus-cuidados'));
  };

  const agua = logs.filter((l) => l.tipo === 'agua').reduce((a, l) => a + (l.ml || 0), 0);
  useEffect(() => {
    const ult = [...logs].reverse().find((l) => l.tipo === 'agua');
    const tom = JSON.stringify({ dia, keys: logs.filter((l) => l.tipo === 'remedio').map((l) => l.ref).sort() });
    if (localStorage.getItem('tempus.remedios.tomados') !== tom) { localStorage.setItem('tempus.remedios.tomados', tom); window.dispatchEvent(new Event('tempus-remedios')); }
    localStorage.setItem('tempus.agua.hoje', JSON.stringify({ dia, ml: agua, meta: settings.agua_meta_ml || 0, recipiente: settings.agua_copo_ml || 250, ultimo: ult ? ult.created_at : null }));
  }, [logs, agua, dia, settings.agua_meta_ml, settings.agua_copo_ml]);
  const doses = dosesDoDia(settings.remedios || [], logs);
  const beber = (ml?: number) => registrar('agua', null, ml || settings.agua_copo_ml || 250);
  const desbeber = () => { const ult = [...logs].reverse().find((l) => l.tipo === 'agua'); if (ult) apagar(ult.id); };
  const tomar = (d: Dose) => (d.tomado ? apagar(d.tomado.id) : registrar('remedio', d.key, null));
  return { logs, agua, meta: settings.agua_meta_ml || 2000, copo: settings.agua_copo_ml || 250, doses, beber, desbeber, tomar };
}
