import { Ic, comIcone } from './Ic';
import { useState } from 'react';
import { createPortal } from 'react-dom';
import { useTempus, doneToday, openTasks } from '../store';
import { useItens } from '../itens';
import { today, tomorrow } from '../dates';
import { marcarDiaEncerrado } from '../progressoDia';
import { toast } from './Toast';

type Diario = { dia: string; como: string; primeira?: string };
const COMO = ['😌 Leve', '🙂 Bom', '😐 Normal', '😮‍💨 Cansativo', '🌧️ Difícil'];

// Revisão do dia à noite, em 2 minutos: o que deu certo, como foi e a primeira de amanhã.
export function RevisaoDoDia() {
  const { tasks, updateTask, addXp } = useTempus();
  const diario = useItens<Diario>('diario');
  const [aberta, setAberta] = useState(false);
  const [passo, setPasso] = useState(0);
  const [como, setComo] = useState('');
  const hora = new Date().getHours();
  const feitaHoje = diario.itens.some((x) => x.dados.dia === today());
  if (hora < 19 || feitaHoje) return null;
  const feitas = doneToday(tasks);
  const amanha = openTasks(tasks).filter((t) => !t.due_date || t.due_date <= tomorrow()).slice(0, 6);
  const fechar = async (primeira?: string) => {
    await diario.criar({ dia: today(), como, primeira });
    marcarDiaEncerrado(today());
    if (primeira) { const t = tasks.find((x) => x.id === primeira); if (t) await updateTask(t.id, { due_date: tomorrow(), due_time: t.due_time || '09:00' }); }
    await addXp(5, 'Revisão do dia');
    setAberta(false);
    toast('Dia fechado. Bom descanso 🌙 +5 XP');
  };
  return (
    <>
      <section className="card row" style={{ gap: 10 }}>
        <span className="grow"><Ic e="🌙" /> <b>Fechar o dia</b> <span className="muted">· 2 minutos, sem cobrança</span></span>
        <button className="btn primary" onClick={() => { setAberta(true); setPasso(0); }}>Começar</button>
      </section>
      {aberta && createPortal(
        <div className="overlay" onClick={() => setAberta(false)}>
          <div className="modal" role="dialog" aria-label="Revisão do dia" onClick={(e) => e.stopPropagation()}>
            <div className="small muted">Passo {passo + 1} de 3</div>
            {passo === 0 && (<>
              <h2 className="h2">O que deu certo hoje</h2>
              {feitas.length ? <ul className="nota-topicos">{feitas.map((t) => <li key={t.id}>{t.title}</li>)}</ul> : <p className="muted">Nada marcado, e tudo bem. Descansar também conta.</p>}
              <button className="btn primary" onClick={() => setPasso(1)}>Continuar</button>
            </>)}
            {passo === 1 && (<>
              <h2 className="h2">Como foi o dia?</h2>
              <div className="col" style={{ gap: 8 }}>{COMO.map((c) => <button key={c} className="btn opcao" onClick={() => { setComo(c); setPasso(2); }}>{comIcone(c)}</button>)}</div>
            </>)}
            {passo === 2 && (<>
              <h2 className="h2">Qual é a primeira coisa de amanhã?</h2>
              <div className="col" style={{ gap: 8 }}>
                {amanha.map((t) => <button key={t.id} className="btn opcao" onClick={() => fechar(t.id)}>{t.title}</button>)}
                <button className="btn ghost" onClick={() => fechar()}>Decido amanhã</button>
              </div>
            </>)}
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
