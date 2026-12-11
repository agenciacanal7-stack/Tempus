import { Titulo } from '../components/Titulo';
import { Vazio } from '../components/Vazio';
import { useTempus, levelInfo, streak } from '../store';
import { Help } from '../components/Help';
import { Missoes, Loja, recomecos } from '../components/ArcadeExtras';

export function Arcade() {
  const { tasks, xp, xpEvents } = useTempus();
  const { level, inLevel, need } = levelInfo(xp);
  const doneCount = tasks.filter((t) => t.done_at).length;
  const s = streak(tasks);
  const has = (r: string) => xpEvents.some((e) => e.reason === r);
  const conquistas = [
    { nome: 'Primeiro passo', desc: 'Concluir a primeira tarefa', ok: doneCount >= 1 },
    { nome: 'Pegando ritmo', desc: '10 tarefas feitas', ok: doneCount >= 10 },
    { nome: 'Máquina', desc: '50 tarefas feitas', ok: doneCount >= 50 },
    { nome: 'Centenária', desc: '100 tarefas feitas', ok: doneCount >= 100 },
    { nome: 'Semana firme', desc: '5 dias seguidos', ok: s >= 5 },
    { nome: 'Domou a chata', desc: 'Fazer uma tarefa que vinha adiando', ok: has('Tarefa que vinha adiando') },
    { nome: 'Destravei', desc: 'Usar o botão Travei', ok: has('Destravei') },
    { nome: 'Pausa de respeito', desc: 'Fazer uma pausa boa', ok: has('Pausa boa') },
    { nome: 'Caçador de tesouro', desc: 'Vencer uma tarefa marcada como chata', ok: has('Tesouro: tarefa chata vencida') },
    { nome: 'Voltei', desc: 'Recomeçar depois de uns dias parado', ok: recomecos(tasks) >= 1 },
    { nome: 'Autocuidado', desc: 'Marcar água, remédio ou comida', ok: has('Me cuidei') },
  ];
  return (
    <>
      <Titulo id="arcade" />
      <section className="card row" style={{ gap: 14 }}>
        <span style={{ fontSize: 36 }}>🔄</span>
        <div className="grow"><b style={{ fontSize: 22 }}>{recomecos(tasks)} recomeços</b><div className="small muted">Cada vez que você voltou depois de uns dias parado. Voltar é o que importa, não a sequência perfeita.</div></div>
      </section>
      <Missoes />
      <section className="card col tesouro">
        <div className="row" style={{ gap: 8 }}><h2 className="h2 grow">🗝️ Caça ao tesouro</h2><Help label="Como funciona a caça ao tesouro?">Marque uma tarefa chata pelo menu ⋯ dela ("É chata"). Cada tarefa chata vencida abre um baú: +15 XP de bônus.</Help></div>
        <div className="row" style={{ gap: 10 }}>
          <span style={{ fontSize: 28 }}>{'🧰'.repeat(Math.min(8, xpEvents.filter((e) => e.reason === 'Tesouro: tarefa chata vencida').length)) || '🔒'}</span>
          <span className="small muted grow">{xpEvents.filter((e) => e.reason === 'Tesouro: tarefa chata vencida').length} baús abertos</span>
        </div>
        {tasks.filter((t) => !t.done_at && !t.status && (t.tags || []).includes('chata')).map((t) => <div key={t.id} className="small">🗝️ {t.title}</div>)}
        {!tasks.some((t) => !t.done_at && !t.status && (t.tags || []).includes('chata')) && <div className="small muted">Nenhum tesouro escondido agora. Marque uma tarefa chata pelo menu ⋯.</div>}
      </section>
      <div className="grid3">
        <section className="card col">
          <div className="row" style={{ gap: 8 }}><div className="label grow">Nível</div><Help label="Como ganho XP?">Tarefa feita: +10. Tarefa que você vinha adiando: +5 de bônus. Tarefa chata (tesouro): +15. Cada 5 min de foco: +2. Pausa boa: +5. Cuidar de você: +2. Fazer algo fora do plano: +5.</Help></div>
          <div style={{ fontSize: 48, fontWeight: 800, color: 'var(--primary)' }}>{level}</div>
          <div className="bar"><div style={{ width: `${(inLevel / need) * 100}%` }} /></div>
          <div className="small muted">{inLevel} / {need} XP para o nível {level + 1}</div>
        </section>
        <section className="card col">
          <div className="label">Sequência</div>
          <div style={{ fontSize: 48, fontWeight: 800 }}>{s} {s === 1 ? 'dia' : 'dias'}</div>
          <div className="small muted">Dias seguidos com pelo menos uma tarefa feita.</div>
        </section>
        <section className="card col">
          <div className="label">Total</div>
          <div style={{ fontSize: 48, fontWeight: 800 }}>{xp} XP</div>
          <div className="small muted">{doneCount} tarefas feitas desde o começo.</div>
        </section>
      </div>
      <section className="card col">
        <h2 className="h2">Conquistas</h2>
        <div className="grid3">
          {conquistas.map((c) => (
            <div key={c.nome} className={c.ok ? 'soft' : ''} style={{ borderRadius: 16, padding: 14, border: '1px solid var(--line)', opacity: c.ok ? 1 : 0.6 }}>
              <div style={{ fontWeight: 800 }}>{c.ok ? '★ ' : ''}{c.nome}</div>
              <div className="small muted">{c.desc}</div>
            </div>
          ))}
        </div>
      </section>
      <section className="card col">
        <h2 className="h2">Últimos pontos</h2>
        {xpEvents.slice(0, 8).map((e, i) => <div key={i} className="row small"><span className="grow">{e.reason}</span><b>+{e.points}</b></div>)}
        {!xpEvents.length && <Vazio desenho="sol" titulo="Sua jornada começa aqui" texto="Conclua uma tarefa para ganhar os primeiros pontos." />}
        <div className="small muted">Em breve: missões do dia, loja de recompensas e o chefão da semana.</div>
      </section>
      <Loja />
    </>
  );
}
