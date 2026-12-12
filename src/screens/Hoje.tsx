import { Ic } from '../components/Ic';
import { BotaoMural } from '../components/BotaoMural';
import { eventoDoMural, feitaNoMural } from '../mural';
import { Titulo } from '../components/Titulo';
import { useEffect, useState } from 'react';
import { useTempus, todayTasks, lateTasks, doneToday, openTasks } from '../store';
import { Avisos } from '../components/Avisos';
import { ListaArrastavel } from '../components/ListaArrastavel';
import { useOrdem } from '../ordem';
import { Help } from '../components/Help';
import { TaskRow } from '../components/TaskRow';
import { CuidadosHoje } from '../components/Cuidados';
import { AjudaDoDia } from '../components/AjudaDoDia';
import { Surpresas } from '../components/Surpresas';
import { toast } from '../components/Toast';
import { Vazio } from '../components/Vazio';
import { FimDoDia } from '../components/FimDoDia';
import { useLeitura } from '../leitura';
import { useMare } from '../humor';
import { Caminho } from '../components/Caminho';
import { RevisaoDoDia } from '../components/RevisaoDoDia';
import { longDate, today, tomorrow } from '../dates';

// Linha do tempo do dia: o que já passou fica clarinho e uma linha marca o "agora".
function LinhaDoTempo({ itens }: { itens: { id: string; title: string; time: string; google: boolean; mural?: boolean }[] }) {
  const [agora, setAgora] = useState(() => new Date().toTimeString().slice(0, 5));
  useEffect(() => { const i = setInterval(() => setAgora(new Date().toTimeString().slice(0, 5)), 60000); return () => clearInterval(i); }, []);
  const diaTodo = itens.filter((t) => !/^\d/.test(t.time));
  const comHora = itens.filter((t) => /^\d/.test(t.time));
  const corte = comHora.findIndex((t) => t.time > agora);
  const pos = corte === -1 ? comHora.length : corte;
  const Item = ({ t, passou }: { t: (typeof itens)[number]; passou?: boolean }) => (
    <div className={`lt-item ${passou ? 'passou' : ''}`}>
      <span className="lt-hora">{t.time}</span>
      <div className={`lt-caixa ${t.google ? 'google' : ''}`}>{t.title}{t.google ? <span className="small muted"> · Google</span> : null}{(t.google ? eventoDoMural(t.title) : t.mural) && <div><BotaoMural {...(t.google ? { titulo: t.title } : { taskId: t.id })} /></div>}</div>
    </div>
  );
  return (
    <div className="linha-tempo">
      {diaTodo.map((t) => <Item key={t.id} t={t} />)}
      {comHora.slice(0, pos).map((t) => <Item key={t.id} t={t} passou />)}
      <div className="lt-agora" aria-label={`Agora, ${agora}`}>agora · {agora}</div>
      {comHora.slice(pos).map((t) => <Item key={t.id} t={t} />)}
    </div>
  );
}

