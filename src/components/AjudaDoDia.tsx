import { Ic, comIcone } from './Ic';
import { useState } from 'react';
import { useTempus, openTasks } from '../store';
import { useAssistente } from '../ia';
import { RespostaCard, useChamada } from './RespostaIA';
import { toast } from './Toast';

// No Hoje: o coach da manhã e o "amigo honesto", num cartão só e discreto.
export function AjudaDoDia() {
  const { tasks, updateTask, setStatus } = useTempus();
  const pedir = useAssistente();
  const { carregando, resposta, rodar } = useChamada();
  const [dispensada, setDispensada] = useState<string[]>(() => JSON.parse(sessionStorage.getItem('tempus.amigo') || '[]'));
  const empurrada = openTasks(tasks).filter((t) => (t.postponed || 0) >= 3 && !dispensada.includes(t.id)).sort((a, b) => (b.postponed || 0) - (a.postponed || 0))[0];
  const dispensar = (id: string) => { const n = [...dispensada, id]; setDispensada(n); sessionStorage.setItem('tempus.amigo', JSON.stringify(n)); };
  const manha = new Date().getHours() < 13;
  const tarde = new Date().getHours() >= 17;
  if (!empurrada && !manha && !tarde) return null;
  return (
    <section className="card col ia-grupo" aria-label="Ajuda da IA">
      <div className="row" style={{ gap: 8 }}>
        {manha && <button className="btn" disabled={!!carregando} onClick={() => rodar('manha', () => pedir('manha'))}>{comIcone(carregando === 'manha' ? '✦ Pensando…' : '☀️ Por onde começo hoje?')}</button>}
        {tarde && <button className="btn" disabled={!!carregando} onClick={() => rodar('celebrar', () => pedir('celebrar'))}>{comIcone(carregando === 'celebrar' ? '✦ Pensando…' : '🎉 O que eu fiz de bom hoje?')}</button>}
      </div>
      {resposta && resposta.chave !== 'passos' && <RespostaCard r={resposta.r} />}
      {empurrada && (
        <div className="amigo">
          <div><Ic e="💬" /> Você já deixou <b>“{empurrada.title}”</b> para depois {empurrada.postponed} vezes. Tudo bem, acontece. O que está pesando nela?</div>
          <div className="row" style={{ gap: 8 }}>
            <button className="btn" disabled={!!carregando} onClick={() => rodar('passos', () => pedir('passos', empurrada.title))}>{comIcone(carregando === 'passos' ? '✦ …' : '🪜 Está grande demais')}</button>
            <button className="btn ghost" onClick={async () => { await updateTask(empurrada.id, { priority: 'pode_esperar', essential: false, due_date: null, due_time: null }); toast('Movida para "pode esperar", sem data', { label: 'Desfazer', run: () => updateTask(empurrada.id, { priority: empurrada.priority, due_date: empurrada.due_date, due_time: empurrada.due_time }) }); }}><Ic e="🌱" /> Pode esperar</button>
            <button className="btn ghost" onClick={() => setStatus(empurrada, 'nao_farei')}><Ic e="🙅" /> Não vou fazer</button>
            <button className="btn link" onClick={() => dispensar(empurrada.id)}>Agora não</button>
          </div>
          {resposta?.chave === 'passos' && <RespostaCard r={resposta.r} alvo={empurrada} />}
        </div>
      )}
    </section>
  );
}
