import { Ic, comIcone } from './Ic';
import { useRef, useState } from 'react';
import { useTempus, conflitosDoPeriodo, contarDiasPeriodo, PRIORIDADES, type Task, type Prioridade, type Subtarefa } from '../store';
import { shortDate } from '../dates';
import { useAssistente, falar } from '../ia';
import { toast } from './Toast';
import { fotoPequena } from '../gavetaMidia';
import {
  useItensCompartilhado, mexerCompartilhado, criarItemOffline, salvarItemOffline, apagarItemOffline,
} from '../itens';
import { HoraPicker } from './HoraPicker';
import type { FotoTarefa } from './TaskRow';
import { useAlertas, alertaDe, salvarAlerta } from '../alertas';
import { AvisosEscolha } from './AvisosTarefa';
import { ehImagemAnexo, formatarTamanhoAnexo, prepararAnexoArquivo, type AnexoTarefa } from '../anexos';

export function TaskEditor({ task, onClose }: { task: Task; onClose: () => void }) {
  const { tasks, events, updateTask, deleteTask } = useTempus();
  const [f, setF] = useState({
    title: task.title, first_step: task.first_step || '', notes: task.notes || '', list: task.list || 'Geral',
    due_date: task.due_date || '', end_date: task.end_date || '', all_day: Boolean(task.all_day),
    due_time: task.due_time?.slice(0, 5) || '', minutes: task.minutes ? String(task.minutes) : '', essential: task.essential,
  });
  const set = (k: string, v: string | boolean) => setF({ ...f, [k]: v });
  const [prioridade, setPrioridade] = useState<Prioridade>(task.priority || (task.essential ? 'essencial' : 'normal'));
  const [tipo, setTipo] = useState(task.kind || 'tarefa');
  const [tags, setTags] = useState((task.tags || []).join(', '));
  const [subs, setSubs] = useState<Subtarefa[]>(task.subtasks || []);
  const [novaSub, setNovaSub] = useState('');
  const novaSubRef = useRef<HTMLInputElement>(null);
  const subRefs = useRef<(HTMLInputElement | null)[]>([]);
  const focarSub = (idx: number) => {
    requestAnimationFrame(() => subRefs.current[idx]?.focus());
  };
  const inserirSubAbaixo = (k: number) => {
    setSubs((xs) => [...xs.slice(0, k + 1), { t: '', done: false }, ...xs.slice(k + 1)]);
    focarSub(k + 1);
  };
  const adicionarSubtarefa = () => {
    const t = novaSub.trim();
    if (!t) return;
    setSubs((xs) => [...xs, { t, done: false }]);
    setNovaSub('');
    requestAnimationFrame(() => novaSubRef.current?.focus());
  };
  const pedir = useAssistente();
  const foto = useItensCompartilhado<FotoTarefa>('foto').find((x) => x.dados.task_id === task.id);
  const anexos = useItensCompartilhado<AnexoTarefa>('anexo').filter((x) => x.dados.task_id === task.id);
  const recomp = useItensCompartilhado<{ task_id: string; texto: string }>('recompensa').find((x) => x.dados.task_id === task.id);
  const alerta = alertaDe(useAlertas(), task.id);
  const [antes, setAntes] = useState<number[]>(alerta?.dados.antes || []);
  const [contagem, setContagem] = useState<number | null>(alerta?.dados.contagem ?? null);
  const [premio, setPremio] = useState(recomp?.dados.texto || '');
  const salvarPremio = async () => {
    const texto = premio.trim();
    if (recomp && !texto) {
      mexerCompartilhado<{ task_id: string; texto: string }>('recompensa', (xs) => xs.filter((x) => x.id !== recomp.id));
      await apagarItemOffline('recompensa', recomp.id);
    } else if (recomp) {
      const dados = { task_id: task.id, texto };
      mexerCompartilhado<{ task_id: string; texto: string }>('recompensa', (xs) => xs.map((x) => (x.id === recomp.id ? { ...x, dados } : x)));
      await salvarItemOffline('recompensa', recomp.id, dados);
    } else if (texto) {
      const salvo = await criarItemOffline('recompensa', { task_id: task.id, texto });
      mexerCompartilhado<{ task_id: string; texto: string }>('recompensa', (xs) => [...xs.filter((x) => x.id !== salvo.id), salvo]);
    }
  };
  const anexar = async (f: File) => {
    const dados = { task_id: task.id, foto: await fotoPequena(f) };
    if (foto) {
      mexerCompartilhado<FotoTarefa>('foto', (xs) => xs.map((x) => (x.id === foto.id ? { ...x, dados } : x)));
      await salvarItemOffline('foto', foto.id, dados);
    } else {
      const salvo = await criarItemOffline('foto', dados);
      mexerCompartilhado<FotoTarefa>('foto', (xs) => [...xs.filter((x) => x.id !== salvo.id), salvo]);
    }
    toast('Foto guardada na tarefa');
  };
  const anexarDocumentoOuFoto = async (file: File) => {
    try {
      const dados = await prepararAnexoArquivo(file, task.id);
      const salvo = await criarItemOffline('anexo', dados);
      mexerCompartilhado<AnexoTarefa>('anexo', (xs) => [...xs.filter((x) => x.id !== salvo.id), salvo]);
      toast('Anexo guardado');
    } catch (e) {
      toast((e as Error).message || 'Não foi possível anexar o arquivo.');
    }
  };
  const removerAnexo = async (id: string) => {
    mexerCompartilhado<AnexoTarefa>('anexo', (xs) => xs.filter((x) => x.id !== id));
    await apagarItemOffline('anexo', id);
    toast('Anexo removido');
  };
  const [iaOcupada, setIaOcupada] = useState('');
  const [iaTexto, setIaTexto] = useState('');
  const ajuda = async (acao: string) => {
    setIaOcupada(acao); setIaTexto('');
    try {
      const r = await pedir(acao, `${f.title}${f.notes ? ` (notas: ${f.notes})` : ''}`);
      if (acao === 'encurtar' && r.titulo) setF((x) => ({ ...x, title: r.titulo }));
      if (r.subtarefas.length) {
        if (acao === 'contexto') setF((x) => ({ ...x, notes: [x.notes, ...r.subtarefas.map((t) => `• ${t}`)].filter(Boolean).join('\n') }));
        else setSubs((xs) => [...xs, ...r.subtarefas.map((t) => ({ t, done: false }))]);
      }
      setIaTexto(acao === 'encurtar' ? 'Título encurtado. Confira e salve.' : acao === 'contexto' ? 'Coloquei nas notas o que você vai precisar.' : r.texto);
    } catch (e) { toast(`A IA não conseguiu agora: ${(e as Error).message}`); } finally { setIaOcupada(''); }
  };
  const save = async () => {
    if ((recomp?.dados.texto || '') !== premio.trim()) salvarPremio().catch(() => {});
    if (JSON.stringify(alerta?.dados.antes || []) !== JSON.stringify(antes) || (alerta?.dados.contagem ?? null) !== contagem) {
      salvarAlerta(alerta, { task_id: task.id, antes, contagem }).catch(() => toast('Não consegui guardar os avisos. Tente de novo.'));
    }
    const endValido = f.due_date && f.end_date && f.end_date > f.due_date ? f.end_date : null;
    const diaInteiro = Boolean(f.all_day || (endValido && !f.due_time));
    await updateTask(task.id, {
      title: f.title.trim() || task.title, first_step: f.first_step || null, notes: f.notes || null, list: f.list || 'Geral',
      due_date: f.due_date || null, end_date: endValido, all_day: diaInteiro,
      due_time: diaInteiro ? null : (f.due_time || null), minutes: diaInteiro ? null : (f.minutes ? Number(f.minutes) : null),
      repeat: endValido ? null : task.repeat ?? null,
      priority: prioridade, kind: tipo, tags: tags.split(',').map((x) => x.trim().replace(/^#/, '').toLowerCase()).filter(Boolean),
      subtasks: [...subs, ...(novaSub.trim() ? [{ t: novaSub.trim(), done: false }] : [])].filter((x) => x.t.trim()),
    });
    onClose();
  };
  const chata = tags.split(',').map((x) => x.trim().replace(/^#/, '').toLowerCase()).includes('chata');
  const alternarChata = () => {
    const lista = tags.split(',').map((x) => x.trim()).filter(Boolean);
    setTags((chata ? lista.filter((x) => x.replace(/^#/, '').toLowerCase() !== 'chata') : [...lista, 'chata']).join(', '));
  };
  const temDetalhes = !!(f.first_step || f.notes || subs.length || foto || anexos.length || premio);
  return (
    <div className="overlay painel-fundo" onClick={onClose} onKeyDown={(e) => { if (e.key === 'Escape') onClose(); }}>
      <div className="modal painel" role="dialog" aria-label="Editar tarefa" onClick={(e) => e.stopPropagation()}>
        <div className="row painel-topo">
          <h2 className="h2 grow">Editar tarefa</h2>
          <button type="button" className="btn ghost pequeno" aria-label="Fechar" onClick={onClose}>✕</button>
        </div>
        <label className="col small">O que é<input className="input" autoFocus value={f.title} onChange={(e) => set('title', e.target.value)} /></label>
        <div className="row">
          <label className="col small grow">Data inicial<input className="input" type="date" value={f.due_date} onChange={(e) => set('due_date', e.target.value)} /></label>
          <label className="col small grow">Data final (opcional)<input className="input" type="date" min={f.due_date || undefined} value={f.end_date} onChange={(e) => set('end_date', e.target.value)} /></label>
        </div>
        <div className="row" style={{ alignItems: 'center', gap: 12 }}>
          <label className="row small" style={{ gap: 6, cursor: 'pointer' }}>
            <input type="checkbox" checked={f.all_day} onChange={(e) => setF((x) => ({ ...x, all_day: e.target.checked, due_time: e.target.checked ? '' : x.due_time }))} />
            <span>Dia inteiro</span>
          </label>
          {f.due_date && f.end_date && f.end_date > f.due_date && (
            <span className="tag">{contarDiasPeriodo(f.due_date, f.end_date)} dias consecutivos</span>
          )}
        </div>
        {(() => {
          const conflitos = f.due_date ? conflitosDoPeriodo(tasks, events, f.due_date, f.end_date, task.id) : [];
          if (!conflitos.length) return null;
          return (
            <div className="small" style={{ color: 'var(--warn, #b45309)' }}>
              ⚠️ {conflitos.length} {conflitos.length === 1 ? 'compromisso já existe' : 'compromissos já existem'} neste período (nada será apagado): {conflitos.slice(0, 3).map((c) => `${shortDate(c.data)} · ${c.titulo}`).join('; ')}{conflitos.length > 3 ? ` e +${conflitos.length - 3}` : ''}.
            </div>
          );
        })()}
        {!f.all_day && (
          <div className="row">
            <div className="col small grow">Hora<HoraPicker value={f.due_time} onChange={(v) => set('due_time', v)} /></div>
            <label className="col small grow">Minutos<input className="input" type="number" min="1" value={f.minutes} onChange={(e) => set('minutes', e.target.value)} /></label>
          </div>
        )}
        <div className="row">
          <label className="col small grow">Lista<input className="input" value={f.list} onChange={(e) => set('list', e.target.value)} /></label>
        </div>
        <div className="col small" style={{ gap: 6 }}>Prioridade
          <div className="segmentos prioridade">
            {PRIORIDADES.map((p) => <button key={p.id} type="button" className={prioridade === p.id ? 'on' : ''} style={{ ['--cor' as string]: p.cor }} onClick={() => setPrioridade(p.id)}>{p.nome}</button>)}
          </div>
        </div>
        <AvisosEscolha antes={antes} onAntes={setAntes} contagem={contagem} onContagem={setContagem} dia={f.due_date} hora={f.due_time} />
        <details className="mais-detalhes" open={temDetalhes}>
          <summary>Mais detalhes <span className="small muted">(passo pequeno, subtarefas, IA, foto, notas…)</span></summary>
          <div className="col" style={{ gap: 14, marginTop: 12 }}>
            <label className="col small">Primeiro passo (bem pequeno)<input className="input" value={f.first_step} onChange={(e) => set('first_step', e.target.value)} placeholder="Ex.: abrir o arquivo" /></label>
            <div className="col small" style={{ gap: 6 }}>Subtarefas
              <ul className="subs">
                {subs.map((x, k) => (
                  <li key={k}>
                    <button type="button" className={`caixinha ${x.done ? 'ok' : ''}`} style={{ width: 18, height: 18, padding: 0 }} aria-label={x.done ? 'Desmarcar' : 'Marcar'} onClick={() => setSubs(subs.map((y, z) => (z === k ? { ...y, done: !y.done } : y)))} />
                    <input
                      ref={(el) => { subRefs.current[k] = el; }}
                      value={x.t}
                      onChange={(e) => setSubs(subs.map((y, z) => (z === k ? { ...y, t: e.target.value } : y)))}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          if (x.t.trim()) inserirSubAbaixo(k);
                          else novaSubRef.current?.focus();
                        } else if (e.key === 'Backspace' && !x.t) {
                          e.preventDefault();
                          setSubs(subs.filter((_, z) => z !== k));
                          if (k > 0) focarSub(k - 1);
                          else novaSubRef.current?.focus();
                        }
                      }}
                      placeholder="Digite a subtarefa e aperte Enter…"
                      aria-label="Subtarefa"
                    />
                    <button type="button" aria-label="Tirar subtarefa" onClick={() => setSubs(subs.filter((_, z) => z !== k))}>×</button>
                  </li>
                ))}
              </ul>
              <div className="sub-nova-linha">
                <input
                  ref={novaSubRef}
                  type="text"
                  className="input sub-nova-input"
                  value={novaSub}
                  onChange={(e) => setNovaSub(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      adicionarSubtarefa();
                    }
                  }}
                  placeholder="Nova subtarefa (Enter para adicionar)…"
                  aria-label="Nova subtarefa"
                />
                <button
                  type="button"
                  className="btn ghost pequeno"
                  onClick={adicionarSubtarefa}
                  disabled={!novaSub.trim()}
                >
                  + Adicionar
                </button>
              </div>
            </div>
            <div className="col ia-ajuda">
              <span className="small" style={{ fontWeight: 700 }}><Ic e="✦" /> Ajuda da IA</span>
              <div className="row" style={{ gap: 6 }}>
                {[['encurtar', '✂️ Título mais curto'], ['passos', '🪜 Quebrar em passos'], ['ideias', '💡 Ideias para começar'], ['contexto', '🧾 O que vou precisar']].map(([a, n]) => (
                  <button key={a} type="button" className="tag add" disabled={!!iaOcupada} onClick={() => ajuda(a)}>{comIcone(iaOcupada === a ? '✦ …' : n)}</button>
                ))}
                <button type="button" className="tag add" onClick={() => falar([f.title, f.first_step ? `Primeiro passo: ${f.first_step}` : '', subs.length ? `Passos: ${subs.map((x) => x.t).join(', ')}` : '', f.notes].filter(Boolean).join('. '))}><Ic e="🔊" /> Ouvir</button>
              </div>
              {iaTexto && <div className="small muted">{iaTexto}</div>}
            </div>
            <div className="col small" style={{ gap: 6 }}>Tipo
              <div className="segmentos">
                {([['tarefa', '✓ Tarefa'], ['compromisso', '📅 Agenda'], ['nota', '📝 Anotação']] as const).map(([id, nome]) => <button key={id} type="button" className={tipo === id ? 'on' : ''} onClick={() => setTipo(id)}>{comIcone(nome)}</button>)}
              </div>
            </div>
            <label className="col small">Tags (separe por vírgula)<input className="input" value={tags} onChange={(e) => setTags(e.target.value)} placeholder="trabalho, carisma" /></label>
            <button type="button" className={`tag add ${chata ? 'on' : ''}`} style={{ alignSelf: 'flex-start' }} aria-pressed={chata} onClick={alternarChata}><Ic e="🗝️" /> {chata ? 'É chata: vale +15 XP' : 'É chata? (vira tesouro, +15 XP)'}</button>
            <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
              <label className="btn ghost"><Ic e="📷" /> {foto ? 'Trocar foto' : 'Lembrete com foto'}<input type="file" accept="image/*" capture="environment" style={{ display: 'none' }} onChange={(e) => { const f = e.target.files?.[0]; if (f) anexar(f); }} /></label>
              <label className="btn ghost"><Ic e="📎" /> Anexar foto ou documento<input type="file" accept="image/*,.pdf,.doc,.docx,.txt,.csv,.xls,.xlsx" style={{ display: 'none' }} onChange={(e) => { const fl = e.target.files?.[0]; if (fl) anexarDocumentoOuFoto(fl); e.target.value = ''; }} /></label>
              {foto && <img src={foto.dados.foto} alt="" style={{ height: 48, borderRadius: 8 }} />}
              {foto && <button type="button" className="btn link" onClick={async () => { mexerCompartilhado<FotoTarefa>('foto', (xs) => xs.filter((x) => x.id !== foto.id)); await apagarItemOffline('foto', foto.id); toast('Foto tirada'); }}>Tirar foto</button>}
            </div>
            {anexos.length > 0 && (
              <div className="col" style={{ gap: 6 }}>
                <span className="small muted">Anexos ({anexos.length})</span>
                {anexos.map((ax) => (
                  <div key={ax.id} className="row" style={{ gap: 8, alignItems: 'center', padding: '6px 10px', borderRadius: 10, background: 'var(--soft)' }}>
                    {ehImagemAnexo(ax.dados.mime)
                      ? <img src={ax.dados.dataUrl} alt={ax.dados.nome} style={{ width: 34, height: 34, objectFit: 'cover', borderRadius: 6, flex: 'none' }} />
                      : <Ic e="📄" size={18} />}
                    <a href={ax.dados.dataUrl} download={ax.dados.nome} className="small grow" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{ax.dados.nome}</a>
                    <span className="small muted" style={{ fontSize: 11 }}>{formatarTamanhoAnexo(ax.dados.tamanho)}</span>
                    <button type="button" className="btn ghost pequeno" aria-label="Remover anexo" onClick={() => removerAnexo(ax.id)}>×</button>
                  </div>
                ))}
              </div>
            )}
            <label className="col small"><Ic e="🎁" /> Recompensa depois (opcional)<input className="input" value={premio} onChange={(e) => setPremio(e.target.value)} placeholder="Ex.: 15 min de série, um café gostoso" /></label>
            <label className="col small">Notas<textarea className="input" rows={3} value={f.notes} onChange={(e) => set('notes', e.target.value)} /></label>
          </div>
        </details>
        <div className="row painel-rodape">
          <button className="btn primary principal" onClick={save}>Salvar</button>
          <button className="btn ghost" onClick={onClose}>Cancelar</button>
          <div className="grow" />
          <button className="btn link" onClick={async () => { await deleteTask(task.id); onClose(); }}>Apagar</button>
        </div>
      </div>
    </div>
  );
}