export function Hoje() {
  const { tasks, settings, badDay, postpone, events, google, updateTask } = useTempus();
  const { leitura } = useLeitura();
  const conta = leitura.contagem;
  const { mare, limite: limiteMare } = useMare();
  const todas = todayTasks(tasks, badDay).filter((t) => !(t.tags || []).includes('cuidado'));
  const list = mare === 'vazia' ? todas.slice(0, 2) : todas;
  const guardadasMare = todas.length - list.length;
  const { ordenar } = useOrdem();
  const ordenadas = ordenar('hoje', list);
  const proximo = ordenadas[0];
  const resto = ordenadas.slice(1);
  const late = lateTasks(tasks);
  const done = doneToday(tasks);
  const limit = limiteMare(settings.daily_limit);
  const total = list.length + done.filter((t) => t.planned).length;
  const timed = [
    ...openTasks(tasks).filter((t) => t.due_date === today() && t.due_time).map((t) => ({ id: t.id, title: t.title, time: (t.due_time as string).slice(0, 5), google: false, mural: feitaNoMural(t) })),
    ...events.filter((e) => e.date === today()).map((e) => ({ id: e.id, title: e.title, time: e.time || 'Dia todo', google: true })),
  ].sort((a, b) => a.time.localeCompare(b.time));

  const moveExtra = async () => {
    const extra = list.filter((t) => !t.essential).slice(Math.max(0, limit - (total - list.length)));
    for (const t of extra) await postpone(t, tomorrow());
    toast(`${extra.length} ${extra.length === 1 ? 'tarefa foi' : 'tarefas foram'} para amanhã`);
  };

  return (
    <>
      <Titulo id="hoje" extra={longDate()} />
      <Avisos>
        {late.length > 0 && !badDay ? (
          <div className="row revisar">
            <span className="grow" style={{ minWidth: 220 }}><Ic e="🗂️" /> <strong>Para revisar:</strong> {late.length === 1 ? 'uma tarefa de outro dia.' : 'algumas tarefas de outros dias.'} Quer trazer para hoje ou deixar para amanhã?</span>
            <button className="btn" style={{ background: 'var(--card)' }} onClick={async () => { for (const t of late) await postpone(t, today()); toast('Trouxe para hoje'); }}>Hoje</button>
            <button className="btn" style={{ background: 'var(--card)' }} onClick={async () => { for (const t of late) await postpone(t, tomorrow()); toast('Remarcado para amanhã'); }}>Amanhã</button>
          </div>
        ) : null}
        {total > limit && !badDay ? (
          <div className="row soft" style={{ borderRadius: 14, padding: '10px 14px' }}>
            <span className="grow">O dia ficou cheio. Quer deixar mais leve?</span>
            <button className="btn" style={{ background: 'var(--card)' }} onClick={moveExtra}>Mover o resto para amanhã</button>
          </div>
        ) : null}
        <RevisaoDoDia />
        <AjudaDoDia />
        <Surpresas diaCalmo={list.length <= 2} />
      </Avisos>

      <div className="hoje-blocos">
        <div className="col" style={{ gap: 20, minWidth: 0 }}>
          {list.length === 0 && guardadasMare === 0 && (
            <section className="card col" aria-label="Dia concluído"><FimDoDia /></section>
          )}
          {proximo && (
            <section className="card col hoje-proximo" aria-label="Próxima tarefa">
              <h2 className="h2"><Ic e="👉" /> Próximo</h2>
              <ListaArrastavel chave="hoje-topo" chaveOrdem="hoje" tarefas={[proximo]} ordenada depois={resto.map((t) => t.id)} />
            </section>
          )}
          {list.length > 0 && <section className="card col" aria-label="Tarefas de hoje">
            <div className="row" style={{ gap: 8 }}>
              <h2 className="h2 grow">{badDay ? 'Só o essencial' : proximo ? 'Depois dele' : 'Lista do dia'}</h2>
              {conta && <span className="small muted">{list.length} hoje · limite {limit}</span>}
              <Help label="O que é o limite do dia?">Dia cheio cansa. Quando passar do limite, o Tempus avisa e ajuda a mover o resto para amanhã. Você muda o limite em Ajustes. A maré (no check-in da manhã) também muda quantas aparecem.</Help>
            </div>
            {guardadasMare > 0 && <div className="small muted"><Ic e="🌊" /> Maré vazia: {guardadasMare === 1 ? 'uma tarefa está esperando' : 'algumas tarefas estão esperando'} a maré subir.</div>}
            {conta && <div className="bar"><div style={{ width: `${Math.min(100, (total / limit) * 100)}%`, background: 'var(--primary)' }} /></div>}
            <ListaArrastavel chave="hoje-lista" chaveOrdem="hoje" tarefas={resto} ordenada antes={proximo ? [proximo.id] : []} entrar={async (t) => { if (t.due_date !== today()) await updateTask(t.id, { due_date: today() }); }} vazio={<Vazio desenho="xicara" titulo={proximo ? 'Só essa por agora.' : 'Nada para hoje.'} texto={proximo ? 'Uma de cada vez já está ótimo. Arraste pela alça ⠿ para mudar a ordem.' : 'Aproveite. Se lembrar de algo, toque em + Anotar.'} />} />
          </section>}
          <Caminho feitas={done.length} total={done.length + list.length} />
        </div>

        <div className="col" style={{ gap: 20, minWidth: 0 }}>
        <CuidadosHoje />
        <section className="card col" aria-label="Agenda de hoje">
          <h2 className="h2"><Ic e="📅" /> Agenda</h2>
          <div className="small">{google.connected ? (google.error ? <span className="warn">Google Agenda com problema. Veja em Ajustes.</span> : <span className="ok">● Google Agenda conectado</span>) : <span className="muted">Conecte o Google Agenda em Ajustes.</span>}</div>
          {timed.length ? <LinhaDoTempo itens={timed} /> : <Vazio desenho="sol" titulo="Dia livre de horários." />}
        </section>
        </div>
      </div>

      <section className="card row" aria-label="Feito hoje">
        <h2 className="h2" style={{ marginRight: 6 }}>Feito hoje</h2>
        {done.length ? <div className="mural">{done.map((t, i) => <span key={t.id} style={{ background: ['#E4EEE6', '#E3ECF4', '#F4EBDD', '#EDE6F3', '#F3E5E1'][i % 5], color: '#2C3430' }}>✓ {t.title}</span>)}</div> : <span className="muted">Ainda nada. Tudo bem, o dia ainda está acontecendo.</span>}
      </section>
    </>
  );
}
