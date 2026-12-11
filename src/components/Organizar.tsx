import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTempus, openTasks, PRIORIDADES, type Prioridade } from '../store';
import { supabase } from '../supabase';
import { toast } from './Toast';
import { shortDate, today } from '../dates';
import type { Ditado } from './Mic';
import { lerIA } from '../ia';

export type Proposta = { tipo: 'tarefa' | 'compromisso' | 'nota'; titulo: string; data: string; hora: string; duracao_min: number; repetir: string; prioridade: Prioridade; tags: string[]; subtarefas: string[]; essencial: boolean; notas: string; sugerido?: boolean; on: boolean };

const TIPOS = [{ id: 'tarefa', nome: '✓ Tarefa' }, { id: 'compromisso', nome: '📅 Agenda' }, { id: 'nota', nome: '📝 Anotação' }] as const;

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
        const g = lerIA().glossario; if (g) body.glossario = g;
        if (ditado.arquivo) { if (ditado.arquivo.size > 15_000_000) throw new Error('Arquivo grande demais (máx. 15 MB).'); body.arquivo = await toBase64(ditado.arquivo); body.mime = ditado.arquivo.type || 'application/pdf'; }
        else if (ditado.audio && ditado.audio.size > 1000 && ditado.audio.size < 15_000_000) { body.audio = await toBase64(ditado.audio); body.mime = ditado.audio.type; }
        const r = await fetch('/api/organizar', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${data.session?.access_token}` }, body: JSON.stringify(body) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.erro || `Erro ${r.status}`);
        setTranscricao(j.transcricao || ditado.text);
        setPlano(j.plano || '');
        setItens((j.tarefas || []).map((t: Proposta) => ({ ...t, tipo: t.tipo || 'tarefa', prioridade: t.prioridade || (t.essencial ? 'essencial' : 'normal'), tags: t.tags || [], subtarefas: t.subtarefas || [], on: true })));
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
          essential: t.prioridade === 'essencial', priority: t.prioridade, notes: t.notas || null, repeat: t.repetir || null, source: 'voz',
          kind: t.tipo, tags: t.tags.filter(Boolean), subtasks: t.subtarefas.filter((x) => x.trim()).map((x) => ({ t: x.trim(), done: false })),
        });
      }
      toast(`${escolhidas.length} ${escolhidas.length === 1 ? 'item salvo' : 'itens salvos'}`);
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
            <div className="small muted">Separando tarefas, compromissos e anotações e encaixando na sua agenda. Leva poucos segundos.</div>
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
            <h2 className="h2">{itens.length} {itens.length === 1 ? 'item' : 'itens'} para revisar</h2>
            {plano && <div className="helpbox" style={{ maxWidth: 'none' }}>✦ {plano}</div>}
            <div className="col" style={{ gap: 10 }}>
              {itens.map((t, i) => (
                <div key={i} className={`proposta ${t.on ? '' : 'off'}`}>
                  <div className="row" style={{ gap: 8, flexWrap: 'nowrap' }}>
                    <input type="checkbox" checked={t.on} onChange={(e) => set(i, { on: e.target.checked })} style={{ width: 22, height: 22, flexShrink: 0 }} aria-label="Incluir" />
                    <input className="input" value={t.titulo} onChange={(e) => set(i, { titulo: e.target.value })} style={{ fontWeight: 700 }} aria-label="Título" />
                  </div>
                  <div className="segmentos" role="group" aria-label="Tipo">
                    {TIPOS.map((x) => <button key={x.id} type="button" className={t.tipo === x.id ? 'on' : ''} onClick={() => set(i, { tipo: x.id })}>{x.nome}</button>)}
                  </div>
                  {t.tipo !== 'nota' && (
                    <div className="row small" style={{ gap: 8 }}>
                      <input className="input" type="date" value={t.data} onChange={(e) => set(i, { data: e.target.value })} style={{ width: 160, minHeight: 38, padding: '6px 10px' }} aria-label="Dia" />
                      <input className="input" type="time" value={t.hora} onChange={(e) => set(i, { hora: e.target.value })} style={{ width: 110, minHeight: 38, padding: '6px 10px' }} aria-label="Hora" />
                      {t.duracao_min ? <span className="muted">{t.duracao_min} min</span> : null}
                      {t.repetir && REP[t.repetir] ? <span className="muted">↻ {REP[t.repetir]}</span> : null}
                      {t.sugerido && t.data ? <span className="muted">✦ sugerido para {shortDate(t.data).toLowerCase()}</span> : null}
                    </div>
                  )}
                  {t.tipo !== 'nota' && (
                    <div className="segmentos prioridade" role="group" aria-label="Prioridade">
                      {PRIORIDADES.map((p) => <button key={p.id} type="button" className={t.prioridade === p.id ? 'on' : ''} style={{ ['--cor' as string]: p.cor }} onClick={() => set(i, { prioridade: p.id })}>{p.nome}</button>)}
                    </div>
                  )}
                  {t.subtarefas.length > 0 && (
                    <ul className="subs">
                      {t.subtarefas.map((x, k) => (
                        <li key={k}>
                          <span className="caixinha" aria-hidden="true" />
                          <input value={x} onChange={(e) => set(i, { subtarefas: t.subtarefas.map((y, z) => (z === k ? e.target.value : y)) })} aria-label="Subtarefa" />
                          <button type="button" aria-label="Tirar subtarefa" onClick={() => set(i, { subtarefas: t.subtarefas.filter((_, z) => z !== k) })}>×</button>
                        </li>
                      ))}
                    </ul>
                  )}
                  <div className="row small" style={{ gap: 6 }}>
                    {t.tags.map((g, k) => <span key={k} className="tag">#{g}<button type="button" aria-label={`Tirar ${g}`} onClick={() => set(i, { tags: t.tags.filter((_, z) => z !== k) })}>×</button></span>)}
                    <button type="button" className="tag add" onClick={() => set(i, { subtarefas: [...t.subtarefas, ''] })}>+ subtarefa</button>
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
              <button type="button" className="btn big primary" onClick={salvar} disabled={salvando}>Salvar {itens.filter((x) => x.on).length}</button>
              <button type="button" className="btn ghost" onClick={onClose}>Cancelar</button>
            </div>
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}
