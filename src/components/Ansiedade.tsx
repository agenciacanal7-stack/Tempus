import { Ic } from './Ic';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { falar, pararVoz, useAudio, useAssistente, type RespostaIA } from '../ia';
import { usePrefs } from '../prefs';
import { today } from '../dates';
import { Reacoes, reacoesTexto } from './FimDoDia';
import { lerItemConta, obterGeracaoStorageConta, obterUidStorageConta, salvarItemConta } from '../storageConta';

// "Como você está?": algumas vezes ao dia o Dito pergunta se há ansiedade.
// Sim: a IA guia uma técnica diferente a cada vez, passo a passo. Não: um incentivo de coach.
// Os mesmos horários do aviso do celular (api/push-tick.ts), para o computador perguntar junto.

type Registro = { data: string; hora: string; resposta: 'sim' | 'nao'; tecnica?: string; depois?: 'melhor' | 'igual' };
const lerHist = (uid?: string | null): Registro[] => { try { return JSON.parse(lerItemConta('tempus.ansiedade', uid) || '[]'); } catch { return []; } };
const salvarHist = (r: Registro[], uid?: string | null) => { salvarItemConta('tempus.ansiedade', JSON.stringify(r.slice(-80)), uid); };
export function ansiedadeTexto() {
  const r = lerHist().slice(-8);
  return r.length ? `\n\nCHECK-INS DE ANSIEDADE (recentes):\n${r.map((x) => `${x.data} ${x.hora}: ${x.resposta === 'sim' ? `com ansiedade${x.tecnica ? `, fez ${x.tecnica}` : ''}${x.depois ? `, depois ficou ${x.depois}` : ''}` : 'sem ansiedade'}`).join('\n')}` : '';
}
export const abrirAnsiedade = () => window.dispatchEvent(new Event('tempus-ansiedade'));
const RESERVA_NAO = ['Que bom! Segue firme, um passo de cada vez. Você está indo muito bem.', 'Maravilha. Guarda essa paz e continua: hoje é dia de conquista.', 'Perfeito! Se cuida e continua. Deus está contigo no ritmo de hoje.'];

function slotsDoDia(data: string) {
  const sem = [...data].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 9973, 7);
  return [10 * 60, 14 * 60 + 30, 18 * 60 + 30].map((b, i) => b + ((sem * (i + 3)) % 75));
}

