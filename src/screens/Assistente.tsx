import { Ic } from '../components/Ic';
import { Titulo } from '../components/Titulo';
import { useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useTempus, openTasks, type Task } from '../store';
import { useAssistente, falar, falarRoteiroPublico, momentoVozAgora, type RespostaIA } from '../ia';
import { RespostaCard, useChamada } from '../components/RespostaIA';
import { Mic, type Ditado, type StatusGravacao } from '../components/Mic';
import { VozOnda } from '../components/Dump';
import { organizarNoFundo } from '../components/Organizar';
import { toast } from '../components/Toast';

// Assistente: todas as ajudas da IA num só lugar, separadas por assunto.
// Cada botão abre a resposta logo abaixo dele; nada muda sem você aprovar.
export function Assistente({ go }: { go: (s: string) => void }) {
  const { tasks, events, settings } = useTempus();
  const pedir = useAssistente();
  const { carregando, resposta, rodar, limpar } = useChamada();
  const abertas = openTasks(tasks);
  const [atraso, setAtraso] = useState('');
  const [horario, setHorario] = useState('');
  const [duvida, setDuvida] = useState('');
  const [travada, setTravada] = useState('');
  const [mudar, setMudar] = useState('');
  const [revisao, setRevisao] = useState(false);
  const [arquivo, setArquivo] = useState<Ditado | null>(null);
  const [ouvindo, setOuvindo] = useState('');
  const [gravandoVoz, setGravandoVoz] = useState<StatusGravacao>({ gravando: false, segundos: 0, nivel: 0, temVoz: false });

  const resultado = (chave: string, alvo?: Task | null) => (
    <>
      {carregando === chave && <div className="pensando small muted"><Ic e="✦" /> Pensando…</div>}
      {resposta?.chave === chave && <RespostaCard r={resposta.r} alvo={alvo} onFeito={() => {}} />}
    </>
  );
  const botao = (chave: string, acao: string, children: ReactNode, primario = false) => (
    <button key={chave} type="button" className={`btn ${primario ? 'primary principal' : ''}`} disabled={!!carregando} onClick={() => rodar(chave, () => pedir(acao))}>{children}</button>
  );
  const alvoTravado = abertas.find((t) => t.id === travada) || null;
  const [grupo, setGrupo] = useState<Grupo>(() => (localStorage.getItem('tempus.ia.grupo') as Grupo) || 'planejar');
  const [aberta, setAberta] = useState<string>('');
  const escolherGrupo = (g: Grupo) => { setGrupo(g); setAberta(''); limpar(); localStorage.setItem('tempus.ia.grupo', g); };
  const abrir = (id: string) => { limpar(); setAberta(aberta === id ? '' : id); };

  // Cada ajuda: nome, o que faz (uma frase) e o que aparece quando você toca nela.
  const ACOES: { id: string; grupo: Grupo; icone: string; nome: string; faz: string; corpo: () => ReactNode }[] = [
    { id: 'manha', grupo: 'planejar', icone: '☀️', nome: 'Por onde começo hoje?', faz: 'Olha seu dia e diz a primeira coisa a fazer, em 3 linhas.',
      corpo: () => <>{botao('manha', 'manha', 'Perguntar agora', true)}{resultado('manha')}</> },
    { id: 'semana', grupo: 'planejar', icone: '📅', nome: 'Planejar a semana', faz: 'Distribui as tarefas pelos dias, deixando folga.',
      corpo: () => <>{botao('semana', 'semana', 'Montar a semana', true)}{resultado('semana')}</> },
    { id: 'atrasei', grupo: 'planejar', icone: '⏰', nome: 'Atrasei', faz: 'Você diz quanto atrasou e a IA reorganiza o resto do dia.',
      corpo: () => <><div className="row" style={{ gap: 8 }}>{['30 min', '1h', '2h', 'meio período'].map((x) => <button key={x} type="button" className={`btn ${atraso === x ? 'primary principal' : ''}`} disabled={!!carregando} onClick={() => { setAtraso(x); rodar('atrasei', () => pedir('atrasei', x)); }}>{x}</button>)}</div>{resultado('atrasei')}</> },
    { id: 'horario', grupo: 'planejar', icone: '🔎', nome: 'Achar um horário', faz: 'Encontra um espaço livre na agenda para algo que você quer encaixar.',
      corpo: () => <><form className="row" style={{ gap: 8 }} onSubmit={(e) => { e.preventDefault(); if (horario.trim()) rodar('horario', () => pedir('horario', horario)); }}>
        <input className="input grow" placeholder='Ex.: "1h essa semana pra academia"' value={horario} onChange={(e) => setHorario(e.target.value)} />
        <button className="btn primary principal" disabled={!!carregando || !horario.trim()}>Achar horário</button></form>{resultado('horario')}</> },
    { id: 'travado', grupo: 'destravar', icone: '🪜', nome: 'Estou travado', faz: 'Quebra uma tarefa em passos bem pequenos para você conseguir começar.',
      corpo: () => <><div className="row" style={{ gap: 8 }}>
        <select className="input grow" value={travada} onChange={(e) => setTravada(e.target.value)} aria-label="Em qual tarefa você travou?">
          <option value="">Escolha a tarefa…</option>
          {abertas.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}
        </select>
        <button className="btn primary principal" disabled={!travada || !!carregando} onClick={() => rodar('travado', () => pedir('travado', alvoTravado?.title || ''))}>Quebrar em passos</button></div>{resultado('travado', alvoTravado)}</> },
    { id: 'decidir', grupo: 'destravar', icone: '⚖️', nome: 'A ou B?', faz: 'Na dúvida entre duas coisas, a IA ajuda a escolher.',
      corpo: () => <><form className="row" style={{ gap: 8 }} onSubmit={(e) => { e.preventDefault(); if (duvida.trim()) rodar('decidir', () => pedir('decidir', duvida)); }}>
        <input className="input grow" placeholder='Ex.: "faço as artes ou o relatório?"' value={duvida} onChange={(e) => setDuvida(e.target.value)} />
        <button className="btn primary principal" disabled={!!carregando || !duvida.trim()}>Me ajude a escolher</button></form>{resultado('decidir')}</> },
    { id: 'detetive', grupo: 'destravar', icone: '🕵️', nome: 'O que ando adiando?', faz: 'Mostra o que está sendo empurrado e por quê, sem bronca.',
      corpo: () => <>{botao('detetive', 'detetive', 'Investigar', true)}{resultado('detetive')}</> },
    { id: 'resumo', grupo: 'conversar', icone: '🎙️', nome: 'Resumo e áudio do dia', faz: 'Confira seu resumo e ouça uma mensagem em voz natural.',
      corpo: () => <><button className="btn primary principal" disabled={!!carregando} onClick={() => rodar('resumo', async () => { const r = await pedir('resumo'); if (r.origem !== 'local') void falar(r.texto, 'Resumo do dia'); else if (r.vozPublica) void falarRoteiroPublico(momentoVozAgora()); return r; })}>Ver resumo e ouvir</button>{resultado('resumo')}{resposta?.chave === 'resumo' && resposta.r.origem === 'local' && resposta.r.vozPublica && <div className="small muted">A voz da IA oferece uma mensagem geral; o resumo pessoal fica no Dito.</div>}</> },
    { id: 'conversa', grupo: 'conversar', icone: '💬', nome: 'Conversar por voz', faz: 'Toque no microfone e pergunte, por exemplo: "o que eu tenho hoje?"',
      corpo: () => <><div className="row conversa" style={{ gap: 10 }}><span className="grow small muted">{gravandoVoz.gravando ? <><VozOnda nivel={gravandoVoz.nivel} />Gravando {Math.floor(gravandoVoz.segundos / 60)}:{String(gravandoVoz.segundos % 60).padStart(2, '0')} · toque no quadrado para enviar.</> : 'Toque no microfone e fale.'}</span>
        <Mic onText={setOuvindo} onStatus={setGravandoVoz} onFinal={(d) => { setOuvindo(''); setGravandoVoz({ gravando: false, segundos: 0, nivel: 0, temVoz: false }); if (d.text.trim() || d.audio) rodar('conversa', async () => { const r = await pedir('conversa', d.text.trim(), d.audio); falar(r.texto, 'Conversa'); return r; }); }} /></div>
        {ouvindo && <div className="small muted">“{ouvindo}”</div>}{resultado('conversa')}</> },
    { id: 'editar', grupo: 'conversar', icone: '✏️', nome: 'Mudar algo falando', faz: 'Escreva o que quer mudar e a IA sugere a mudança para você aprovar.',
      corpo: () => <><form className="row" style={{ gap: 8 }} onSubmit={(e) => { e.preventDefault(); if (mudar.trim()) rodar('editar', () => pedir('editar', mudar)); }}>
        <input className="input grow" placeholder='Ex.: "passa a academia pra amanhã"' value={mudar} onChange={(e) => setMudar(e.target.value)} />
        <button className="btn primary principal" disabled={!!carregando || !mudar.trim()}>Sugerir mudança</button></form>{resultado('editar')}</> },
    { id: 'arquivo', grupo: 'conversar', icone: '📸', nome: 'Foto, print ou PDF', faz: 'Manda um papel, print ou PDF e a IA separa tarefas, agenda e anotações.',
      corpo: () => <><label className="btn primary principal" style={{ alignSelf: 'flex-start' }}><Ic e="📎" /> Escolher arquivo
        <input type="file" accept="image/*,application/pdf" style={{ display: 'none' }} onChange={(e) => { const f = e.target.files?.[0]; if (f) organizarNoFundo({ text: '', audio: null, arquivo: f }, { tasks, events, settings }); e.target.value = ''; }} /></label></> },
    { id: 'celebrar', grupo: 'revisar', icone: '🎉', nome: 'O que eu fiz de bom hoje?', faz: 'Lembra tudo que você conseguiu hoje, mesmo as coisas pequenas.',
      corpo: () => <>{botao('celebrar', 'celebrar', 'Ver o meu dia', true)}{resultado('celebrar')}</> },
    { id: 'revisao', grupo: 'revisar', icone: '🗒️', nome: 'Revisão da semana', faz: '5 perguntas rápidas de múltipla escolha sobre como foi a semana.',
      corpo: () => <button className="btn primary principal" onClick={() => setRevisao(true)}>Começar a revisão</button> },
    { id: 'rotina', grupo: 'revisar', icone: '🔁', nome: 'Montar uma rotina', faz: 'Sugere uma rotina simples com base no que você já faz.',
      corpo: () => <>{botao('rotina', 'rotina', 'Sugerir rotina', true)}{resultado('rotina')}</> },
  ];
  const daVez = ACOES.filter((a) => a.grupo === grupo);
  const atual = ACOES.find((a) => a.id === aberta);

  return (
    <>
      <Titulo id="ia" />
      <div className="segmentos ia-abas" role="tablist" aria-label="Tipo de ajuda">
        {GRUPOS_IA.map((g) => <button key={g.id} type="button" role="tab" aria-selected={grupo === g.id} className={grupo === g.id ? 'on' : ''} onClick={() => escolherGrupo(g.id)}><Ic e={g.icone} /> {g.nome}</button>)}
      </div>
      <div className="small muted">{GRUPOS_IA.find((g) => g.id === grupo)?.desc} Nada muda sem você aprovar.</div>

      <div className="ia-cartoes">
        {daVez.map((a) => (
          <button key={a.id} type="button" className={`card ia-cartao ${aberta === a.id ? 'on' : ''}`} aria-expanded={aberta === a.id} onClick={() => abrir(a.id)}>
            <span className="ia-cartao-icone" aria-hidden="true"><Ic e={a.icone} size={26} /></span>
            <span className="ia-cartao-nome">{a.nome}</span>
            <span className="ia-cartao-faz">{a.faz}</span>
          </button>
        ))}
      </div>

      {atual && (
        <section className="card col ia-area" aria-label={atual.nome}>
          <div className="row" style={{ gap: 8 }}>
            <h2 className="h2 grow"><Ic e={atual.icone} /> {atual.nome}</h2>
            <button type="button" className="btn ghost pequeno" onClick={() => { setAberta(''); limpar(); }}>Fechar</button>
          </div>
          <div className="small muted">{atual.faz}</div>
          {atual.corpo()}
        </section>
      )}

      <div className="small muted">Personalidade, voz e o seu jeito de falar ficam em <a href="#ajustes" onClick={() => { localStorage.setItem('tempus.ajustes', 'conexoes'); go('ajustes'); }}>Ajustes › Conexões e IAs</a>.</div>
      {revisao && <RevisaoSemanal onClose={() => setRevisao(false)} />}
    </>
  );
}

