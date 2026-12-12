import { Ic } from './Ic';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { falar, useAssistente, type RespostaIA } from '../ia';
import { usePrefs } from '../prefs';
import { today } from '../dates';
import { Reacoes, reacoesTexto } from './FimDoDia';

// "Como você está?": algumas vezes ao dia o Tempus pergunta se há ansiedade.
// Sim: a IA guia uma técnica diferente a cada vez, passo a passo. Não: um incentivo de coach.
// Os mesmos horários do aviso do celular (api/push-tick.ts), para o computador perguntar junto.

type Registro = { data: string; hora: string; resposta: 'sim' | 'nao'; tecnica?: string; depois?: 'melhor' | 'igual' };
const lerHist = (): Registro[] => { try { return JSON.parse(localStorage.getItem('tempus.ansiedade') || '[]'); } catch { return []; } };
const salvarHist = (r: Registro[]) => localStorage.setItem('tempus.ansiedade', JSON.stringify(r.slice(-80)));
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
  const [passo, setPasso] = useState(0);

  useEffect(() => {
    const abrir = () => setFase('pergunta');
    window.addEventListener('tempus-ansiedade', abrir);
    const porHash = () => { if (location.hash.includes('ansiedade')) { setFase('pergunta'); history.replaceState(null, '', '#agora'); } };
    porHash();
    window.addEventListener('hashchange', porHash);
    // No computador: pergunta nos mesmos horários do aviso, se o app estiver aberto.
    const tique = () => {
      if (!prefs.notif.ansiedade) return;
      const d = new Date(); const min = d.getHours() * 60 + d.getMinutes(); const data = today();
      const feitos: string[] = JSON.parse(localStorage.getItem('tempus.ansiedade.slots') || '[]');
      slotsDoDia(data).forEach((m, i) => {
        const k = `${data}-${i}`;
        if (min >= m && min <= m + 20 && !feitos.includes(k)) { localStorage.setItem('tempus.ansiedade.slots', JSON.stringify([...feitos, k].slice(-30))); setFase((f) => (f === 'fechado' ? 'pergunta' : f)); }
      });
    };
    tique();
    const id = setInterval(tique, 60000);
    return () => { window.removeEventListener('tempus-ansiedade', abrir); window.removeEventListener('hashchange', porHash); clearInterval(id); };
  }, [prefs.notif.ansiedade]);

  const registrar = (r: Partial<Registro> & { resposta: 'sim' | 'nao' }) => { const h = lerHist(); h.push({ data: today(), hora: new Date().toTimeString().slice(0, 5), ...r }); salvarHist(h); };
  const nao = () => {
    registrar({ resposta: 'nao' });
    const antigas: string[] = JSON.parse(localStorage.getItem('tempus.ansiedade.frases') || '[]');
    setFrase(RESERVA_NAO[antigas.length % RESERVA_NAO.length]); setFase('nao');
    pedir('ansiedade_nao', antigas.slice(-8).join(' | ') + reacoesTexto()).then((r) => { if (r.texto) { setFrase(r.texto); localStorage.setItem('tempus.ansiedade.frases', JSON.stringify([...antigas, r.texto].slice(-20))); } }).catch(() => {});
  };
  const sim = () => {
    setFase('preparando'); setPasso(0);
    const usadas = lerHist().filter((x) => x.tecnica).slice(-6).map((x) => x.tecnica).join(', ');
    pedir('ansiedade', usadas + ansiedadeTexto())
      .then((r) => { setGuia(r); setFase('sim'); registrar({ resposta: 'sim', tecnica: r.titulo }); })
      .catch(() => { setGuia({ texto: 'Estou aqui com você. Vamos respirar juntos, bem devagar.', titulo: 'Respiração quadrada', subtarefas: ['Solte os ombros e apoie os pés no chão.', 'Inspire contando 1, 2, 3, 4.', 'Segure o ar contando 1, 2, 3, 4.', 'Solte o ar contando 1, 2, 3, 4.', 'Fique sem ar contando 1, 2, 3, 4. Repita 4 vezes.'], carga: '', mudancas: [], novas: [], perguntas: [], escolha: '' }); setFase('sim'); registrar({ resposta: 'sim', tecnica: 'Respiração quadrada' }); });
  };
  const depois = (como: 'melhor' | 'igual') => {
    const h = lerHist(); const ult = h[h.length - 1]; if (ult) { ult.depois = como; salvarHist(h); }
    if (como === 'igual') sim(); else setFase('fim');
  };
  const fechar = () => { setFase('fechado'); setGuia(null); };
  if (fase === 'fechado') return null;

  // Pergunta e resposta "não": cartão discreto, não trava o app.
  if (fase === 'pergunta' || fase === 'nao' || fase === 'fim') return (
    <div className="ansiedade-cartao" role="dialog" aria-label="Como você está?">
      <button type="button" className="ia-fechar" onClick={fechar} aria-label="Fechar">×</button>
      {fase === 'pergunta' && <>
        <b><Ic e="🫶" /> Como você está agora?</b>
        <div className="small muted">Está sentindo ansiedade neste momento?</div>
        <div className="row" style={{ gap: 8 }}>
          <button type="button" className="btn" onClick={sim}>Sim, estou</button>
          <button type="button" className="btn" onClick={nao}>Não, estou bem</button>
        </div>
      </>}
      {fase === 'nao' && <><b><Ic e="💪" /> {frase}</b><Reacoes frase={`Check-in: ${frase}`} pequeno /></>}
      {fase === 'fim' && <><b><Ic e="🌿" /> Que bom que melhorou. Fica comigo: um passo de cada vez.</b><button type="button" className="btn pequeno" style={{ alignSelf: 'flex-start' }} onClick={fechar}>Voltar ao dia</button></>}
    </div>
  );

  // Processo guiado: tela calma, um passo por vez.
  const passos = guia?.subtarefas || [];
  return createPortal(
    <div className="ansiedade-guia" role="dialog" aria-modal="true" aria-label="Vamos desacelerar">
      <button type="button" className="btn ghost ansiedade-sair" onClick={fechar}>✕ Sair</button>
      {fase === 'preparando' || !guia ? (
        <div className="ansiedade-centro"><div className="ansiedade-bola" aria-hidden="true" /><p>Estou aqui. Preparando algo para você.</p></div>
      ) : passo < passos.length ? (
        <div className="ansiedade-centro">
          <div className="ansiedade-bola" aria-hidden="true" />
          <div className="label">{guia.titulo} · passo {passo + 1} de {passos.length}</div>
          {passo === 0 && <p className="muted">{guia.texto}</p>}
          <h2>{passos[passo]}</h2>
          <div className="row" style={{ gap: 10, justifyContent: 'center' }}>
            <button type="button" className="btn ghost" onClick={() => falar(passos[passo], guia.titulo)}><Ic e="🔊" /> Ouvir</button>
            <button type="button" className="btn big primary" onClick={() => setPasso(passo + 1)}>{passo + 1 < passos.length ? 'Próximo passo' : 'Terminei'}</button>
          </div>
        </div>
      ) : (
        <div className="ansiedade-centro">
          <h2>Como você está agora?</h2>
          <div className="row" style={{ gap: 10, justifyContent: 'center' }}>
            <button type="button" className="btn big primary" onClick={() => depois('melhor')}>Melhorei</button>
            <button type="button" className="btn big" onClick={() => depois('igual')}>Ainda sinto ansiedade, outro jeito</button>
          </div>
          <p className="small muted">Se a angústia estiver muito forte, o CVV atende de graça, a qualquer hora, no 188.</p>
        </div>
      )}
    </div>,
    document.body,
  );
}