export function Ansiedade() {
  const pedir = useAssistente();
  const { prefs } = usePrefs();
  const [fase, setFase] = useState<'fechado' | 'pergunta' | 'nao' | 'preparando' | 'sim' | 'fim'>('fechado');
  const [frase, setFrase] = useState('');
  const [guia, setGuia] = useState<RespostaIA | null>(null);
  const [rodada, setRodada] = useState(0);

  useEffect(() => {
    const onConta = () => {
      pararVoz();
      setFase('fechado');
      setFrase('');
      setGuia(null);
      setRodada(0);
    };
    window.addEventListener('tempus-conta-mudou', onConta);
    const abrir = () => { if (obterUidStorageConta()) setFase('pergunta'); };
    window.addEventListener('tempus-ansiedade', abrir);
    const porHash = () => { if (obterUidStorageConta() && location.hash.includes('ansiedade')) { setFase('pergunta'); history.replaceState(null, '', '#agora'); } };
    porHash();
    window.addEventListener('hashchange', porHash);
    // No computador: pergunta nos mesmos horários do aviso, se o app estiver aberto.
    const tique = () => {
      const uid = obterUidStorageConta();
      if (!uid || !prefs.notif.ansiedade) return;
      const d = new Date(); const min = d.getHours() * 60 + d.getMinutes(); const data = today();
      let feitos: string[] = [];
      try { feitos = JSON.parse(lerItemConta('tempus.ansiedade.slots', uid) || '[]'); } catch { feitos = []; }
      slotsDoDia(data).forEach((m, i) => {
        const k = `${data}-${i}`;
        if (min >= m && min <= m + 20 && !feitos.includes(k)) {
          feitos = [...feitos, k].slice(-30);
          salvarItemConta('tempus.ansiedade.slots', JSON.stringify(feitos), uid);
          setFase((f) => (f === 'fechado' ? 'pergunta' : f));
        }
      });
    };
    tique();
    const id = setInterval(tique, 60000);
    return () => { window.removeEventListener('tempus-conta-mudou', onConta); window.removeEventListener('tempus-ansiedade', abrir); window.removeEventListener('hashchange', porHash); clearInterval(id); };
  }, [prefs.notif.ansiedade]);

  const registrar = (r: Partial<Registro> & { resposta: 'sim' | 'nao' }, uidOpt?: string | null) => {
    const uid = uidOpt ?? obterUidStorageConta();
    if (!uid) return;
    const h = lerHist(uid); h.push({ data: today(), hora: new Date().toTimeString().slice(0, 5), ...r }); salvarHist(h, uid);
  };
  const nao = () => {
    const uid = obterUidStorageConta();
    const geracao = obterGeracaoStorageConta();
    if (!uid) return;
    registrar({ resposta: 'nao' }, uid);
    let antigas: string[] = [];
    try { antigas = JSON.parse(lerItemConta('tempus.ansiedade.frases', uid) || '[]'); } catch { antigas = []; }
    setFrase(RESERVA_NAO[antigas.length % RESERVA_NAO.length]); setFase('nao');
    pedir('ansiedade_nao', antigas.slice(-8).join(' | ') + reacoesTexto()).then((r) => {
      if (obterUidStorageConta() !== uid || obterGeracaoStorageConta() !== geracao) return;
      if (r.texto) { setFrase(r.texto); salvarItemConta('tempus.ansiedade.frases', JSON.stringify([...antigas, r.texto].slice(-20)), uid); }
    }).catch(() => {});
  };
  const sim = () => {
    const uid = obterUidStorageConta();
    const geracao = obterGeracaoStorageConta();
    if (!uid) return;
    setFase('preparando'); setRodada(0);
    const usadas = lerHist(uid).filter((x) => x.tecnica).slice(-6).map((x) => x.tecnica).join(', ');
    pedir('ansiedade', usadas + ansiedadeTexto())
      .then((r) => {
        if (obterUidStorageConta() !== uid || obterGeracaoStorageConta() !== geracao) return;
        setGuia(r); setFase('sim'); registrar({ resposta: 'sim', tecnica: r.titulo }, uid);
      })
      .catch(() => {
        if (obterUidStorageConta() !== uid || obterGeracaoStorageConta() !== geracao) return;
        setGuia({ texto: 'Estou aqui com você. Vamos respirar juntos, bem devagar.', titulo: 'Respiração quadrada', subtarefas: ['Solte os ombros e apoie os pés no chão.', 'Inspire contando 1, 2, 3, 4.', 'Segure o ar contando 1, 2, 3, 4.', 'Solte o ar contando 1, 2, 3, 4.', 'Fique sem ar contando 1, 2, 3, 4. Repita 4 vezes.'], carga: '', mudancas: [], novas: [], perguntas: [], escolha: '' }); setFase('sim'); registrar({ resposta: 'sim', tecnica: 'Respiração quadrada' }, uid);
      });
  };
  const depois = (como: 'melhor' | 'igual') => {
    const uid = obterUidStorageConta();
    if (!uid) return;
    const h = lerHist(uid); const ult = h[h.length - 1]; if (ult) { ult.depois = como; salvarHist(h, uid); }
    if (como === 'igual') sim(); else setFase('fim');
  };
  const fechar = () => { setFase('fechado'); setGuia(null); };
  if (fase === 'fechado') return null;

  // Pergunta e resposta "não": cartão discreto, não trava o app.
  if (fase === 'pergunta' || fase === 'nao' || fase === 'fim') return (
    <div className="ansiedade-cartao" role="dialog" aria-label="Como você está?">
      <button type="button" className="ia-fechar" onClick={fechar} aria-label="Fechar">×</button>
      {fase === 'pergunta' && <>
        <b><Ic e="🫶" /> Está sentindo ansiedade agora?</b>
        <div className="row" style={{ gap: 8 }}>
          <button type="button" className="btn" onClick={sim}>Sim</button>
          <button type="button" className="btn" onClick={nao}>Não</button>
        </div>
      </>}
      {fase === 'nao' && <><b><Ic e="💪" /> {frase}</b><Reacoes frase={`Check-in: ${frase}`} pequeno /></>}
      {fase === 'fim' && <><b><Ic e="🌿" /> Que bom que melhorou. Fica comigo: um passo de cada vez.</b><button type="button" className="btn pequeno" style={{ alignSelf: 'flex-start' }} onClick={fechar}>Voltar ao dia</button></>}
    </div>
  );

  // Processo guiado: escolhe voz ou texto e o Dito conduz tudo sozinho até o fim.
  return createPortal(
    <div className="ansiedade-guia" role="dialog" aria-modal="true" aria-label="Vamos desacelerar">
      <button type="button" className="btn ghost ansiedade-sair" onClick={() => { pararVoz(); fechar(); }}>✕ Sair</button>
      {fase === 'preparando' || !guia ? (
        <div className="ansiedade-centro"><div className="ansiedade-bola" aria-hidden="true" /><p>Estou aqui. Preparando algo para você.</p></div>
      ) : <Conduzir key={guia.titulo + rodada} guia={guia} voltar={(como) => { pararVoz(); if (como === 'repetir') setRodada((r) => r + 1); else depois(como); }} />}
    </div>,
    document.body,
  );
}

// Quanto tempo cada passo fica na tela: tempo de ler mais tempo de fazer (contagens e repetições ganham mais).
function duracao(t: string) {
  const palavras = t.split(/\s+/).length;
  let seg = Math.min(40, Math.max(12, palavras * 0.9 + 8));
  if (/repita|vezes|cont(e|ando)|inspire|expire|segure|solte o ar/i.test(t)) seg += 14;
  return seg;
}

