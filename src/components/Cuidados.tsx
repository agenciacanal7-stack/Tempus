import { Ic, comIcone } from './Ic';
import { useEffect, useState } from 'react';
import { useTempus, openTasks } from '../store';
import { useCuidados, nomeDias, type Dose } from '../cuidados';
import { lerPrefs } from '../prefs';
import { TaskRow } from './TaskRow';
import { Help } from './Help';
import { toast } from './Toast';
import { HoraPicker } from './HoraPicker';
import { today } from '../dates';
import { recipiente, ritmoAgua, litros, ehGarrafa } from '../agua';
import { useAssistente } from '../ia';
import { trabalhar } from '../iaTrabalho';
import { lerItemConta, obterGeracaoStorageConta, obterUidStorageConta, salvarItemConta } from '../storageConta';

const agoraHM = () => { const d = new Date(); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
const hm = (iso: string) => new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

function useTudo() {
  const { tasks, addTask } = useTempus();
  const c = useCuidados();
  return { tasks, addTask, ...c };
}

// Água: recipiente e meta ficam em Ajustes. Aqui é só olhar a garrafa e tocar no nível que você vê.
const NIVEIS = [[0.75, '¾'], [0.5, 'Metade'], [0.25, '¼'], [0, 'Acabou']] as const;
type CoachAgua = { dia: string; texto: string; antigas: string[] };
const lerCoachAgua = (uid?: string | null): CoachAgua => { try { const c = JSON.parse(lerItemConta('tempus.agua.coach', uid) || 'null'); if (c) return c.dia === today() ? c : { dia: today(), texto: '', antigas: c.antigas || [] }; } catch { /* nada */ } return { dia: today(), texto: '', antigas: [] }; };

export function planoAgua(meta: number, agua: number, copo: number, agora = new Date()) {
  const falta = Math.max(0, meta - agua);
  if (!falta) return '';
  const horas = 22 - (agora.getHours() + agora.getMinutes() / 60);
  if (horas <= 0.75) return `Já é tarde: faltaram ${litros(falta)}, mas não force agora para não atrapalhar o sono. Amanhã a gente começa mais cedo.`;
  const porHora = falta / horas;
  if (ehGarrafa(copo)) { const cada = copo / porHora; return `Faltam ${litros(falta)} até as 22h. Realista: uns ${Math.round(porHora / 50) * 50 || 50} ml por hora, ${cada >= 1.5 ? `uma garrafa a cada ${Math.round(cada * 2) / 2} h` : 'deixe a garrafa sempre à vista'}.`; }
  const min = Math.round((60 * copo) / porHora / 5) * 5;
  return `Faltam ${litros(falta)} até as 22h. Realista: 1 copo a cada ${min >= 60 ? `${Math.round(min / 6) / 10} h` : `${Math.max(10, min)} min`}.`;
}

export function AguaCard() {
  const { agua, meta, copo, beber, desbeber, logs } = useTudo();
  const pedir = useAssistente();
  const [coach, setCoach] = useState<CoachAgua>(() => lerCoachAgua());
  const [pensando, setPensando] = useState(false);
  useEffect(() => {
    const onConta = () => { setCoach(lerCoachAgua()); setPensando(false); };
    window.addEventListener('tempus-conta-mudou', onConta);
    return () => window.removeEventListener('tempus-conta-mudou', onConta);
  }, []);
  const r = recipiente(copo);
  const garrafa = ehGarrafa(copo);
  const total = Math.max(1, Math.ceil(meta / copo));
  const atual = Math.floor(agua / copo);
  const bebidoNela = agua - atual * copo;
  const resta = copo - bebidoNela;
  const nivel = resta / copo;
  const metaBatida = agua >= meta;
  const ritmo = ritmoAgua(meta, agua);
  const pct = Math.min(100, Math.round((agua / meta) * 100));
  const ult = [...logs].reverse().find((l) => l.tipo === 'agua');
  const plano = planoAgua(meta, agua, copo);
  const registrar = async (ml: number, fimGarrafa: boolean) => {
    if (ml <= 0) return;
    await beber(ml);
    const depois = agua + ml;
    toast(depois >= meta && agua < meta ? `Meta do dia batida: ${litros(depois)}! Que orgulho.` : fimGarrafa && garrafa ? `+${ml} ml. ${atual + 2 <= total ? `Pode encher a ${atual + 2}ª garrafa.` : 'Última garrafa do dia terminada.'}` : `+${ml} ml registrados.`);
  };
  const pedirCoach = () => {
    const uid = obterUidStorageConta();
    const geracao = obterGeracaoStorageConta();
    if (!uid) return;
    setPensando(true);
    const antes = lerCoachAgua(uid);
    trabalhar('Coach da água', ['Olhando quanto você já bebeu…', 'Vendo o seu dia e a agenda…', 'Montando um plano realista…'],
      () => pedir('agua', JSON.stringify({ bebido_ml: agua, meta_ml: meta, recipiente: r.nome, ultimo_gole: ult ? hm(ult.created_at) : 'nenhum hoje', ritmo_ideal_ate_agora_ml: ritmo.esperado, antigas: antes.antigas.slice(-6) })),
      (res) => {
        if (obterUidStorageConta() !== uid || obterGeracaoStorageConta() !== geracao) { setPensando(false); return {}; }
        const texto = (res.texto || '').trim();
        const n = { dia: today(), texto, antigas: [...antes.antigas, texto].slice(-12) };
        salvarItemConta('tempus.agua.coach', JSON.stringify(n), uid);
        setCoach(n);
        setPensando(false);
        return { resumo: 'Plano da água pronto no card de Água.' };
      },
      { sumirEm: 3500, aoErrar: () => { setPensando(false); return {}; } }).catch(() => setPensando(false));
  };
  return (
    <section className="card col agua-card" aria-label="Água">
      <div className="row" style={{ gap: 8, alignItems: 'baseline' }}>
        <h2 className="h2 grow"><Ic e="💧" /> Água</h2>
        <strong style={{ fontSize: 22 }}>{litros(agua)}</strong>
        <span className="muted small">de {litros(meta)}</span>
      </div>
      <div className="agua-barra" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Meta de água do dia">
        {Array.from({ length: total }, (_, i) => { const f = Math.max(0, Math.min(1, (agua - i * copo) / Math.min(copo, meta - i * copo))); return <span key={i}><i style={{ width: `${Math.round(f * 100)}%` }} /></span>; })}
      </div>
      <div className="agua-linha">
        <svg className="garrafa" viewBox="0 0 60 120" role="img" aria-label={`${garrafa ? 'Garrafa' : 'Copo'} com ${resta} ml`}>
          <defs><clipPath id="garrafa-corpo"><path d="M22 4h16v14c0 4 12 8 12 20v72a6 6 0 0 1-6 6H16a6 6 0 0 1-6-6V38c0-12 12-16 12-20z" /></clipPath></defs>
          <g clipPath="url(#garrafa-corpo)"><rect x="0" y="0" width="60" height="120" fill="var(--soft)" /><rect className="garrafa-agua" x="0" y={120 - nivel * 112} width="60" height="120" fill="#7FB3D5" /></g>
          <path d="M22 4h16v14c0 4 12 8 12 20v72a6 6 0 0 1-6 6H16a6 6 0 0 1-6-6V38c0-12 12-16 12-20z" fill="none" stroke="var(--line)" strokeWidth="2.5" />
        </svg>
        <div className="col" style={{ gap: 10, flex: 1, minWidth: 0 }}>
          <div className="agua-status">
            {metaBatida ? <b className="ok">Meta batida! <Ic e="💧" /></b> : <b>{garrafa ? 'Garrafa' : 'Copo'} {Math.min(atual + 1, total)} de {total}</b>}
            <span className="muted small">{garrafa ? (bebidoNela > 0 ? `Nela ainda tem ${resta} ml.` : `Cheia: ${litros(copo)}.`) : `Copo de ${copo} ml.`}{ult ? ` Último gole às ${hm(ult.created_at)}.` : ''}</span>
          </div>
          {garrafa ? (
            <div className="col" style={{ gap: 6 }}>
              <b className="small">Quanto tem na garrafa agora?</b>
              <div className="agua-niveis" role="group" aria-label="Nível da garrafa agora">
                {NIVEIS.filter(([f]) => f < nivel - 0.01).map(([f, nome]) => (
                  <button key={nome} type="button" className={`btn ${f === 0 ? 'primary principal' : ''}`} onClick={() => registrar(Math.round(resta - f * copo), f === 0)}>
                    <span className="nivel-mini" aria-hidden="true"><i style={{ height: `${f * 100}%` }} /></span>{nome}
                  </button>
                ))}
              </div>
              <span className="small muted">Toque no nível que você vê. O Dito calcula quanto você bebeu.</span>
            </div>
          ) : (
            <div className="row" style={{ gap: 8 }}>
              <button type="button" className="btn primary principal" onClick={() => registrar(copo, true)}>Bebi 1 copo</button>
              <button type="button" className="btn" onClick={() => registrar(Math.round(copo / 2), false)}>Meio copo</button>
            </div>
          )}
        </div>
      </div>
      {!metaBatida && <div className={`agua-plano small ${ritmo.noRitmo ? 'ok' : ''}`}>{ritmo.noRitmo ? 'No ritmo certo para o horário. ' : `Pelo horário, o ideal seria estar em ${litros(ritmo.esperado)}. `}{plano}</div>}
      {coach.texto && <div className="agua-coach"><Ic e="✦" /> <span>{coach.texto}</span></div>}
      <div className="row agua-rodape" style={{ gap: 10 }}>
        <button type="button" className="btn ghost" disabled={pensando} onClick={pedirCoach}><Ic e="✦" /> {coach.texto ? 'Outro conselho' : 'Coach da água'}</button>
        {agua > 0 && <button type="button" className="btn link" onClick={desbeber} aria-label="Desfazer o último registro de água">Desfazer</button>}
        <span className="grow" />
        <a className="small muted" href="#ajustes" onClick={() => localStorage.setItem('tempus.ajustes', 'rotina')}><Ic e={r.icone} /> {r.nome} · meta {litros(meta)} · mudar em Ajustes</a>
      </div>
    </section>
  );
}

// Relógio que atualiza a cada 30 s, para a dose "virar" na hora certa.
function useAgoraHM() {
  const [a, setA] = useState(agoraHM);
  useEffect(() => { const id = setInterval(() => setA(agoraHM()), 30000); return () => clearInterval(id); }, []);
  return a;
}

function ListaDoses({ doses, tomar, agora }: { doses: Dose[]; tomar: (d: Dose) => void; agora: string }) {
  const visiveis = doses.filter((d) => d.tomado || d.hora <= agora);
  if (!visiveis.length) return null;
  return (
    <ul className="doses">
      {visiveis.map((d) => (
        <li key={d.key} className={d.tomado ? 'tomado' : 'agora'}>
          <span className="dose-hora">{d.hora}</span>
          <span className="grow"><strong>{d.nome}</strong>{d.dose ? <span className="muted"> · {d.dose}</span> : null}{!d.tomado ? <span className="dose-falta"> · falta marcar</span> : null}</span>
          <button type="button" className={`btn ${d.tomado ? 'ghost' : 'primary'}`} style={{ minHeight: 38, padding: '6px 14px' }} onClick={() => tomar(d)} aria-pressed={Boolean(d.tomado)} aria-label={d.tomado ? `${d.nome} tomado às ${hm(d.tomado.created_at)}. Toque para desmarcar` : `Marcar ${d.nome} das ${d.hora} como tomado`}>
            {d.tomado ? `✓ Tomei às ${hm(d.tomado.created_at)}` : 'Tomei'}
          </button>
        </li>
      ))}
    </ul>
  );
}

const textoRepetir = (settings: { prefs?: unknown }) => {
  const n = lerPrefs(settings.prefs).notif;
  if (!n.remedio) return 'Os avisos de remédio estão desligados em Ajustes › Avisos.';
  return n.remedio_lembrete ? `O Dito avisa na hora e repete a cada ${Math.max(5, n.remedio_intervalo || 5)} min até você tocar em Tomei, no Mac ou no iPhone.` : 'O Dito avisa na hora. A repetição até marcar está desligada em Ajustes › Avisos.';
};

export function RemediosCard() {
  const { settings } = useTempus();
  const { doses, tomar } = useTudo();
  const agora = useAgoraHM();
  const cadastrados = (settings.remedios || []).filter((r) => r.nome);
  const temVisivel = doses.some((d) => d.tomado || d.hora <= agora);
  return (
    <section className="card col" aria-label="Remédios">
      <div className="row" style={{ gap: 8 }}>
        <h2 className="h2 grow"><Ic e="💊" /> Remédios de hoje</h2>
        <Help label="Como funcionam os remédios?">Aparecem na hora certa de tomar e repetem até você marcar Tomei.</Help>
      </div>
      {temVisivel ? <ListaDoses doses={doses} tomar={tomar} agora={agora} />
        : doses.length ? <div className="small muted">Nenhum remédio para tomar agora. Ele aparece aqui exatamente no horário marcado.</div>
        : cadastrados.length ? <div className="small muted">Hoje não tem remédio marcado. Seus remédios: {cadastrados.map((r) => `${r.nome} (${nomeDias(r.dias).toLowerCase()})`).join(', ')}.</div>
        : <a className="small" href="#ajustes" onClick={() => localStorage.setItem('tempus.ajustes', 'rotina')}>Cadastrar remédios e horários</a>}
      {doses.length > 0 && <div className="small muted">{textoRepetir(settings)}</div>}
    </section>
  );
}

// Faixa fixa no topo de todas as telas enquanto houver remédio na hora sem marcar.
export function RemedioFaixa() {
  const { session } = useTempus();
  const { doses, tomar } = useCuidados();
  const agora = useAgoraHM();
  const abertas = session ? doses.filter((d) => !d.tomado && d.hora <= agora) : [];
  if (!abertas.length) return null;
  return (
    <div className="remedio-faixa" role="alert">
      <Ic e="💊" />
      <div className="grow col" style={{ gap: 2, minWidth: 0 }}>
        <b>{abertas.length === 1 ? 'Hora do remédio' : `${abertas.length} remédios para marcar`}</b>
        <span className="small">{abertas.map((d) => `${d.nome}${d.dose ? ` (${d.dose})` : ''} das ${d.hora}`).join(' · ')}</span>
      </div>
      {abertas.length === 1
        ? <button type="button" className="btn primary" onClick={() => { tomar(abertas[0]); toast(`${abertas[0].nome} marcado. Avisos parados.`); }}>Tomei</button>
        : <a className="btn primary" href="#cuidados">Marcar</a>}
    </div>
  );
}

// Card da tela Hoje: remédios do dia com Tomei e a água, sem precisar abrir Cuidados.
export function CuidadosHoje() {
  const { settings } = useTempus();
  const { doses, tomar, agua, meta, copo, beber } = useTudo();
  const agora = useAgoraHM();
  const temVisivel = doses.some((d) => d.tomado || d.hora <= agora);
  if (!temVisivel && !meta) return null;
  const pct = meta ? Math.min(100, Math.round((agua / meta) * 100)) : 0;
  const garrafa = ehGarrafa(copo);
  const porcao = garrafa ? Math.round(copo / 4) : copo;
  return (
    <section className="card col" aria-label="Cuidados de hoje">
      <div className="row" style={{ gap: 8 }}>
        <h2 className="h2 grow"><Ic e="🌿" /> Cuidados de hoje</h2>
        <a className="small muted" href="#cuidados">Ver tudo ›</a>
      </div>
      {temVisivel && <ListaDoses doses={doses} tomar={tomar} agora={agora} />}
      {meta > 0 && (
        <div className="col" style={{ gap: 6 }}>
          <div className="row" style={{ gap: 8 }}>
            <span className="grow"><Ic e="💧" /> <strong>{litros(agua)}</strong> <span className="muted">de {litros(meta)}</span>{agua >= meta ? <b className="ok"> · meta batida!</b> : null}</span>
            <button type="button" className="btn" style={{ minHeight: 38, padding: '6px 14px' }} onClick={async () => { await beber(porcao); toast(agua + porcao >= meta && agua < meta ? `Meta do dia batida: ${litros(agua + porcao)}!` : `+${porcao} ml registrados.`); }}>{garrafa ? `+ ${porcao} ml` : 'Bebi 1 copo'}</button>
          </div>
          <div className="bar" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Água do dia"><div style={{ width: `${pct}%`, background: '#7FB3D5' }} /></div>
          {agua < meta && <span className="small muted">{lerPrefs(settings.prefs).notif.agua ? 'O Dito lembra ao longo do dia até bater a meta.' : 'Lembretes de água desligados em Ajustes › Avisos.'}</span>}
        </div>
      )}
    </section>
  );
}

export function OutrosCuidadosCard() {
  const { tasks, addTask } = useTudo();
  const [novo, setNovo] = useState(false);
  const [f, setF] = useState({ nome: '', hora: '', repetir: 'diario' });
  const deCuidado = openTasks(tasks).filter((t) => (t.tags || []).includes('cuidado') && t.due_date === today());
  const criar = async () => {
    if (!f.nome.trim()) return;
    await addTask(f.nome.trim(), { title: f.nome.trim(), due_date: today(), due_time: f.hora || null, repeat: f.repetir || null, tags: ['cuidado'], kind: 'tarefa' });
    toast('Cuidado criado');
    setF({ nome: '', hora: '', repetir: 'diario' }); setNovo(false);
  };
  return (
    <section className="card col" aria-label="Outros cuidados">
      <div className="row" style={{ gap: 8 }}>
        <h2 className="h2 grow"><Ic e="🏃" /> Outros cuidados</h2>
        <button type="button" className="tag add" onClick={() => setNovo(!novo)}>+ cuidado</button>
      </div>
      {novo && (
        <div className="col" style={{ gap: 8 }}>
          <input className="input" value={f.nome} onChange={(e) => setF({ ...f, nome: e.target.value })} placeholder="Ex.: Academia, alongar, meditar" aria-label="Nome do cuidado" />
          <div className="row" style={{ gap: 8 }}>
            <HoraPicker value={f.hora} onChange={(v) => setF({ ...f, hora: v })} rotulo="Horário" />
            <select className="input" value={f.repetir} onChange={(e) => setF({ ...f, repetir: e.target.value })} style={{ width: 'auto' }} aria-label="Repetir">
              <option value="diario">Todo dia</option><option value="dias_uteis">Dias úteis</option><option value="semanal">Toda semana</option><option value="">Só hoje</option>
            </select>
            <button type="button" className="btn primary" onClick={criar}>Criar</button>
          </div>
        </div>
      )}
      {deCuidado.length ? <div>{deCuidado.map((t) => <TaskRow key={t.id} task={t} />)}</div> : !novo && <div className="small muted">Academia, alongar, sol… Crie e o Dito lembra.</div>}
    </section>
  );
}

// Resumo de uma linha para a tela Hoje: leva para a tela Cuidados.
export function CuidadosResumo() {
  const { agua, meta, doses } = useTudo();
  const agora = agoraHM();
  const pend = doses.filter((d) => !d.tomado && d.hora <= agora).length;
  return (
    <a href="#cuidados" className="card row cuidados-resumo" aria-label="Ver cuidados">
      <span><Ic e="💧" /> <strong>{(agua / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}</strong> de {(meta / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} L</span>
      {doses.length > 0 && <span><Ic e="💊" /> {pend ? <strong>{pend === 1 ? '1 remédio na hora' : `${pend} remédios na hora`}</strong> : 'remédios em dia'}</span>}
      <span className="grow" />
      <span className="small muted">Cuidados ›</span>
    </a>
  );
}
