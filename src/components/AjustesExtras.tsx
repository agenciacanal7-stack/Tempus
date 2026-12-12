import { Ic, comIcone } from './Ic';
import { useState } from 'react';
import { useTempus } from '../store';
import { usePrefs, metaSugerida, type NotifPrefs } from '../prefs';
import { intervaloAgua } from '../cuidados';
import { RECIPIENTES, litros } from '../agua';
import { HoraPicker } from './HoraPicker';
import { Help } from './Help';
import { toast } from './Toast';

// Ajustes › Rotina › Água: recipiente, meta e meta calculada.
export function AjustesAgua() {
  const { settings, saveSettings } = useTempus();
  const { prefs, salvarAgua } = usePrefs();
  const [peso, setPeso] = useState(prefs.agua.peso ? String(prefs.agua.peso) : '');
  const meta = settings.agua_meta_ml;
  const copo = settings.agua_copo_ml;
  const salvarMeta = (m: number) => saveSettings({ agua_meta_ml: m, water_every_min: m ? intervaloAgua(m, Math.min(copo, 250)) : 0 });
  const sugerida = metaSugerida({ ...prefs.agua, peso: Number(peso) || 0 });
  return (
    <section className="card col">
      <div className="row" style={{ gap: 8 }}><h2 className="h2 grow"><Ic e="💧" /> Água</h2><Help label="Como funciona a meta de água?">Escolha onde você bebe (copo ou garrafa) e a meta do dia. O Tempus avisa entre 8h e 22h, olha se você está no ritmo e para de avisar quando bate a meta.</Help></div>
      <b>Onde você bebe</b>
      <div className="segmentos recipientes">
        {RECIPIENTES.map((x) => <button key={x.ml} type="button" className={copo === x.ml ? 'on' : ''} onClick={() => saveSettings({ agua_copo_ml: x.ml })}><Ic e={x.icone} /> {x.nome}</button>)}
      </div>
      <b>Meta do dia</b>
      <div className="segmentos">
        {[0, 1500, 2000, 2500, 3000, 3500, 4000].map((m) => <button key={m} type="button" className={meta === m ? 'on' : ''} onClick={() => salvarMeta(m)}>{m ? litros(m) : 'Desligada'}</button>)}
      </div>
      <div className="col soft" style={{ gap: 8, borderRadius: 14, padding: '12px 14px' }}>
        <b><Ic e="✨" /> Meta calculada para você</b>
        <span className="small muted">35 ml por quilo, mais um pouco em dia de treino ou de calor.</span>
        <div className="row" style={{ gap: 10 }}>
          <label className="row small">Seu peso <input className="input" style={{ width: 90 }} type="number" inputMode="numeric" min={20} max={250} value={peso} onChange={(e) => setPeso(e.target.value)} onBlur={() => salvarAgua({ peso: Number(peso) || 0 })} /> kg</label>
          <label className="row small"><input type="checkbox" checked={prefs.agua.treino} onChange={(e) => salvarAgua({ treino: e.target.checked })} style={{ width: 20, height: 20 }} />Treino hoje</label>
          <label className="row small"><input type="checkbox" checked={prefs.agua.calor} onChange={(e) => salvarAgua({ calor: e.target.checked })} style={{ width: 20, height: 20 }} />Dia quente</label>
        </div>
        {sugerida > 0 && <button type="button" className="btn" style={{ alignSelf: 'flex-start' }} onClick={() => { salvarAgua({ peso: Number(peso) || 0 }); salvarMeta(sugerida); toast(`Meta ajustada para ${litros(sugerida)}`); }}>Usar {litros(sugerida)} como meta</button>}
      </div>
      <div className="small muted">{meta ? `Aviso a cada ${settings.water_every_min} min, das 8h às 22h, dizendo se você está no ritmo.` : 'Lembretes de água desligados.'}</div>
    </section>
  );
}

