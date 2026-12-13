import { Ic, comIcone } from './Ic';
import { useState, type ReactNode } from 'react';
import { isDesktop, sincronizarAlerta } from '../desktop';
import { tocarSomAviso } from '../sons';
import { useTempus } from '../store';
import { usePrefs, metaSugerida, type NotifPrefs } from '../prefs';
import { intervaloAgua } from '../cuidados';
import { RECIPIENTES, litros } from '../agua';
import { HoraPicker } from './HoraPicker';
import { Help } from './Help';
import { toast } from './Toast';

export function Bloco({ id, aberto, abrir, titulo, resumo, children }: { id: string; aberto: string | null; abrir: (id: string | null) => void; titulo: ReactNode; resumo?: ReactNode; children: ReactNode }) {
  const on = aberto === id;
  return (
    <section className="ajuste-bloco">
      <button type="button" className="ajuste-cabeca" aria-expanded={on} onClick={() => abrir(on ? null : id)}>
        <span className="grow col" style={{ gap: 2 }}>
          <span className="ajuste-titulo">{titulo}</span>
          {resumo && <span className="ajuste-resumo">{resumo}</span>}
        </span>
        <span className="ajuste-seta" aria-hidden="true">{on ? '▾' : '▸'}</span>
      </button>
      {on && <div className="ajuste-corpo">{children}</div>}
    </section>
  );
}

// Ajustes › Rotina › Água: recipiente, meta e meta calculada.
export function AjustesAgua({ aberto, abrir }: { aberto?: string | null; abrir?: (id: string | null) => void }) {
  const { settings, saveSettings } = useTempus();
  const { prefs, salvarAgua } = usePrefs();
  const [peso, setPeso] = useState(prefs.agua.peso ? String(prefs.agua.peso) : '');
  const meta = settings.agua_meta_ml;
  const copo = settings.agua_copo_ml;
  const salvarMeta = (m: number) => saveSettings({ agua_meta_ml: m, water_every_min: m ? intervaloAgua(m, Math.min(copo, 250)) : 0 });
  const sugerida = metaSugerida({ ...prefs.agua, peso: Number(peso) || 0 });
  const conteudo = (
    <>
      <div className="row" style={{ gap: 8 }}><span className="small muted grow">Escolha onde você bebe e a meta do dia.</span><Help label="Como funciona a meta de água?">O Dito avisa entre 8h e 22h, olha se você está no ritmo e para de avisar quando bate a meta.</Help></div>
      <div className="ajuste-item">
        <b>Onde você bebe</b>
        <div className="segmentos recipientes">
          {RECIPIENTES.map((x) => <button key={x.ml} type="button" className={copo === x.ml ? 'on' : ''} onClick={() => saveSettings({ agua_copo_ml: x.ml })}><Ic e={x.icone} /> {x.nome}</button>)}
        </div>
      </div>
      <div className="ajuste-item">
        <b>Meta do dia</b>
        <div className="segmentos">
          {[0, 1500, 2000, 2500, 3000, 3500, 4000].map((m) => <button key={m} type="button" className={meta === m ? 'on' : ''} onClick={() => salvarMeta(m)}>{m ? litros(m) : 'Desligada'}</button>)}
        </div>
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
    </>
  );
  if (abrir && aberto !== undefined) {
    return <Bloco id="agua" aberto={aberto} abrir={abrir} titulo={<span className="row" style={{ gap: 8 }}><Ic e="💧" /> Água</span>} resumo={meta ? `Meta ${litros(meta)} · a cada ${settings.water_every_min} min` : 'Desligada'}>{conteudo}</Bloco>;
  }
  return <section className="card col"><h2 className="h2"><Ic e="💧" /> Água</h2>{conteudo}</section>;
}

