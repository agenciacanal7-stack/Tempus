import { Ic, comIcone } from './Ic';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { HUMORES, ENERGIAS, useHumor, useEnergia, useMare, type Mare } from '../humor';
import { useItens } from '../itens';
import { useTempus } from '../store';
import { today } from '../dates';
import { MascoteSVG, useMascote } from './Mascote';
import { lerItemConta, salvarItemConta } from '../storageConta';

const chave = () => 'tempus.checkin.' + today();
export const abrirCheckIn = () => window.dispatchEvent(new Event('tempus-checkin'));

// Check-in do dia num pop-up só: como você está, sua energia e a maré. Uma vez por dia.
export function CheckIn() {
  const { session, setBadDay } = useTempus();
  const { humor, mudar: mudarHumor } = useHumor();
  const { energia, mudar: mudarEnergia } = useEnergia();
  const { mare, mudar: mudarMare } = useMare();
  const { mascote } = useMascote();
  const log = useItens<{ quando: string; nivel: string }>('energia');
  const uid = session?.user?.id || null;
  const [aberto, setAberto] = useState(() => Boolean(uid) && !lerItemConta(chave(), uid) && new Date().getHours() < 14 && localStorage.getItem('tempus.tour') === '1');
  const [passo, setPasso] = useState(0);
  useEffect(() => {
    const on = () => { setPasso(0); setAberto(true); };
    const onConta = () => {
      setPasso(0);
      setAberto(false);
    };
    window.addEventListener('tempus-checkin', on);
    window.addEventListener('tempus-conta-mudou', onConta);
    return () => {
      window.removeEventListener('tempus-checkin', on);
      window.removeEventListener('tempus-conta-mudou', onConta);
    };
  }, []);
  useEffect(() => {
    if (!uid) { setAberto(false); return; }
    setAberto(!lerItemConta(chave(), uid) && new Date().getHours() < 14 && localStorage.getItem('tempus.tour') === '1');
  }, [uid]);
  if (!aberto || !session || !uid) return null;
  const fechar = () => { salvarItemConta(chave(), '1', uid); setAberto(false); };
  const MARES: [Mare, string, string][] = [['vazia', '🌊 Vazia', 'Pouca energia: só 2 tarefas hoje'], ['normal', '🌊 Normal', 'O seu limite de sempre'], ['cheia', '🌊 Cheia', 'Muita energia: cabe um pouco mais']];
  return createPortal(
    <div className="overlay">
      <div className="modal checkin" role="dialog" aria-label="Check-in do dia">
        <div className="row" style={{ gap: 10 }}>
          {mascote !== 'nenhum' && <MascoteSVG id={mascote} size={48} />}
          <div className="grow"><b>Bom dia! Check-in rápido</b><div className="small muted">Passo {passo + 1} de 3 · leva 10 segundos</div></div>
          <button className="btn link" onClick={fechar}>Pular</button>
        </div>
        {passo === 0 && (<>
          <h2 className="h2">Como você está hoje?</h2>
          <div className="col" style={{ gap: 8 }}>{HUMORES.map((h) => <button key={h.id} className={`btn opcao ${humor === h.id ? 'primary' : ''}`} onClick={() => { mudarHumor(h.id); if (h.id === 'pesado') setBadDay(true); setPasso(1); }}><Ic e={h.icone} /> {h.nome}</button>)}</div>
        </>)}
        {passo === 1 && (<>
          <h2 className="h2">E a energia?</h2>
          <div className="col" style={{ gap: 8 }}>{ENERGIAS.map((e) => <button key={e.id} className={`btn opcao ${energia === e.id ? 'primary' : ''}`} onClick={() => { mudarEnergia(e.id); log.criar({ quando: new Date().toISOString(), nivel: e.id }).catch(() => {}); setPasso(2); }}>{comIcone(e.nome)}</button>)}</div>
        </>)}
        {passo === 2 && (<>
          <h2 className="h2">Como está a maré esses dias?</h2>
          <div className="col" style={{ gap: 8 }}>{MARES.map(([m, n, d]) => <button key={m} className={`btn opcao ${mare === m ? 'primary' : ''}`} onClick={() => { mudarMare(m); fechar(); }}><span className="col" style={{ alignItems: 'flex-start', gap: 2 }}><b>{comIcone(n)}</b><span className="small">{d}</span></span></button>)}</div>
        </>)}
      </div>
    </div>,
    document.body,
  );
}
