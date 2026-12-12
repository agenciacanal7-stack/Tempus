import { trabalhar } from '../iaTrabalho';
import { useState } from 'react';
import { useTempus, type Task } from '../store';
import { falar, pararVoz, type RespostaIA } from '../ia';
import { shortDate } from '../dates';
import { toast } from './Toast';

const CARGA: Record<string, { nome: string; cor: string }> = {
  leve: { nome: '🌤️ Dia leve', cor: '#6F8F7A' },
  equilibrado: { nome: '🌥️ Equilibrado', cor: '#6E8FB0' },
  pesado: { nome: '🌧️ Está pesado', cor: '#B08A5C' },
};

// Mostra a resposta da IA e deixa a pessoa escolher o que aplicar. Nada muda sem um toque.
export function RespostaCard({ r: bruta, alvo, onFeito }: { r: RespostaIA; alvo?: Task | null; onFeito?: () => void }) {
  const { tasks, updateTask, addTask } = useTempus();
  const r = { ...bruta, mudancas: bruta.mudancas.filter((m) => tasks.some((t) => t.id === m.id)) };
  const [marcadas, setMarcadas] = useState<boolean[]>(() => r.mudancas.map(() => true));
  const [novasOn, setNovasOn] = useState<boolean[]>(() => r.novas.map(() => true));
  const [falando, setFalando] = useState(false);
  const [feito, setFeito] = useState<string[]>([]);
  const nomeDe = (id: string) => tasks.find((t) => t.id === id)?.title || 'tarefa';
  const quando = (d: string, h: string) => [d ? shortDate(d) : '', h ? `às ${h}` : ''].filter(Boolean).join(' ') || 'sem data';

  const aplicar = async () => {
    const antes: { id: string; patch: Partial<Task> }[] = [];
    let n = 0;
    for (let i = 0; i < r.mudancas.length; i++) {
      if (!marcadas[i]) continue;
      const m = r.mudancas[i];
      const t = tasks.find((x) => x.id === m.id);
      if (!t) continue;
      const patch: Partial<Task> = {};
      if (m.data) patch.due_date = m.data;
      if (m.hora) patch.due_time = m.hora; else if (m.data && m.data !== t.due_date) patch.due_time = null;
      if (m.titulo) patch.title = m.titulo;
      antes.push({ id: t.id, patch: { due_date: t.due_date, due_time: t.due_time, title: t.title } });
      await updateTask(t.id, patch);
      n++;
    }
    setFeito((f) => [...f, 'mudancas']);
    toast(`${n} ${n === 1 ? 'mudança aplicada' : 'mudanças aplicadas'}`, { label: 'Desfazer', run: async () => { for (const a of antes) await updateTask(a.id, a.patch); } });
    onFeito?.();
  };
  const criar = async () => {
    let n = 0;
    for (let i = 0; i < r.novas.length; i++) {
      if (!novasOn[i]) continue;
      const x = r.novas[i];
      await addTask(x.titulo, { title: x.titulo, due_date: x.data || null, due_time: x.hora || null, minutes: x.duracao_min || null, repeat: x.repetir || null, source: 'ia' });
      n++;
    }
    setFeito((f) => [...f, 'novas']);
    toast(`${n} ${n === 1 ? 'item criado' : 'itens criados'}`);
    onFeito?.();
  };
  const usarPassos = async () => {
    const passos = r.subtarefas.map((t) => ({ t, done: false }));
    if (alvo) { await updateTask(alvo.id, { subtasks: [...(alvo.subtasks || []), ...passos] }); toast('Passos adicionados na tarefa'); }
    setFeito((f) => [...f, 'subs']);
    onFeito?.();
  };

  return (
    <div className="resposta-ia" aria-live="polite">
      <div className="row" style={{ gap: 8, alignItems: 'flex-start' }}>
        <div className="grow resposta-texto">{r.texto.split('\n').filter(Boolean).map((l, i) => <p key={i}>{l}</p>)}</div>
        <button type="button" className="btn ghost" style={{ minHeight: 38, padding: '6px 12px' }} aria-label={falando ? 'Parar' : 'Ouvir'}
          onClick={async () => { if (falando) { pararVoz(); setFalando(false); return; } setFalando(true); try { await falar(r.texto); } finally { setTimeout(() => setFalando(false), 1500); } }}>{falando ? '■ Parar' : '🔊 Ouvir'}</button>
      </div>
      {CARGA[r.carga] && <span className="tag" style={{ background: CARGA[r.carga].cor, color: '#fff', alignSelf: 'flex-start' }}>{CARGA[r.carga].nome}</span>}
      {r.escolha && <div className="resposta-escolha">👉 {r.escolha}</div>}
      {r.titulo && alvo && !feito.includes('titulo') && (
        <div className="row" style={{ gap: 8 }}>
          <span className="grow">“{r.titulo}”</span>
          <button className="btn" onClick={async () => { await updateTask(alvo.id, { title: r.titulo }); setFeito((f) => [...f, 'titulo']); toast('Título trocado', { label: 'Desfazer', run: () => updateTask(alvo.id, { title: alvo.title }) }); }}>Usar este título</button>
        </div>
      )}
      {r.mudancas.length > 0 && !feito.includes('mudancas') && (
        <div className="col" style={{ gap: 6 }}>
          <b className="small">Sugestões de mudança</b>
          {r.mudancas.map((m, i) => (
            <label key={i} className="row resposta-item" style={{ gap: 10, flexWrap: 'nowrap' }}>
              <input type="checkbox" checked={marcadas[i]} onChange={(e) => setMarcadas(marcadas.map((x, k) => (k === i ? e.target.checked : x)))} style={{ width: 20, height: 20 }} />
              <span className="grow"><b>{m.titulo || nomeDe(m.id)}</b> → {quando(m.data, m.hora)}{m.motivo ? <span className="small muted"> · {m.motivo}</span> : null}</span>
            </label>
          ))}
          <button className="btn primary" style={{ alignSelf: 'flex-start' }} onClick={aplicar}>Aplicar escolhidas</button>
        </div>
      )}
      {r.novas.length > 0 && !feito.includes('novas') && (
        <div className="col" style={{ gap: 6 }}>
          <b className="small">Para criar</b>
          {r.novas.map((x, i) => (
            <label key={i} className="row resposta-item" style={{ gap: 10, flexWrap: 'nowrap' }}>
              <input type="checkbox" checked={novasOn[i]} onChange={(e) => setNovasOn(novasOn.map((y, k) => (k === i ? e.target.checked : y)))} style={{ width: 20, height: 20 }} />
              <span className="grow"><b>{x.titulo}</b> · {quando(x.data, x.hora)}{x.duracao_min ? ` · ${x.duracao_min} min` : ''}{x.repetir ? ' · ↻' : ''}</span>
            </label>
          ))}
          <button className="btn primary" style={{ alignSelf: 'flex-start' }} onClick={criar}>Criar escolhidas</button>
        </div>
      )}
      {r.subtarefas.length > 0 && !feito.includes('subs') && (
        <div className="col" style={{ gap: 6 }}>
          <ul className="nota-topicos">{r.subtarefas.map((s, i) => <li key={i}>{s}</li>)}</ul>
          {alvo && <button className="btn" style={{ alignSelf: 'flex-start' }} onClick={usarPassos}>Adicionar como passos da tarefa</button>}
        </div>
      )}
    </div>
  );
}

