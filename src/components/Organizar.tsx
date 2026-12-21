import { Ic, comIcone } from './Ic';
import { salvarAniversario } from '../aniversarios';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTempus, openTasks, conflitosDoPeriodo, contarDiasPeriodo, PRIORIDADES, type Prioridade, type Task } from '../store';
import { trabalhar, fechar } from '../iaTrabalho';
import { supabase } from '../supabase';
import { toast } from './Toast';
import { shortDate, today } from '../dates';
import type { Ditado } from './Mic';
import { HoraPicker } from './HoraPicker';

export type Proposta = {
  tipo: 'tarefa' | 'compromisso' | 'nota' | 'aniversario';
  titulo: string;
  data: string;
  data_fim?: string;
  dia_inteiro?: boolean;
  hora: string;
  duracao_min: number;
  repetir: string;
  prioridade: Prioridade;
  tags: string[];
  subtarefas: string[];
  essencial: boolean;
  notas: string;
  sugerido?: boolean;
  precisa_confirmacao?: boolean;
  motivo_confirmacao?: string;
  on: boolean;
};

const TIPOS = [{ id: 'tarefa', nome: '✓ Tarefa' }, { id: 'compromisso', nome: '📅 Agenda' }, { id: 'nota', nome: '📝 Anotação' }, { id: 'aniversario', nome: '🎂 Aniversário' }] as const;

const REP: Record<string, string> = { diario: 'Todo dia', dias_uteis: 'Dias úteis', semanal: 'Toda semana' };

async function toBase64(b: Blob) {
  const buf = new Uint8Array(await b.arrayBuffer());
  let s = '';
  for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return btoa(s);
}

export type Resultado = { transcricao: string; plano: string; itens: Proposta[] };
type Ctx = { tasks: Task[]; events: { date: string; endDate?: string | null; time?: string | null; end?: string | null; title: string }[]; settings: { daily_limit: number; prefs?: Record<string, unknown> } };

// Fila de revisões prontas: a central da IA abre o pop-up quando a IA termina.
let revisoes: Resultado[] = [];
const ouvintesRev = new Set<() => void>();
export function abrirRevisao(r: Resultado) { if (!revisoes.includes(r)) revisoes = [...revisoes, r]; ouvintesRev.forEach((f) => f()); }
function fecharRevisao() { const r = revisoes[0] as Resultado & { _id?: string }; if (r?._id) fechar(r._id); revisoes = revisoes.slice(1); ouvintesRev.forEach((f) => f()); }
export function useRevisao() {
  const [, setV] = useState(0);
  useEffect(() => { const f = () => setV((v) => v + 1); ouvintesRev.add(f); return () => { ouvintesRev.delete(f); }; }, []);
  return { atual: revisoes[0] || null, fechar: fecharRevisao };
}