const GRUPOS: { titulo: string; itens: { k: keyof NotifPrefs; nome: string; desc: string; hora?: keyof NotifPrefs }[] }[] = [
  { titulo: '📋 Tarefas', itens: [
    { k: 'tarefa_antes', nome: 'Antes de começar', desc: 'Aviso antes de uma tarefa com horário.' },
    { k: 'tarefa_agora', nome: 'Na hora', desc: 'Quando a tarefa começa.' },
    { k: 'prazo_amanha', nome: 'O que tem amanhã', desc: 'Às 18h, as tarefas de amanhã.' },
    { k: 'timer', nome: 'Fim do timer e do foco', desc: 'Quando o tempo da tarefa ou do foco acaba.' },
  ] },
  { titulo: '🌿 Cuidados', itens: [
    { k: 'agua', nome: 'Água', desc: 'Lembretes ao longo do dia, até bater a meta.' },
    { k: 'remedio', nome: 'Remédios', desc: 'Na hora de cada remédio.' },
    { k: 'remedio_lembrete', nome: 'Segundo lembrete do remédio', desc: '30 min depois, se não marcou.' },
    { k: 'comida', nome: 'Comer', desc: 'Nos horários de refeição.' },
    { k: 'ansiedade', nome: 'Como você está?', desc: '3 vezes ao dia o Tempus pergunta se está com ansiedade e ajuda a desacelerar.' },
    { k: 'coach', nome: 'Coach puxando conversa', desc: 'A IA pergunta como você está, se travou em algo ou se quer ajuda para começar.' },
    { k: 'hiperfoco', nome: 'Pausa no hiperfoco', desc: 'Quando fica tempo demais numa coisa só.' },
  ] },
  { titulo: '🗓️ Resumos', itens: [
    { k: 'bom_dia', nome: 'Bom dia', desc: 'Quantas tarefas tem hoje e por onde começar.', hora: 'bom_dia_hora' },
    { k: 'fim_do_dia', nome: 'Fechar o dia', desc: 'Convite para ver o que deu certo.', hora: 'fim_do_dia_hora' },
    { k: 'semana', nome: 'Revisão da semana', desc: 'Domingo às 18h.' },
  ] },
];

// Ajustes › Avisos: escolher o que quer receber.
export function AjustesAvisos() {
  const { prefs, salvarNotif } = usePrefs();
  const n = prefs.notif;
  return (
    <section className="card col">
      <div className="row" style={{ gap: 8 }}><h2 className="h2 grow">O que você quer receber</h2><Help label="Onde valem essas escolhas?">Valem para o site, o iPhone e o app de Mac. Remédio sempre toca, mesmo no horário de silêncio.</Help></div>
      {GRUPOS.map((g) => (
        <div key={g.titulo} className="col" style={{ gap: 4 }}>
          <b>{comIcone(g.titulo)}</b>
          {g.itens.map((it) => (
            <div key={it.k} className="notif-linha">
              <label className="row grow" style={{ gap: 10, flexWrap: 'nowrap', alignItems: 'flex-start' }}>
                <input type="checkbox" className="interruptor" checked={Boolean(n[it.k])} onChange={(e) => salvarNotif({ [it.k]: e.target.checked } as Partial<NotifPrefs>)} />
                <span className="col" style={{ gap: 0 }}><span style={{ fontWeight: 700 }}>{it.nome}</span><span className="small muted">{it.desc}</span></span>
              </label>
              {it.k === 'tarefa_antes' && n.tarefa_antes && (
                <div className="segmentos">{[5, 10, 15, 30, 60].map((m) => <button key={m} type="button" className={n.antecedencia === m ? 'on' : ''} onClick={() => salvarNotif({ antecedencia: m })}>{m} min</button>)}</div>
              )}
              {it.hora && n[it.k] && <HoraPicker value={String(n[it.hora])} limpar={false} onChange={(v) => salvarNotif({ [it.hora as string]: v } as Partial<NotifPrefs>)} />}
            </div>
          ))}
        </div>
      ))}
      <div className="col" style={{ gap: 4 }}>
        <b><Ic e="🌙" /> Horário de silêncio</b>
        <div className="notif-linha">
          <label className="row grow" style={{ gap: 10, flexWrap: 'nowrap', alignItems: 'flex-start' }}>
            <input type="checkbox" className="interruptor" checked={n.silencio} onChange={(e) => salvarNotif({ silencio: e.target.checked })} />
            <span className="col" style={{ gap: 0 }}><span style={{ fontWeight: 700 }}>Não me avisar à noite</span><span className="small muted">Só remédio passa.</span></span>
          </label>
          {n.silencio && <span className="row" style={{ gap: 6 }}>das <HoraPicker value={n.silencio_de} limpar={false} onChange={(v) => salvarNotif({ silencio_de: v })} /> às <HoraPicker value={n.silencio_ate} limpar={false} onChange={(v) => salvarNotif({ silencio_ate: v })} /></span>}
        </div>
      </div>
    </section>
  );
}