// Botão que chama a IA e mostra a resposta embaixo. Usado em vários lugares.
const ETAPAS: Record<string, string[]> = {
  manha: ['Olhando o seu dia…', 'Vendo o que é essencial…', 'Escolhendo por onde começar…'],
  semana: ['Compreendendo a sua agenda…', 'Distribuindo as tarefas pela semana…', 'Deixando folga nos dias…', 'Estruturando a semana…'],
  atrasei: ['Vendo o que sobrou do dia…', 'Reorganizando os horários…', 'Montando o novo plano…'],
  horario: ['Procurando espaços livres…', 'Comparando com a agenda…', 'Escolhendo o melhor horário…'],
  travado: ['Olhando a tarefa…', 'Quebrando em passos bem pequenos…'],
  decidir: ['Pesando as opções…', 'Olhando prazo e energia…', 'Escolhendo…'],
  detetive: ['Olhando o que foi adiado…', 'Procurando o padrão…'],
  resumo: ['Lendo o seu dia…', 'Escrevendo o resumo…', 'Preparando a voz…'],
  conversa: ['Ouvindo…', 'Pensando na resposta…'],
  editar: ['Procurando o que mudar…', 'Preparando a mudança…'],
  celebrar: ['Olhando o que você fez hoje…', 'Escrevendo com carinho…'],
  rotina: ['Olhando o que se repete…', 'Montando a rotina…'],
};

export function useChamada() {
  const [carregando, setCarregando] = useState('');
  const [resposta, setResposta] = useState<{ chave: string; r: RespostaIA } | null>(null);
  const rodar = async (chave: string, fn: () => Promise<RespostaIA>) => {
    setCarregando(chave);
    setResposta(null);
    try {
      const r = await trabalhar('IA trabalhando', ETAPAS[chave] || ['Lendo o seu dia…', 'Pensando com calma…', 'Montando a resposta…'], fn, () => ({ resumo: 'Pronto! A resposta está na tela.' }), { sumirEm: 3500 });
      setResposta({ chave, r });
    } catch { /* a central da IA já mostra o erro */ } finally { setCarregando(''); }
  };
  return { carregando, resposta, rodar, limpar: () => setResposta(null) };
}
