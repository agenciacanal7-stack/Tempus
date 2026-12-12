import { Ic, comIcone } from '../components/Ic';
import { Titulo } from '../components/Titulo';
import { Vazio } from '../components/Vazio';
import { useState } from 'react';
import { useTempus, levelInfo, streak } from '../store';
import { Help } from '../components/Help';
import { Missoes, Loja, recomecos } from '../components/ArcadeExtras';

export function Arcade() {
  const { tasks, xp, xpEvents, name } = useTempus();
  const [aba, setAba] = useState(() => localStorage.getItem('tempus.arcade.aba') || 'missoes');
  const irAba = (a: string) => { setAba(a); localStorage.setItem('tempus.arcade.aba', a); };
  const { level, inLevel, need } = levelInfo(xp);
  const doneCount = tasks.filter((t) => t.done_at).length;
  const s = streak(tasks);
  const has = (r: string) => xpEvents.some((e) => e.reason === r);
  const conquistas = [
    { ic: '🌱', nome: 'Primeiro passo', desc: 'Concluir a primeira tarefa', ok: doneCount >= 1 },
    { ic: '🎵', nome: 'Pegando ritmo', desc: '10 tarefas feitas', ok: doneCount >= 10 },
    { ic: '⚙️', nome: 'Máquina', desc: '50 tarefas feitas', ok: doneCount >= 50 },
    { ic: '🏆', nome: 'Centenária', desc: '100 tarefas feitas', ok: doneCount >= 100 },
    { ic: '🔥', nome: 'Semana firme', desc: '5 dias seguidos', ok: s >= 5 },
    { ic: '💪', nome: 'Domou a chata', desc: 'Fazer uma tarefa que vinha adiando', ok: has('Tarefa que vinha adiando') },
    { ic: '🔓', nome: 'Destravei', desc: 'Usar o botão Travei', ok: has('Destravei') },
    { ic: '🌿', nome: 'Pausa de respeito', desc: 'Fazer uma pausa boa', ok: has('Pausa boa') },
    { ic: '🧰', nome: 'Caçador de tesouro', desc: 'Vencer uma tarefa marcada como chata', ok: has('Tesouro: tarefa chata vencida') },
    { ic: '🔄', nome: 'Voltei', desc: 'Recomeçar depois de uns dias parado', ok: recomecos(tasks) >= 1 },
    { ic: '💧', nome: 'Autocuidado', desc: 'Marcar água, remédio ou comida', ok: has('Me cuidei') },
  ];
  const ganhas = conquistas.filter((c) => c.ok).length;
  const blocos = 20;
  const cheios = Math.round((inLevel / need) * blocos);
  const ABAS: [string, string][] = [['missoes', '🎯 Missões'], ['conquistas', `🏆 Conquistas ${ganhas}/${conquistas.length}`], ['tesouro', '🗝️ Tesouro'], ['loja', '🛒 Loja'], ['placar', '📜 Placar']];
  const baus = xpEvents.filter((e) => e.reason === 'Tesouro: tarefa chata vencida').length;
  const chatas = tasks.filter((t) => !t.done_at && !t.status && (t.tags || []).includes('chata'));
  return (
    <>
      <Titulo id="arcade" />
      <section className="arcade-tela" aria-label="Placar">
        <div className="arcade-topo">
          <span className="pixel">PLAYER 1 · {(name || 'Você').toUpperCase()}</span>
          <Help label="Como ganho XP?">Tarefa feita: +10. Tarefa que você vinha adiando: +5 de bônus. Tarefa chata (tesouro): +15. Entregar antes do prazo: +2 (15 min antes) até +12 (3 dias antes), no máximo +30 por dia. Passinho da tarefa: +2. Cada 5 min de foco: +2. Pausa boa: +5. Cuidar de você: +2. Fazer algo fora do plano: +5.</Help>
        </div>
        <div className="arcade-nivel">
          <span className="pixel arcade-lv">LV {level}</span>
          <div className="arcade-blocos" role="img" aria-label={`${inLevel} de ${need} XP para o nível ${level + 1}`}>
            {Array.from({ length: blocos }, (_, i) => <i key={i} className={i < cheios ? 'on' : ''} />)}
          </div>
          <span className="arcade-falta">{need - inLevel} XP para o LV {level + 1}</span>
        </div>
        <div className="arcade-placar">
          <div><span className="pixel">SCORE</span><b>{xp}</b></div>
          <div><span className="pixel">STREAK</span><b>{s}<small> {s === 1 ? 'dia' : 'dias'}</small></b></div>
          <div><span className="pixel">TAREFAS</span><b>{doneCount}</b></div>
          <div><span className="pixel">RECOMEÇOS</span><b>{recomecos(tasks)}</b></div>
        </div>
      </section>

      <div className="arcade-abas" role="tablist">
        {ABAS.map(([id, nome]) => <button key={id} role="tab" aria-selected={aba === id} className={aba === id ? 'on' : ''} onClick={() => irAba(id)}>{comIcone(nome)}</button>)}
      </div>

      {aba === 'missoes' && <Missoes />}
      {aba === 'conquistas' && (
        <section className="card col">
          <div className="arcade-badges">
            {conquistas.map((c) => (
              <div key={c.nome} className={`arcade-badge ${c.ok ? 'ok' : ''}`} title={c.desc}>
                <span className="arcade-badge-ic" aria-hidden="true"><Ic e={c.ok ? c.ic : '🔒'} size={28} /></span>
                <b>{c.nome}</b>
                <small>{c.desc}</small>
              </div>
            ))}
          </div>
        </section>
      )}
      {aba === 'tesouro' && (
        <section className="card col tesouro">
          <div className="row" style={{ gap: 8 }}><h2 className="h2 grow">Caça ao tesouro</h2><Help label="Como funciona a caça ao tesouro?">Marque uma tarefa chata pelo menu ⋯ dela ("É chata"). Cada tarefa chata vencida abre um baú: +15 XP de bônus.</Help></div>
          <div className="row" style={{ gap: 10 }}>
            <span className="row" style={{ gap: 4 }}>{baus ? Array.from({ length: Math.min(8, baus) }, (_, i) => <Ic key={i} e="🧰" size={28} />) : <Ic e="🔒" size={28} />}</span>
            <span className="small muted grow">{baus} {baus === 1 ? 'baú aberto' : 'baús abertos'}</span>
          </div>
          {chatas.map((t) => <div key={t.id} className="small"><Ic e="🗝️" /> {t.title}</div>)}
          {!chatas.length && <div className="small muted">Nenhum tesouro escondido agora. Marque uma tarefa chata pelo menu ⋯.</div>}
        </section>
      )}
      {aba === 'loja' && <Loja />}
      {aba === 'placar' && (
        <section className="card col">
          <h2 className="h2">Últimos pontos</h2>
          {xpEvents.slice(0, 15).map((e, i) => <div key={i} className="arcade-linha"><span className="grow">{e.reason}</span><b className="pixel">{e.points > 0 ? '+' : ''}{e.points}</b></div>)}
          {!xpEvents.length && <Vazio desenho="sol" titulo="Sua jornada começa aqui" texto="Conclua uma tarefa para ganhar os primeiros pontos." />}
        </section>
      )}
    </>
  );
}
