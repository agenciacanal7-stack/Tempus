import { useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useTempus, openTasks, type Task } from '../store';
import { useAssistente, falar, type RespostaIA } from '../ia';
import { RespostaCard, useChamada } from '../components/RespostaIA';
import { Mic, type Ditado } from '../components/Mic';
import { Organizar } from '../components/Organizar';
import { toast } from '../components/Toast';

// Assistente: todas as ajudas da IA num só lugar, separadas por assunto.
// Cada botão abre a resposta logo abaixo dele; nada muda sem você aprovar.
export function Assistente({ go }: { go: (s: string) => void }) {
  const { tasks } = useTempus();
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

  const resultado = (chave: string, alvo?: Task | null) => (
    <>
      {carregando === chave && <div className="pensando small muted">✦ Pensando…</div>}
      {resposta?.chave === chave && <RespostaCard r={resposta.r} alvo={alvo} onFeito={() => {}} />}
    </>
  );
  const botao = (chave: string, acao: string, children: ReactNode, primario = false) => (
    <button key={chave} type="button" className={`btn ${primario ? 'primary' : ''}`} disabled={!!carregando} onClick={() => rodar(chave, () => pedir(acao))}>{children}</button>
  );
  const alvoTravado = abertas.find((t) => t.id === travada) || null;

  return (
    <>
      <div>
        <h1 className="title">Assistente</h1>
        <div className="muted">A IA olha seu dia e sugere. Você sempre decide o que aplicar.</div>
      </div>

      <section className="card col ia-grupo">
        <h2 className="h2">🗓️ Planejar</h2>
        <div className="row" style={{ gap: 8 }}>
          {botao("manha", "manha", "☀️ Por onde começo hoje?", true)}
          {botao("semana", "semana", "📅 Planejar minha semana")}
        </div>
        {resultado("manha")}{resultado("semana")}
        <form className="row" style={{ gap: 8 }} onSubmit={(e) => { e.preventDefault(); if (atraso) rodar('atrasei', () => pedir('atrasei', atraso)); }}>
          <span className="small" style={{ fontWeight: 700 }}>⏰ Atrasei</span>
          {['30 min', '1h', '2h', 'meio período'].map((x) => <button key={x} type="button" className={`btn ${atraso === x ? 'primary' : 'ghost'}`} style={{ minHeight: 38, padding: '6px 12px' }} onClick={() => { setAtraso(x); rodar('atrasei', () => pedir('atrasei', x)); }}>{x}</button>)}
        </form>
        {resultado("atrasei")}
        <form className="row" style={{ gap: 8 }} onSubmit={(e) => { e.preventDefault(); if (horario.trim()) rodar('horario', () => pedir('horario', horario)); }}>
          <input className="input grow" placeholder='Ex.: "arruma 1h essa semana pra academia"' value={horario} onChange={(e) => setHorario(e.target.value)} />
          <button className="btn" disabled={!!carregando}>🔎 Achar horário</button>
        </form>
        {resultado("horario")}
      </section>

      <section className="card col ia-grupo">
        <h2 className="h2">🧩 Destravar</h2>
        <div className="row" style={{ gap: 8 }}>
          <select className="input grow" value={travada} onChange={(e) => setTravada(e.target.value)} aria-label="Em qual tarefa você travou?">
            <option value="">Em qual tarefa você travou?</option>
            {abertas.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}
          </select>
          <button className="btn primary" disabled={!travada || !!carregando} onClick={() => rodar('travado', () => pedir('travado', alvoTravado?.title || ''))}>🪜 Estou travado</button>
        </div>
        {resultado("travado", alvoTravado)}
        <form className="row" style={{ gap: 8 }} onSubmit={(e) => { e.preventDefault(); if (duvida.trim()) rodar('decidir', () => pedir('decidir', duvida)); }}>
          <input className="input grow" placeholder='Ex.: "faço as artes do Carisma ou o relatório?"' value={duvida} onChange={(e) => setDuvida(e.target.value)} />
          <button className="btn" disabled={!!carregando}>⚖️ A ou B?</button>
        </form>
        {resultado("decidir")}
        <div className="row" style={{ gap: 8 }}>{botao("detetive", "detetive", "🕵️ O que ando adiando?")}</div>
        {resultado("detetive")}
      </section>

      <section className="card col ia-grupo">
        <h2 className="h2">🎧 Ouvir e falar</h2>
        <div className="row" style={{ gap: 8 }}>
          <button className="btn primary" disabled={!!carregando} onClick={() => rodar('resumo', async () => { const r = await pedir('resumo'); falar(r.texto); return r; })}>🎙️ Resumo do dia falado</button>
        </div>
        {resultado("resumo")}
        <div className="row conversa" style={{ gap: 10 }}>
          <span className="grow small"><b>Conversar por voz</b><br /><span className="muted">Toque no microfone e pergunte: "o que eu tenho hoje?"</span></span>
          <Mic onText={setOuvindo} onFinal={(d) => { setOuvindo(''); if (d.text.trim()) rodar('conversa', async () => { const r = await pedir('conversa', d.text); falar(r.texto); return r; }); }} />
        </div>
        {ouvindo && <div className="small muted">“{ouvindo}”</div>}
        {resultado("conversa")}
        <form className="row" style={{ gap: 8 }} onSubmit={(e) => { e.preventDefault(); if (mudar.trim()) rodar('editar', () => pedir('editar', mudar)); }}>
          <input className="input grow" placeholder='Mudar algo: "remarca a reunião pra 16h"' value={mudar} onChange={(e) => setMudar(e.target.value)} />
          <button className="btn" disabled={!!carregando}>✏️ Mudar</button>
        </form>
        {resultado("editar")}
      </section>

      <section className="card col ia-grupo">
        <h2 className="h2">📸 Foto, print ou PDF</h2>
        <div className="small muted">Mande uma foto de um papel, um print de conversa ou um PDF. A IA separa o que é tarefa, agenda e anotação.</div>
        <label className="btn" style={{ alignSelf: 'flex-start' }}>
          📎 Escolher arquivo
          <input type="file" accept="image/*,application/pdf" style={{ display: 'none' }} onChange={(e) => { const f = e.target.files?.[0]; if (f) setArquivo({ text: '', audio: null, arquivo: f }); e.target.value = ''; }} />
        </label>
        {arquivo && <Organizar ditado={arquivo} onClose={() => setArquivo(null)} fallback={async () => { toast('Não consegui ler esse arquivo.'); }} />}
      </section>

      <section className="card col ia-grupo">
        <h2 className="h2">🌙 Refletir</h2>
        <div className="row" style={{ gap: 8 }}>
          {botao("celebrar", "celebrar", "🎉 O que eu fiz de bom hoje?")}
          <button className="btn" onClick={() => setRevisao(true)}>🗒️ Revisão da semana</button>
          {botao("rotina", "rotina", "🔁 Montar uma rotina")}
        </div>
        {resultado("celebrar")}{resultado("rotina")}
      </section>

      {resposta && <button className="btn link" style={{ alignSelf: 'flex-start' }} onClick={limpar}>Fechar resposta</button>}
      <div className="small muted">Personalidade, voz e o seu jeito de falar ficam em <a href="#ajustes" onClick={() => { localStorage.setItem('tempus.ajustes', 'conexoes'); go('ajustes'); }}>Ajustes › Conexões e IAs</a>.</div>
      {revisao && <RevisaoSemanal onClose={() => setRevisao(false)} />}
    </>
  );
}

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
        <div className="row"><h2 className="h2 grow">🗒️ Revisão da semana</h2><button className="btn ghost" onClick={onClose}>✕</button></div>
        {etapa === 'carregando' && <div className="pensando muted">✦ Pensando na sua semana…</div>}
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