type Grupo = { titulo: string; cor: string; itens: { k: keyof NotifPrefs; nome: string; desc: string; hora?: keyof NotifPrefs }[] };
const GRUPOS: Grupo[] = [
  { titulo: '📋 Tarefas', cor: '#6E8FB0', itens: [
    { k: 'tarefa_antes', nome: 'Antes de começar', desc: 'Aviso antes de uma tarefa com horário.' },
    { k: 'tarefa_agora', nome: 'Na hora', desc: 'Quando a tarefa começa.' },
    { k: 'prazo_amanha', nome: 'O que tem amanhã', desc: 'Às 18h, as tarefas de amanhã.' },
    { k: 'timer', nome: 'Fim do timer e do foco', desc: 'Quando o tempo da tarefa ou do foco acaba.' },
  ] },
  { titulo: '✦ Coach e bem-estar', cor: '#8C7AA8', itens: [
    { k: 'coach', nome: 'Coach puxando conversa', desc: 'Pergunta como você está, se travou ou se quer ajuda para começar.' },
    { k: 'ansiedade', nome: 'Como você está?', desc: '3 vezes ao dia, um check-in de ansiedade.' },
    { k: 'hiperfoco', nome: 'Pausa no hiperfoco', desc: 'Quando fica tempo demais numa coisa só.' },
  ] },
  { titulo: '🌿 Cuidados', cor: '#5E8C73', itens: [
    { k: 'agua', nome: 'Água', desc: 'Lembretes ao longo do dia, até bater a meta.' },
    { k: 'remedio', nome: 'Remédios', desc: 'Na hora de cada remédio.' },
    { k: 'remedio_lembrete', nome: 'Repetir o remédio até marcar', desc: 'Continua avisando até você tocar em Tomei, em qualquer aparelho. O intervalo fica em Rotina e cuidados.' },
    { k: 'comida', nome: 'Comer', desc: 'Nos horários de refeição.' },
  ] },
  { titulo: '🗓️ Resumos', cor: '#C99A3A', itens: [
    { k: 'bom_dia', nome: 'Bom dia', desc: 'Quantas tarefas tem hoje e por onde começar.', hora: 'bom_dia_hora' },
    { k: 'fim_do_dia', nome: 'Fechar o dia', desc: 'Convite para ver o que deu certo.', hora: 'fim_do_dia_hora' },
    { k: 'semana', nome: 'Revisão da semana', desc: 'Domingo às 18h.' },
  ] },
];
const SONS: [string, string][] = [
  ['dito-01', 'Dito Sounds 01'],
  ['dito-02', 'Dito Sounds 02'],
  ['dito-03', 'Dito Sounds 03'],
  ['dito-04', 'Dito Sounds 04'],
  ['nenhum', 'Sem som'],
];

function Interruptor({ on, mudar, nome, desc, children }: { on: boolean; mudar: (v: boolean) => void; nome: string; desc: string; children?: ReactNode }) {
  return (
    <div className="notif-linha">
      <label className="row grow" style={{ gap: 12, flexWrap: 'nowrap', alignItems: 'flex-start' }}>
        <input type="checkbox" className="interruptor" checked={on} onChange={(e) => mudar(e.target.checked)} />
        <span className="col" style={{ gap: 0 }}><span style={{ fontWeight: 700 }}>{nome}</span><span className="small muted">{desc}</span></span>
      </label>
      {children}
    </div>
  );
}