function Conduzir({ guia, voltar }: { guia: RespostaIA; voltar: (como: 'melhor' | 'igual' | 'repetir') => void }) {
  const passos = [guia.texto, ...(guia.subtarefas || [])].filter(Boolean);
  const [modo, setModo] = useState<'' | 'voz' | 'texto'>('');
  const [i, setI] = useState(0);
  const [tempo, setTempo] = useState(0);
  const [pausado, setPausado] = useState(false);
  const [falaAcabou, setFalaAcabou] = useState(false);
  const audio = useAudio();
  const comecou = useRef(0);
  const fim = i >= passos.length;
  const dur = i === 0 ? 6 : duracao(passos[i] || '');

  // Na voz: fala o passo e só começa a contar quando a fala termina.
  useEffect(() => {
    if (!modo || fim) return;
    setTempo(0); setFalaAcabou(modo === 'texto');
    if (modo === 'voz') { comecou.current = Date.now(); falar(i === 0 ? `${guia.titulo}. ${passos[0]}` : passos[i], guia.titulo).catch(() => setFalaAcabou(true)); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modo, i]);
  useEffect(() => {
    if (modo !== 'voz' || falaAcabou) return;
    if (audio?.estado === 'fim' || (!audio && Date.now() - comecou.current > 1500)) setFalaAcabou(true);
    const seguro = setTimeout(() => setFalaAcabou(true), 45000);
    return () => clearTimeout(seguro);
  }, [audio, modo, falaAcabou]);
  useEffect(() => {
    if (!modo || fim || pausado || !falaAcabou) return;
    const id = setInterval(() => setTempo((t) => t + 0.25), 250);
    return () => clearInterval(id);
  }, [modo, fim, pausado, falaAcabou]);
  useEffect(() => { if (tempo >= dur && !fim) setI((x) => x + 1); }, [tempo, dur, fim]);
  useEffect(() => { if (fim) pararVoz(); }, [fim]);

  if (!modo) return (
    <div className="ansiedade-centro">
      <div className="ansiedade-bola" aria-hidden="true" />
      <div className="label">{guia.titulo} · uns {Math.max(2, Math.round(passos.reduce((a, p, k) => a + (k ? duracao(p) : 6), 0) / 60))} minutos</div>
      <p>{guia.texto}</p>
      <b>Eu conduzo tudo até o fim. É só acompanhar.</b>
      <div className="ansiedade-modos">
        <button type="button" className="btn big primary" onClick={() => setModo('voz')}><Ic e="🔊" cor="currentColor" /> Começar com voz guiando</button>
        <button type="button" className="btn big" onClick={() => setModo('texto')}><Ic e="📖" /> Começar só com o texto</button>
      </div>
    </div>
  );
  if (fim) return (
    <div className="ansiedade-centro">
      <h2>Como você está agora?</h2>
      <div className="ansiedade-modos">
        <button type="button" className="btn big primary" onClick={() => voltar('melhor')}>Melhorei</button>
        <button type="button" className="btn big" onClick={() => voltar('repetir')}>Repetir este processo</button>
        <button type="button" className="btn big ghost" onClick={() => voltar('igual')}>Ainda sinto, tentar outro jeito</button>
      </div>
      <p className="small muted">Se a angústia estiver muito forte, o CVV atende de graça, a qualquer hora, no 188.</p>
    </div>
  );
  const esperandoVoz = modo === 'voz' && !falaAcabou;
  return (
    <div className="ansiedade-centro">
      <div className="ansiedade-bola" aria-hidden="true" />
      <div className="label">{guia.titulo} · {i === 0 ? 'começando' : `passo ${i} de ${passos.length - 1}`}</div>
      <h2 aria-live="polite">{passos[i]}</h2>
      <div className="ansiedade-tempo" aria-hidden="true"><i style={{ width: `${esperandoVoz ? 0 : Math.min(100, (tempo / dur) * 100)}%` }} /></div>
      <div className="small muted">{esperandoVoz ? (audio?.estado === 'preparando' ? 'Preparando a voz…' : 'Ouça com calma…') : pausado ? 'Pausado. Fique o tempo que precisar.' : 'Faça com calma. O próximo passo vem sozinho.'}</div>
      <div className="ansiedade-pontos" aria-hidden="true">{passos.map((_, k) => <span key={k} className={k < i ? 'ok' : k === i ? 'on' : ''} />)}</div>
      <div className="row" style={{ gap: 8, justifyContent: 'center' }}>
        <button type="button" className="btn ghost" onClick={() => setPausado(!pausado)}>{pausado ? 'Continuar' : 'Pausar'}</button>
        <button type="button" className="btn link" onClick={() => setI(i + 1)}>Pular passo</button>
      </div>
    </div>
  );
}