async function pedirIA(ditado: Ditado, ctx: Ctx): Promise<Resultado> {
  const d0 = today();
  const agora = new Date();
  const d14 = new Date(agora);
  d14.setDate(d14.getDate() + 14);
  const limite14 = `${d14.getFullYear()}-${String(d14.getMonth() + 1).padStart(2, '0')}-${String(d14.getDate()).padStart(2, '0')}`;
  const horaLocal = `${String(agora.getHours()).padStart(2, '0')}:${String(agora.getMinutes()).padStart(2, '0')}`;
  const fuso = Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/Sao_Paulo';
  // Agenda enxuta (próximos 14 dias, incluindo períodos contínuos/dia inteiro) para planejamento inteligente.
  const busy = [
    ...openTasks(ctx.tasks)
      .filter((t) => {
        if (!t.due_date) return false;
        const fim = t.end_date && t.end_date >= t.due_date ? t.end_date : t.due_date;
        return t.due_date <= limite14 && fim >= d0;
      })
      .map((t) => {
        const faixa = t.end_date && t.end_date > (t.due_date || '') ? `${t.due_date}..${t.end_date}` : t.due_date;
        const horario = t.all_day ? 'dia inteiro' : (t.due_time ? t.due_time.slice(0, 5) : '--:--');
        return `${faixa} ${horario}${t.minutes ? ` ${t.minutes}m` : ''} ${t.title.slice(0, 50)}${t.essential ? '*' : ''}`;
      }),
    ...ctx.events
      .filter((e) => {
        const fim = e.endDate && e.endDate >= e.date ? e.endDate : e.date;
        return e.date <= limite14 && fim >= d0;
      })
      .map((e) => {
        const faixa = e.endDate && e.endDate > e.date ? `${e.date}..${e.endDate}` : e.date;
        return `${faixa} ${e.time || 'dia inteiro'}${e.end ? '-' + e.end : ''} [agenda] ${e.title.slice(0, 50)}`;
      }),
  ].sort().slice(0, 60).join('\n');
  const { data } = await supabase.auth.getSession();
  const perfilPrefs = (ctx.settings.prefs as { perfil?: { profissao?: string } } | null | undefined)?.perfil;
  const profissao = String(perfilPrefs?.profissao || '').trim();
  const body: Record<string, unknown> = {
    agenda: busy,
    limite: ctx.settings.daily_limit,
    hoje_local: d0,
    hora_local: horaLocal,
    fuso,
    ...(profissao ? { profissao } : {}),
  };
  const MAX_BYTES = 3_200_000;
  if (ditado.arquivo) {
    if (ditado.arquivo.size > MAX_BYTES) throw new Error('Arquivo grande demais (máx. 3 MB).');
    body.arquivo = await toBase64(ditado.arquivo);
    body.mime = ditado.arquivo.type || 'application/octet-stream';
    if (ditado.text) body.texto = ditado.text;
  } else if (ditado.audio && ditado.audio.size >= 400) {
    if (ditado.audio.size > MAX_BYTES) throw new Error('Áudio longo demais. Tente gravar em partes menores (até ~3 min).');
    // Não envia a prévia ruidosa do navegador junto com áudio limpo para evitar viés e acelerar a resposta.
    body.audio = await toBase64(ditado.audio);
    body.mime = ditado.audio.type || 'audio/webm';
  } else if (ditado.text) {
    body.texto = ditado.text;
  } else {
    throw new Error('Não captei áudio ou texto. Tente novamente.');
  }
  const r = await fetch('/api/organizar', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${data.session?.access_token}` }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.erro || `Erro ${r.status}`);
  return {
    transcricao: j.transcricao || ditado.text, plano: j.plano || '',
    itens: (j.tarefas || []).map((t: Proposta) => ({
      ...t,
      tipo: t.tipo || 'tarefa',
      data_fim: t.data_fim || '',
      dia_inteiro: Boolean(t.dia_inteiro),
      prioridade: t.prioridade || (t.essencial ? 'essencial' : 'normal'),
      tags: t.tags || [],
      subtarefas: t.subtarefas || [],
      on: true,
    })),
  };
}

// A IA organiza em segundo plano; o app fica livre. Quando termina, abre a revisão.
export function organizarNoFundo(ditado: Ditado, ctx: Ctx, fallback?: (texto: string) => Promise<void>) {
  const arquivo = Boolean(ditado.arquivo);
  const temAudio = Boolean(ditado.audio && ditado.audio.size >= 400);
  const etapas = arquivo
    ? ['Lendo o arquivo…', 'Separando tarefas e subtarefas…', 'Encaixando na agenda…']
    : temAudio
      ? ['Ouvindo o que você falou…', 'Separando tarefas, subtarefas e horários…', 'Encaixando na sua agenda…']
      : ['Lendo o que você escreveu…', 'Separando tarefas, subtarefas e horários…', 'Encaixando na sua agenda…'];
  trabalhar('IA trabalhando', etapas,
  () => pedirIA(ditado, ctx), (r, id) => {
    (r as Resultado & { _id?: string })._id = id;
    abrirRevisao(r);
    return { resumo: `${r.itens.length} ${r.itens.length === 1 ? 'item pronto' : 'itens prontos'} para revisar`, acoes: [{ nome: 'Revisar', principal: true, fn: () => { abrirRevisao(r); fechar(id); } }] };
  }, { aoErrar: (_e, id) => ({ acoes: fallback && ditado.text ? [{ nome: 'Separar do jeito simples', principal: true, fn: () => { fallback(ditado.text); fechar(id); } }] : [] }) });
}

// Revisão do que a IA organizou (abre por cima só quando já está pronto).
export function Organizar({ resultado, onClose }: { resultado: Resultado; onClose: () => void }) {
  const { addTask, tasks, events } = useTempus();
  const transcricao = resultado.transcricao, plano = resultado.plano;
  const [itens, setItens] = useState<Proposta[]>(resultado.itens);
  const [salvando, setSalvando] = useState(false);
  const estado = 'pronto' as 'pronto' | 'pensando' | 'erro';
  const erro = '';
  const ditado = { text: transcricao };
  const fallback = async (_t: string) => {};

  const set = (i: number, p: Partial<Proposta>) => setItens((xs) => xs.map((x, k) => (k === i ? { ...x, ...p } : x)));

  const salvar = async () => {
    const escolhidas = itens.filter((x) => x.on && x.titulo.trim());
    if (!escolhidas.length) return onClose();
    setSalvando(true);
    try {
      for (const t of escolhidas) {
        if (t.tipo === 'aniversario') { await salvarAniversario(t.titulo.trim().replace(/^aniversário d[eao]s? /i, ''), (t.data || '').slice(5, 10) || new Date().toISOString().slice(5, 10)); continue; }
        const fimValido = t.data && t.data_fim && t.data_fim > t.data ? t.data_fim : null;
        const diaInteiro = Boolean(t.dia_inteiro || (fimValido && !t.hora));
        await addTask(t.titulo, {
          title: t.titulo.trim(),
          due_date: t.data || null,
          end_date: fimValido,
          all_day: diaInteiro,
          due_time: diaInteiro ? null : (t.hora || null),
          minutes: diaInteiro ? null : (t.duracao_min || null),
          essential: t.prioridade === 'essencial',
          priority: t.prioridade,
          notes: t.notas || null,
          repeat: fimValido ? null : (t.repetir || null),
          source: 'voz',
          kind: t.tipo,
          tags: t.tags.filter(Boolean),
          subtasks: t.subtarefas.filter((x) => x.trim()).map((x) => ({ t: x.trim(), done: false })),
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
            {plano && <div className="helpbox" style={{ maxWidth: 'none' }}><Ic e="✦" /> {plano}</div>}
            <div className="col" style={{ gap: 10 }}>
              {itens.map((t, i) => (
                <div key={i} className={`proposta ${t.on ? '' : 'off'}`}>
                  <div className="row" style={{ gap: 8, flexWrap: 'nowrap' }}>
                    <input type="checkbox" checked={t.on} onChange={(e) => set(i, { on: e.target.checked })} style={{ width: 22, height: 22, flexShrink: 0 }} aria-label="Incluir" />
                    <input className="input" value={t.titulo} onChange={(e) => set(i, { titulo: e.target.value })} style={{ fontWeight: 700 }} aria-label="Título" />
                  </div>
                  <div className="segmentos" role="group" aria-label="Tipo">
                    {TIPOS.map((x) => <button key={x.id} type="button" className={t.tipo === x.id ? 'on' : ''} onClick={() => set(i, { tipo: x.id })}>{comIcone(x.nome)}</button>)}
                  </div>
                  {t.tipo !== 'nota' && (() => {
                    const diasTotal = t.data ? contarDiasPeriodo(t.data, t.data_fim) : 0;
                    const conflitos = t.data ? conflitosDoPeriodo(tasks, events, t.data, t.data_fim) : [];
                    return (
                      <div className="col" style={{ gap: 6 }}>
                        <div className="row small" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                          <input className="input" type="date" value={t.data} onChange={(e) => set(i, { data: e.target.value })} style={{ width: 150, minHeight: 38, padding: '6px 10px' }} aria-label="Data inicial" />
                          {t.tipo !== 'aniversario' && (
                            <input className="input" type="date" min={t.data || undefined} value={t.data_fim || ''} onChange={(e) => set(i, { data_fim: e.target.value })} style={{ width: 150, minHeight: 38, padding: '6px 10px' }} aria-label="Data final" title="Data final (opcional para vários dias)" />
                          )}
                          {t.tipo !== 'aniversario' && (
                            <label className="row small" style={{ gap: 6, cursor: 'pointer' }}>
                              <input type="checkbox" checked={Boolean(t.dia_inteiro)} onChange={(e) => set(i, { dia_inteiro: e.target.checked, hora: e.target.checked ? '' : t.hora })} />
                              <span>Dia inteiro</span>
                            </label>
                          )}
                          {!t.dia_inteiro && t.tipo !== 'aniversario' && <HoraPicker value={t.hora} onChange={(v) => set(i, { hora: v })} />}
                          {!t.dia_inteiro && t.duracao_min ? <span className="muted">{t.duracao_min} min</span> : null}
                          {diasTotal > 1 ? <span className="tag">{diasTotal} dias consecutivos</span> : null}
                          {t.repetir && REP[t.repetir] ? <span className="muted">↻ {REP[t.repetir]}</span> : null}
                          {t.sugerido && t.data ? <span className="muted"><Ic e="✦" /> sugerido para {shortDate(t.data).toLowerCase()}</span> : null}
                        </div>
                        {t.precisa_confirmacao && (
                          <div className="small" style={{ color: 'var(--warn, #b45309)' }}>
                            ⚠️ {t.motivo_confirmacao || 'Confirme as datas deste período antes de salvar.'}
                          </div>
                        )}
                        {conflitos.length > 0 && (
                          <div className="small" style={{ color: 'var(--warn, #b45309)' }}>
                            ⚠️ {conflitos.length} {conflitos.length === 1 ? 'compromisso já existe' : 'compromissos já existem'} neste período (nada será apagado): {conflitos.slice(0, 3).map((c) => `${shortDate(c.data)} · ${c.titulo}`).join('; ')}{conflitos.length > 3 ? ` e +${conflitos.length - 3}` : ''}.
                          </div>
                        )}
                      </div>
                    );
                  })()}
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