type Grupo = 'planejar' | 'destravar' | 'conversar' | 'revisar';
const GRUPOS_IA: { id: Grupo; icone: string; nome: string; desc: string }[] = [
  { id: 'planejar', icone: '🗓️', nome: 'Planejar', desc: 'Organizar o dia e a semana.' },
  { id: 'destravar', icone: '🧩', nome: 'Destravar', desc: 'Quando não sai do lugar ou está na dúvida.' },
  { id: 'conversar', icone: '💬', nome: 'Falar e mandar', desc: 'Falar com a IA, ouvir o resumo ou mandar foto e PDF.' },
  { id: 'revisar', icone: '🌙', nome: 'Revisar', desc: 'Olhar para trás com carinho.' },
];

// Revisão da semana num pop-up: 5 perguntas de múltipla escolha, uma por vez.
function RevisaoSemanal({ onClose }: { onClose: () => void }) {
  const pedir = useAssistente();
  const [etapa, setEtapa] = useState<'carregando' | 'perguntas' | 'fim' | 'erro'>('carregando');
  const [r, setR] = useState<RespostaIA | null>(null);
  const [fim, setFim] = useState<RespostaIA | null>(null);
  const [i, setI] = useState(0);
  const [resp, setResp] = useState<string[]>([]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { pedir('revisao_perguntas').then((x) => { setR(x); setEtapa(x.perguntas.length ? 'perguntas' : 'erro'); }).catch(() => setEtapa('erro')); }, []);
  const escolher = async (op: string) => {
    const n = [...resp, op];
    setResp(n);
    if (r && i + 1 < r.perguntas.length) { setI(i + 1); return; }
    setEtapa('carregando');
    try { setFim(await pedir('revisao_fim', r!.perguntas.map((p, k) => `${p.pergunta} → ${n[k]}`).join(' | '))); setEtapa('fim'); } catch { setEtapa('erro'); }
  };
  return createPortal(
    <div className="overlay" onClick={onClose}>
      <div className="modal" role="dialog" aria-label="Revisão da semana" style={{ maxWidth: 560 }} onClick={(e) => e.stopPropagation()}>
        <div className="row"><h2 className="h2 grow"><Ic e="🗒️" /> Revisão da semana</h2><button className="btn ghost" onClick={onClose}>✕</button></div>
        {etapa === 'carregando' && <div className="pensando muted"><Ic e="✦" /> Pensando na sua semana…</div>}
        {etapa === 'erro' && <div className="muted">Não consegui montar a revisão agora. Tente daqui a pouco.</div>}
        {etapa === 'perguntas' && r && (
          <>
            {i === 0 && r.texto && <p className="muted">{r.texto}</p>}
            <div className="small muted">Pergunta {i + 1} de {r.perguntas.length}</div>
            <div className="bar"><div style={{ width: `${((i) / r.perguntas.length) * 100}%`, background: 'var(--primary)' }} /></div>
            <h3 style={{ margin: '4px 0', fontSize: 20 }}>{r.perguntas[i].pergunta}</h3>
            <div className="col" style={{ gap: 8 }}>
              {r.perguntas[i].opcoes.map((op) => <button key={op} className="btn opcao" onClick={() => escolher(op)}>{op}</button>)}
            </div>
          </>
        )}
        {etapa === 'fim' && fim && <RespostaCard r={fim} />}
      </div>
    </div>,
    document.body,
  );
}
