import { useEffect, useState } from 'react';
import { Ic } from './Ic';
import { toast } from './Toast';
import type { Task } from '../store';
import { useAlertas, alertaDe, salvarAlertaDaTarefa, OPCOES_AVISO, OPCOES_CONTAGEM, nomeAntes } from '../alertas';

// Escolha dos avisos da tarefa (1 semana ... 10 min) e da contagem regressiva. Tudo por toque.
export function AvisosEscolha({ antes, onAntes, contagem, onContagem, dia, hora }: { antes: number[]; onAntes: (v: number[]) => void; contagem: number | null; onContagem: (v: number | null) => void; dia: string | null; hora: string | null }) {
  const alternar = (m: number) => onAntes(antes.includes(m) ? antes.filter((x) => x !== m) : [...antes, m].sort((a, b) => b - a));
  const algum = antes.length > 0 || !!contagem;
  return (
    <div className="col small avisos-tarefa" style={{ gap: 8 }}>
      <span><Ic e="🔔" /> Me avisar antes</span>
      <div className="segmentos multi" role="group" aria-label="Me avisar antes">
        {OPCOES_AVISO.map((o) => <button key={o.min} type="button" className={antes.includes(o.min) ? 'on' : ''} aria-pressed={antes.includes(o.min)} onClick={() => alternar(o.min)}>{o.nome}</button>)}
      </div>
      <span><Ic e="⏱️" /> Contagem regressiva (para não me atrasar)</span>
      <ContagemEscolha valor={contagem} onChange={onContagem} />
      {algum && !dia && <span className="aviso-falta">Escolha o dia da tarefa para os avisos funcionarem.</span>}
      {algum && dia && !hora && <span className="muted">Sem hora: conto a partir das 09:00 desse dia.</span>}
    </div>
  );
}

// Contagem: desligada, atalhos de um toque ou "Outro tempo" com + e − (nada digitado).
function ContagemEscolha({ valor, onChange }: { valor: number | null; onChange: (v: number | null) => void }) {
  const atalho = valor !== null && OPCOES_CONTAGEM.some((o) => o.min === valor);
  const [outro, setOutro] = useState(valor !== null && !atalho);
  const v = valor || 60;
  const dias = Math.floor(v / 1440), horas = Math.floor((v % 1440) / 60), mins = v % 60;
  const mudar = (delta: number) => onChange(Math.min(30 * 1440, Math.max(5, v + delta)));
  const passo = (nome: string, n: number, delta: number) => (
    <div className="contagem-passo">
      <button type="button" aria-label={`Menos ${nome}`} disabled={v - delta < 5} onClick={() => mudar(-delta)}>−</button>
      <span><b>{n}</b> {nome}</span>
      <button type="button" aria-label={`Mais ${nome}`} onClick={() => mudar(delta)}>+</button>
    </div>
  );
  return (
    <>
      <div className="segmentos" role="group" aria-label="Começar a contar">
        <button type="button" className={valor === null ? 'on' : ''} aria-pressed={valor === null} onClick={() => { onChange(null); setOutro(false); }}>Desligada</button>
        {OPCOES_CONTAGEM.map((o) => <button key={o.min} type="button" className={!outro && valor === o.min ? 'on' : ''} aria-pressed={!outro && valor === o.min} onClick={() => { onChange(o.min); setOutro(false); }}>{o.nome} antes</button>)}
        <button type="button" className={outro ? 'on' : ''} aria-pressed={outro} onClick={() => { setOutro(true); if (valor === null) onChange(60); }}>Outro tempo</button>
      </div>
      {outro && (
        <div className="contagem-outro">
          {passo('dias', dias, 1440)}
          {passo('h', horas, 60)}
          {passo('min', mins, 5)}
          <span className="muted">Começa a contar {nomeAntes(v)} antes.</span>
        </div>
      )}
    </>
  );
}

// Na tela de ver a tarefa: muda e já salva, sem abrir o editor.
export function AvisosAoVivo({ task }: { task: Task }) {
  const alerta = alertaDe(useAlertas(), task.id);
  const [antes, setAntes] = useState<number[]>(alerta?.dados.antes || []);
  const [contagem, setContagem] = useState<number | null>(alerta?.dados.contagem ?? null);
  const [aberto, setAberto] = useState(false);
  useEffect(() => { setAntes(alerta?.dados.antes || []); setContagem(alerta?.dados.contagem ?? null); }, [alerta?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const salvar = (a: number[], c: number | null) => {
    setAntes(a); setContagem(c);
    salvarAlertaDaTarefa({ task_id: task.id, antes: a, contagem: c }).catch(() => toast('Não consegui guardar os avisos. Tente de novo.'));
  };
  const resumo = [contagem ? `⏱️ Contagem ${nomeAntes(contagem)} antes` : '', antes.length ? `🔔 ${antes.map(nomeAntes).join(', ')}` : ''].filter(Boolean).join(' · ');
  return (
    <div className="ver-bloco avisos-ver">
      <button type="button" className="avisos-ver-topo" aria-expanded={aberto} onClick={() => setAberto(!aberto)}>
        <span className="grow" style={{ textAlign: 'left' }}><b><Ic e="⏱️" /> Contagem e avisos</b><br /><span className="small muted">{resumo || 'Desligados. Toque para escolher.'}</span></span>
        <span aria-hidden>{aberto ? '▴' : '▾'}</span>
      </button>
      {aberto && <AvisosEscolha antes={antes} onAntes={(a) => salvar(a, contagem)} contagem={contagem} onContagem={(c) => salvar(antes, c)} dia={task.due_date} hora={task.due_time} />}
    </div>
  );
}
