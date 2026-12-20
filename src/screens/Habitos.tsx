import { Ic, comIcone } from '../components/Ic';
import { Titulo } from '../components/Titulo';
import { useState } from 'react';
import { useItens } from '../itens';
import { viagemAtiva, type Viagem } from '../rotinasBase';
import { useTempus } from '../store';
import { addDays, today, ymd } from '../dates';
import { Vazio } from '../components/Vazio';
import { toast } from '../components/Toast';
import { Opcoes } from '../components/Help';

export type Habito = { nome: string; icone: string; dias: number[]; feitos: string[]; pausado?: boolean };
const ICONES = ['💧', '🏃', '📖', '🧘', '💊', '🥗', '😴', '✍️', '🎸', '🌱'];
const SEMANA = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'];

// Sequência que perdoa: dias fora da agenda do hábito e dias de pausa não quebram.
export function sequencia(h: Habito, pausas: Set<string> = new Set()): number {
  const set = new Set(h.feitos);
  let n = 0;
  for (let i = 0; i < 400; i++) {
    const d = addDays(new Date(), -i);
    const k = ymd(d);
    if (!h.dias.includes(d.getDay()) || pausas.has(k)) continue;
    if (set.has(k)) n++;
    else if (i === 0) continue; // hoje ainda dá tempo
    else break;
  }
  return n;
}

export function Habitos() {
  const { itens, criar, salvar, apagar, pronto } = useItens<Habito>('habito');
  const { addXp } = useTempus();
  const viagens = useItens<Viagem>('viagem');
  const pausas = new Set<string>();
  for (const v of viagens.itens) for (let d = new Date(v.dados.ida + 'T12:00'); ymd(d) <= v.dados.volta; d = addDays(d, 1)) pausas.add(ymd(d));
  const ativa = viagemAtiva(viagens.itens);
  const [novo, setNovo] = useState('');
  const [icone, setIcone] = useState('🌱');
  const hoje = today();
  const semanas = Array.from({ length: 35 }, (_, i) => addDays(new Date(), i - 34));

  const marcar = async (id: string, h: Habito) => {
    const feito = h.feitos.includes(hoje);
    await salvar(id, { ...h, feitos: feito ? h.feitos.filter((x) => x !== hoje) : [...h.feitos, hoje] });
    if (!feito) { await addXp(5, `Hábito: ${h.nome}`); toast(`${h.icone} Feito! +5 XP`); }
  };

  return (
    <>
      <Titulo id="habitos" />
      <form className="card col" onSubmit={async (e) => { e.preventDefault(); if (!novo.trim()) return; await criar({ nome: novo.trim(), icone, dias: [0, 1, 2, 3, 4, 5, 6], feitos: [] }); setNovo(''); }}>
        <div className="row" style={{ gap: 8 }}>
          <input className="input grow" value={novo} onChange={(e) => setNovo(e.target.value)} placeholder="Novo hábito. Ex.: beber água ao acordar" />
          <button className="btn primary">Criar</button>
        </div>
        <div className="segmentos">{ICONES.map((i) => <button key={i} type="button" className={icone === i ? 'on' : ''} onClick={() => setIcone(i)} aria-label={`Ícone ${i}`}><Ic e={i} /></button>)}</div>
      </form>
      {ativa && <div className="revisar"><Ic e="✈️" /> Modo Viagem até {ativa.dados.volta.split('-').reverse().slice(0, 2).join('/')}: sua sequência está protegida.</div>}
      {pronto && !itens.length && <Vazio desenho="folha" titulo="Nenhum hábito ainda." texto="Comece com um só, bem pequeno." />}
      {itens.map(({ id, dados: h }) => {
        const feitoHoje = h.feitos.includes(hoje);
        const set = new Set(h.feitos);
        return (
          <section key={id} className={`card col habito ${h.pausado ? 'pausado' : ''}`}>
            <div className="row" style={{ gap: 12 }}>
              <button type="button" className={`habito-check ${feitoHoje ? 'ok' : ''}`} onClick={() => marcar(id, h)} aria-pressed={feitoHoje} aria-label={feitoHoje ? `Desmarcar ${h.nome}` : `Fiz ${h.nome} hoje`}><Ic e={h.icone} cor={feitoHoje ? 'currentColor' : undefined} /></button>
              <div className="grow">
                <b style={{ fontSize: 18 }}>{h.nome}</b>
                <div className="small muted">{comIcone(h.pausado ? '⏸️ Em pausa (não quebra a sequência)' : `🔥 ${sequencia(h, pausas)} ${sequencia(h, pausas) === 1 ? 'dia seguido' : 'dias seguidos'}`)}</div>
              </div>
              <Opcoes label="Opções do hábito">
                <span className="col" style={{ gap: 8 }}>
                  <span>Dias da semana:</span>
                  <span className="segmentos">{SEMANA.map((d, i) => <button key={i} type="button" className={h.dias.includes(i) ? 'on' : ''} onClick={() => salvar(id, { ...h, dias: h.dias.includes(i) ? h.dias.filter((x) => x !== i) : [...h.dias, i].sort() })}>{d}</button>)}</span>
                  <button type="button" className="btn" onClick={() => salvar(id, { ...h, pausado: !h.pausado })}>{h.pausado ? 'Voltar o hábito' : 'Pausar (viagem, doença)'}</button>
                  <button type="button" className="btn link" onClick={() => apagar(id)}>Apagar hábito</button>
                </span>
              </Opcoes>
            </div>
            <div className="bolinhas" aria-label="Últimas 5 semanas">
              {semanas.map((d) => { const k = ymd(d); const dia = h.dias.includes(d.getDay()); return <i key={k} title={k} className={set.has(k) ? 'cheia' : dia ? '' : 'folga'} />; })}
            </div>
          </section>
        );
      })}
    </>
  );
}
