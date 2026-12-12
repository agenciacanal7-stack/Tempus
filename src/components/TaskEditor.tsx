import { Ic, comIcone } from './Ic';
import { useState } from 'react';
import { useTempus, PRIORIDADES, type Task, type Prioridade, type Subtarefa } from '../store';
import { useAssistente, falar } from '../ia';
import { toast } from './Toast';
import { fotoPequena } from '../screens/Gaveta';
import { supabase } from '../supabase';
import { useItensCompartilhado } from '../itens';
import { HoraPicker } from './HoraPicker';
import type { FotoTarefa } from './TaskRow';
import { useAlertas, alertaDe, salvarAlerta, OPCOES_AVISO, OPCOES_CONTAGEM, CONTAGEM_PADRAO } from '../alertas';

export function TaskEditor({ task, onClose }: { task: Task; onClose: () => void }) {
  const { updateTask, deleteTask } = useTempus();
  const [f, setF] = useState({
    title: task.title, first_step: task.first_step || '', notes: task.notes || '', list: task.list || 'Geral',
    due_date: task.due_date || '', due_time: task.due_time?.slice(0, 5) || '', minutes: task.minutes ? String(task.minutes) : '', essential: task.essential,
  });
  const set = (k: string, v: string | boolean) => setF({ ...f, [k]: v });
  const [prioridade, setPrioridade] = useState<Prioridade>(task.priority || (task.essential ? 'essencial' : 'normal'));
  const [tipo, setTipo] = useState(task.kind || 'tarefa');
  const [tags, setTags] = useState((task.tags || []).join(', '));
  const [subs, setSubs] = useState<Subtarefa[]>(task.subtasks || []);
  const pedir = useAssistente();
  const foto = useItensCompartilhado<FotoTarefa>('foto').find((x) => x.dados.task_id === task.id);
  const recomp = useItensCompartilhado<{ task_id: string; texto: string }>('recompensa').find((x) => x.dados.task_id === task.id);
  const alerta = alertaDe(useAlertas(), task.id);
  const [antes, setAntes] = useState<number[]>(alerta?.dados.antes || []);
  const [contagem, setContagem] = useState<number | null>(alerta?.dados.contagem ?? null);
  const alternarAntes = (m: number) => setAntes((xs) => (xs.includes(m) ? xs.filter((x) => x !== m) : [...xs, m].sort((a, b) => b - a)));
  const [premio, setPremio] = useState(recomp?.dados.texto || '');
  const salvarPremio = async () => {
    const texto = premio.trim();
    if (recomp && !texto) await supabase.from('itens').delete().eq('id', recomp.id);
    else if (recomp) await supabase.from('itens').update({ dados: { task_id: task.id, texto } }).eq('id', recomp.id);
    else if (texto) await supabase.from('itens').insert({ tipo: 'recompensa', dados: { task_id: task.id, texto } });
  };
  const anexar = async (f: File) => {
    const dados = { task_id: task.id, foto: await fotoPequena(f) };
    if (foto) await supabase.from('itens').update({ dados }).eq('id', foto.id); else await supabase.from('itens').insert({ tipo: 'foto', dados });
    toast('Foto guardada na tarefa');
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
    await updateTask(task.id, {
      title: f.title.trim() || task.title, first_step: f.first_step || null, notes: f.notes || null, list: f.list || 'Geral',
      due_date: f.due_date || null, due_time: f.due_time || null, minutes: f.minutes ? Number(f.minutes) : null,
      priority: prioridade, kind: tipo, tags: tags.split(',').map((x) => x.trim().replace(/^#/, '').toLowerCase()).filter(Boolean),
      subtasks: subs.filter((x) => x.t.trim()),
    });
    onClose();
  };
  const chata = tags.split(',').map((x) => x.trim().replace(/^#/, '').toLowerCase()).includes('chata');
  const alternarChata = () => {
    const lista = tags.split(',').map((x) => x.trim()).filter(Boolean);
    setTags((chata ? lista.filter((x) => x.replace(/^#/, '').toLowerCase() !== 'chata') : [...lista, 'chata']).join(', '));
  };
  const temDetalhes = !!(f.first_step || f.notes || subs.length || foto || premio);
  return (
    <div className="overlay painel-fundo" onClick={onClose} onKeyDown={(e) => { if (e.key === 'Escape') onClose(); }}>
      <div className="modal painel" role="dialog" aria-label="Editar tarefa" onClick={(e) => e.stopPropagation()}>
        <div className="row painel-topo">
          <h2 className="h2 grow">Editar tarefa</h2>
          <button type="button" className="btn ghost pequeno" aria-label="Fechar" onClick={onClose}>✕</button>
        </div>
        <label className="col small">O que é<input className="input" autoFocus value={f.title} onChange={(e) => set('title', e.target.value)} /></label>
        <div className="row">
          <label className="col small grow">Dia<input className="input" type="date" value={f.due_date} onChange={(e) => set('due_date', e.target.value)} /></label>
          <div className="col small grow">Hora<HoraPicker value={f.due_time} onChange={(v) => set('due_time', v)} /></div>
        </div>
        <div className="row">
          <label className="col small grow">Minutos<input className="input" type="number" min="1" value={f.minutes} onChange={(e) => set('minutes', e.target.value)} /></label>
          <label className="col small grow">Lista<input className="input" value={f.list} onChange={(e) => set('list', e.target.value)} /></label>
        </div>
        <div className="col small" style={{ gap: 6 }}>Prioridade
          <div className="segmentos prioridade">
            {PRIORIDADES.map((p) => <button key={p.id} type="button" className={prioridade === p.id ? 'on' : ''} style={{ ['--cor' as string]: p.cor }} onClick={() => setPrioridade(p.id)}>{p.nome}</button>)}
          </div>
        </div>
        <div className="col small avisos-tarefa" style={{ gap: 8 }}>
          <span><Ic e="🔔" /> Me avisar antes</span>
          <div className="segmentos multi" role="group" aria-label="Me avisar antes">
            {OPCOES_AVISO.map((o) => <button key={o.min} type="button" className={antes.includes(o.min) ? 'on' : ''} aria-pressed={antes.includes(o.min)} onClick={() => alternarAntes(o.min)}>{o.nome}</button>)}
          </div>
          <button type="button" className={`tag add contagem-liga ${contagem ? 'on' : ''}`} style={{ alignSelf: 'flex-start' }} aria-pressed={!!contagem} onClick={() => setContagem(contagem ? null : CONTAGEM_PADRAO)}>
            <Ic e="⏱️" /> {contagem ? 'Contagem regressiva ligada' : 'Ligar contagem regressiva (para não me atrasar)'}
          </button>
          {contagem && (
            <>
              <span className="muted">Começa a contar a partir de:</span>
              <div className="segmentos" role="group" aria-label="Começa a contar a partir de">
                {OPCOES_CONTAGEM.map((o) => <button key={o.min} type="button" className={contagem === o.min ? 'on' : ''} aria-pressed={contagem === o.min} onClick={() => setContagem(o.min)}>{o.nome} antes</button>)}
              </div>
            </>
          )}
          {(antes.length > 0 || contagem) && !f.due_date && <span className="aviso-falta">Escolha o dia da tarefa para os avisos funcionarem.</span>}
          {(antes.length > 0 || contagem) && f.due_date && !f.due_time && <span className="muted">Sem hora: conto a partir das 09:00 desse dia.</span>}
        </div>
        <details className="mais-detalhes" open={temDetalhes}>
          <summary>Mais detalhes <span className="small muted">(passo pequeno, subtarefas, IA, foto, notas…)</span></summary>
          <div className="col" style={{ gap: 14, marginTop: 12 }}>
            <label className="col small">Primeiro passo (bem pequeno)<input className="input" value={f.first_step} onChange={(e) => set('first_step', e.target.value)} placeholder="Ex.: abrir o arquivo" /></label>
            <div className="col small" style={{ gap: 6 }}>Subtarefas
              <ul className="subs">
                {subs.map((x, k) => (
                  <li key={k}>
                    <button type="button" className={`caixinha ${x.done ? 'ok' : ''}`} style={{ width: 18, height: 18, padding: 0 }} aria-label={x.done ? 'Desmarcar' : 'Marcar'} onClick={() => setSubs(subs.map((y, z) => (z === k ? { ...y, done: !y.done } : y)))} />
                    <input value={x.t} onChange={(e) => setSubs(subs.map((y, z) => (z === k ? { ...y, t: e.target.value } : y)))} aria-label="Subtarefa" />
                    <button type="button" aria-label="Tirar subtarefa" onClick={() => setSubs(subs.filter((_, z) => z !== k))}>×</button>
                  </li>
                ))}
              </ul>
              <button type="button" className="tag add" style={{ alignSelf: 'flex-start' }} onClick={() => setSubs([...subs, { t: '', done: false }])}>+ subtarefa</button>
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
            <div className="row" style={{ gap: 8 }}>
              <label className="btn ghost"><Ic e="📷" /> {foto ? 'Trocar foto' : 'Lembrete com foto'}<input type="file" accept="image/*" capture="environment" style={{ display: 'none' }} onChange={(e) => { const f = e.target.files?.[0]; if (f) anexar(f); }} /></label>
              {foto && <img src={foto.dados.foto} alt="" style={{ height: 48, borderRadius: 8 }} />}
              {foto && <button type="button" className="btn link" onClick={async () => { await supabase.from('itens').delete().eq('id', foto.id); toast('Foto tirada'); }}>Tirar foto</button>}
            </div>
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
