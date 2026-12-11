import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTempus, openTasks } from '../store';
import { supabase } from '../supabase';
import { toast } from './Toast';
import { shortDate, today } from '../dates';
import type { Ditado } from './Mic';

export type Proposta = { titulo: string; data: string; hora: string; duracao_min: number; repetir: string; essencial: boolean; notas: string; sugerido?: boolean; on: boolean };

const REP: Record<string, string> = { diario: 'Todo dia', dias_uteis: 'Dias úteis', semanal: 'Toda semana' };

async function toBase64(b: Blob) {
  const buf = new Uint8Array(await b.arrayBuffer());
  let s = '';
  for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return btoa(s);
}

// Pede para a IA transcrever, separar e encaixar na agenda. Depois a pessoa revisa.
export function Organizar({ ditado, onClose, fallback }: { ditado: Ditado; onClose: () => void; fallback: (text: string) => Promise<void> }) {
  const { tasks, events, settings, addTask } = useTempus();
  const [estado, setEstado] = useState<'pensando' | 'pronto' | 'erro'>('pensando');
  const [erro, setErro] = useState('');
  const [transcricao, setTranscricao] = useState('');
  const [plano, setPlano] = useState('');
  const [itens, setItens] = useState<Proposta[]>([]);
  const [salvando, setSalvando] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const d0 = today();
        const busy = [
          ...openTasks(tasks).filter((t) => t.due_date && t.due_date >= d0).map((t) => `${t.due_date} ${t.due_time ? t.due_time.slice(0, 5) : '(sem hora)'} ${t.minutes ? t.minutes + 'min' : ''} tarefa: ${t.title}${t.essential ? ' [essencial]' : ''}`),
          ...events.map((e) => `${e.date} ${e.time || '(dia todo)'}${e.end ? '-' + e.end : ''} compromisso: ${e.title}`),
        ].sort().slice(0, 150).join('\n');
        const { data } = await supabase.auth.getSession();
        const body: Record<string, unknown> = { texto: ditado.text, agenda: busy, limite: settings.daily_limit };
        if (ditado.audio && ditado.audio.size > 1000 && ditado.audio.size < 15_000_000) { body.audio = await toBase64(ditado.audio); body.mime = ditado.audio.type; }
        const r = await fetch('/api/organizar', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${data.session?.access_token}` }, body: JSON.stringify(body) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.erro || `Erro ${r.status}`);
        setTranscricao(j.transcricao || ditado.text);
        setPlano(j.plano || '');
        setItens((j.tarefas || []).map((t: Proposta) => ({ ...t, on: true })));
        setEstado('pronto');
      } catch (e) {
        setErro((e as Error).message);
        setEstado('erro');
      }
    })();
  }, []);

  const set = (i: number, p: Partial<Proposta>) => setItens((xs) => xs.map((x, k) => (k === i ? { ...x, ...p } : x)));

  const salvar = async () => {
    const escolhidas = itens.filter((x) => x.on && x.titulo.trim());
    if (!escolhidas.length) return onClose();
    setSalvando(true);
    try {
      for (const t of escolhidas) {
        await addTask(t.titulo, {
          title: t.titulo.trim(), due_date: t.data || null, due_time: t.hora || null, minutes: t.duracao_min || null,
          essential: t.essencial, notes: t.notas || null, repeat: t.repetir || null, source: 'voz',
        });
      }
      toast(`${escolhidas.length} ${escolhidas.length === 1 ? 'tarefa anotada' : 'tarefas anotadas'}`);
      onClose();
    } catch (e) {
      toast(`Não consegui salvar: ${(e as Error).message}`);
    } finally { setSalvando(false); }
  };

  return createPortal(
    <div className="overlay" onClick={onClose}>
      <div className="modal" role="dialog" aria-label="Organizar o que você falou" style={{ maxWidth: 640 }} onClick={(e) => e.stopPropagation()}>
        {estado === 'pensando' && (
          <>
            <h2 className="h2">Organizando o que você falou…</h2>
            <div className="small muted">A IA está escrevendo direitinho, separando as tarefas e encaixando na sua agenda.</div>
            {ditado.text && <div className="helpbox" style={{ whiteSpace: 'pre-line', maxWidth: 'none', maxHeight: 200, overflow: 'auto' }}>{ditado.text}</div>}
            <div className="bar" style={{ display: 'block', overflow: 'hidden' }}><span style={{ display: 'block', width: '40%', height: '100%', background: 'var(--primary)', borderRadius: 99, animation: 'load 1.2s ease-in-out infinite' }} /></div>
          </>
        )}

        {estado === 'erro' && (
          <>
            <h2 className="h2">A IA não conseguiu agora</h2>
            <div className="small muted">{erro}</div>
            {ditado.text && <div className="helpbox" style={{ whiteSpace: 'pre-line', maxWidth: 'none' }}>{ditado.text}</div>}
            <div className="row">
              {ditado.text && <button type="button" className="btn primary" onClick={async () => { await fallback(ditado.text); onClose(); }}>Separar do jeito simples</button>}
              <button type="button" className="btn ghost" onClick={onClose}>Cancelar</button>
            </div>
          </>
        )}

        {estado === 'pronto' && (
          <>
            <h2 className="h2">{itens.length} {itens.length === 1 ? 'tarefa' : 'tarefas'} para revisar</h2>
            {plano && <div className="helpbox" style={{ maxWidth: 'none' }}>✦ {plano}</div>}
            <div className="col" style={{ gap: 10 }}>
              {itens.map((t, i) => (
                <div key={i} className="card col" style={{ gap: 8, padding: 12, opacity: t.on ? 1 : 0.5, boxShadow: 'none', border: '1px solid var(--line)' }}>
                  <div className="row" style={{ gap: 8, flexWrap: 'nowrap' }}>
                    <input type="checkbox" checked={t.on} onChange={(e) => set(i, { on: e.target.checked })} style={{ width: 22, height: 22, flexShrink: 0 }} aria-label="Incluir" />
                    <input className="input" value={t.titulo} onChange={(e) => set(i, { titulo: e.target.value })} style={{ fontWeight: 700 }} />
                  </div>
                  <div className="row small" style={{ gap: 8 }}>
                    <input className="input" type="date" value={t.data} onChange={(e) => set(i, { data: e.target.value })} style={{ width: 160, minHeight: 38, padding: '6px 10px' }} aria-label="Dia" />
                    <input className="input" type="time" value={t.hora} onChange={(e) => set(i, { hora: e.target.value })} style={{ width: 110, minHeight: 38, padding: '6px 10px' }} aria-label="Hora" />
                    {t.duracao_min ? <span className="muted">{t.duracao_min} min</span> : null}
                    {t.repetir && REP[t.repetir] ? <span className="muted">↻ {REP[t.repetir]}</span> : null}
                    <button type="button" className={`btn ${t.essencial ? 'primary' : 'ghost'}`} style={{ minHeight: 34, padding: '4px 10px', borderRadius: 999 }} onClick={() => set(i, { essencial: !t.essencial })}>★ Essencial</button>
                    {t.sugerido && t.data ? <span className="muted">✦ sugerido para {shortDate(t.data).toLowerCase()}</span> : null}
                  </div>
                  {t.notas && <div className="small muted">{t.notas}</div>}
                </div>
              ))}
            </div>
            <details>
              <summary className="small muted" style={{ cursor: 'pointer' }}>Ver o que você falou (texto corrigido)</summary>
              <div className="helpbox" style={{ whiteSpace: 'pre-line', maxWidth: 'none', marginTop: 8 }}>{transcricao}</div>
            </details>
            <div className="row">
              <button type="button" className="btn big primary" onClick={salvar} disabled={salvando}>Salvar {itens.filter((x) => x.on).length} na agenda</button>
              <button type="button" className="btn ghost" onClick={onClose}>Cancelar</button>
            </div>
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}