// Ajustes › Avisos: como os avisos aparecem e o que você quer receber.
export function AjustesAvisos() {
  const { prefs, salvarNotif } = usePrefs();
  const [aberto, setAberto] = useState<string | null>(null);
  const n = prefs.notif;
  const mac = isDesktop();
  const salvar = (p: Partial<NotifPrefs>) => { salvarNotif(p); if (mac) sincronizarAlerta(p.som ?? n.som, p.pular ?? n.pular); };
  const ouvir = (som: string) => { if (som !== 'nenhum') tocarSomAviso(som); };
  return (
    <>
      <section className="card col notif-destaque">
        <div className="row" style={{ gap: 8 }}><h2 className="h2 grow"><Ic e="🔔" /> Som e destaque do aviso</h2><Help label="Onde vale cada opção?">Os sons exclusivos do Dito tocam sempre que o app estiver aberto (site, Mac ou iPhone) e ao testar aqui. Com o app fechado, o aparelho usa o som padrão do sistema. "Ficar na tela" vale no Mac e no navegador.</Help></div>
        <div className="ajuste-item">
          <b className="small">Som do aviso</b>
          <div className="notif-sons" role="radiogroup" aria-label="Som do aviso">
            {SONS.map(([id, nome]) => (
              <button key={id} type="button" role="radio" aria-checked={n.som === id} className={n.som === id ? 'on' : ''} onClick={() => { salvar({ som: id }); ouvir(id); }}>
                <Ic e={id === 'nenhum' ? '🔇' : '🔈'} /> {nome}
              </button>
            ))}
          </div>
          <span className="small muted">Toque para ouvir e escolher.</span>
        </div>
        <Interruptor on={n.fixa} mudar={(v) => salvar({ fixa: v })} nome="Ficar na tela até eu tocar" desc="O aviso não some sozinho do canto da tela." />
        <Interruptor on={n.pular} mudar={(v) => salvar({ pular: v })} nome="Ícone do Dito pulando no Mac" desc="O ícone no Dock pula até você abrir o aviso." />
        <details className="notif-guia">
          <summary>Passar pelo Não Perturbe e deixar o aviso fixo</summary>
          <ol>
            <li><b>Mac:</b> Ajustes do Sistema › Notificações › Dito: permitir e escolher o estilo <b>Persistente</b> (ou Alertas). Faça o mesmo com o Google Chrome, se usar o site.</li>
            <li><b>Mac:</b> Ajustes do Sistema › Foco › Não Perturbe › Apps permitidos: adicione o <b>Dito</b>.</li>
            <li><b>iPhone:</b> Ajustes › Foco › Não Perturbe › Apps: adicione o <b>Dito</b>. Em Ajustes › Notificações › Dito, deixe o estilo <b>Persistente</b>.</li>
          </ol>
        </details>
      </section>

      <div className="col" style={{ gap: 10 }}>
        {GRUPOS.map((g) => {
          const ligados = g.itens.filter((it) => n[it.k]).length;
          return (
            <Bloco key={g.titulo} id={g.titulo} aberto={aberto} abrir={setAberto} titulo={comIcone(g.titulo)} resumo={`${ligados} de ${g.itens.length} ligados`}>
              <div className="row" style={{ justifyContent: 'flex-end' }}>
                <button type="button" className="btn link" onClick={() => salvar(Object.fromEntries(g.itens.map((it) => [it.k, ligados < g.itens.length])) as Partial<NotifPrefs>)}>{ligados < g.itens.length ? 'Ligar todos' : 'Desligar todos'}</button>
              </div>
              {g.itens.map((it) => (
                <Interruptor key={it.k} on={Boolean(n[it.k])} mudar={(v) => salvar({ [it.k]: v } as Partial<NotifPrefs>)} nome={it.nome} desc={it.desc}>
                  {it.k === 'tarefa_antes' && n.tarefa_antes && <div className="segmentos">{[5, 10, 15, 30, 60].map((m) => <button key={m} type="button" className={n.antecedencia === m ? 'on' : ''} onClick={() => salvar({ antecedencia: m })}>{m} min</button>)}</div>}
                  {it.hora && n[it.k] && <HoraPicker value={String(n[it.hora])} limpar={false} onChange={(v) => salvar({ [it.hora as string]: v } as Partial<NotifPrefs>)} />}
                </Interruptor>
              ))}
            </Bloco>
          );
        })}
        <Bloco id="silencio" aberto={aberto} abrir={setAberto} titulo={<span className="row" style={{ gap: 8 }}><Ic e="🌙" /> Horário de silêncio</span>} resumo={n.silencio ? `Das ${n.silencio_de} às ${n.silencio_ate}` : 'Desligado'}>
          <Interruptor on={n.silencio} mudar={(v) => salvar({ silencio: v })} nome="Não me avisar à noite" desc="Só remédio passa.">
            {n.silencio && <span className="row" style={{ gap: 6 }}>das <HoraPicker value={n.silencio_de} limpar={false} onChange={(v) => salvar({ silencio_de: v })} /> às <HoraPicker value={n.silencio_ate} limpar={false} onChange={(v) => salvar({ silencio_ate: v })} /></span>}
          </Interruptor>
        </Bloco>
      </div>
    </>
  );
}
