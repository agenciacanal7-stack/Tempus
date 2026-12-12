import { useEffect, useState } from 'react';
import { useAssistente } from '../ia';
import { useTempus, doneToday } from '../store';
import { MascoteSVG, useMascote } from './Mascote';
import { today } from '../dates';

// Fim do dia: o mascote comemora com uma frase da IA, sempre diferente.
// Temas: produtividade, vitória, fé (buscar o Senhor), família, descanso. Sem culpa.
const RESERVA = [
  'Parabéns, seu dia finalizou. Você fez a sua parte, agora descanse no Senhor.',
  'Dia concluído! Cada passo de hoje conta. Aproveita a família e recarrega.',
  'Missão de hoje cumprida. Agradeça a Deus pelo caminho e pelo descanso.',
  'Você venceu o dia, um passo de cada vez. Amanhã a gente segue junto.',
  'Fechou o dia! Quem é fiel no pouco, sobre o muito será colocado.',
  'Tudo feito por hoje. Abrace quem você ama e deixe a mente respirar.',
];
const CHAVE = 'tempus.fimdia';
type Guardado = { data: string; frase: string; antigas: string[] };
const ler = (): Guardado => { try { return { data: '', frase: '', antigas: [], ...JSON.parse(localStorage.getItem(CHAVE) || '{}') }; } catch { return { data: '', frase: '', antigas: [] }; } };

export function useFraseFimDoDia(ativo: boolean) {
  const pedir = useAssistente();
  const [g, setG] = useState<Guardado>(ler);
  const reserva = RESERVA[new Date().getDate() % RESERVA.length];
  useEffect(() => {
    if (!ativo || g.data === today()) return;
    let vivo = true;
    pedir('fim_dia', g.antigas.slice(-12).join(' | ')).then((r) => {
      const frase = (r.texto || '').trim();
      if (!vivo || !frase) return;
      const novo = { data: today(), frase, antigas: [...g.antigas, frase].slice(-20) };
      localStorage.setItem(CHAVE, JSON.stringify(novo)); setG(novo);
    }).catch(() => {});
    return () => { vivo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ativo]);
  const outra = async () => {
    try { const r = await pedir('fim_dia', [...g.antigas].slice(-12).join(' | ')); const frase = (r.texto || '').trim(); if (frase) { const novo = { data: today(), frase, antigas: [...g.antigas, frase].slice(-20) }; localStorage.setItem(CHAVE, JSON.stringify(novo)); setG(novo); } } catch { /* fica a atual */ }
  };
  return { frase: g.data === today() && g.frase ? g.frase : reserva, outra };
}

export function FimDoDia({ compacto = false, extra }: { compacto?: boolean; extra?: React.ReactNode }) {
  const { tasks } = useTempus();
  const { mascote } = useMascote();
  const { frase, outra } = useFraseFimDoDia(true);
  const [girando, setGirando] = useState(false);
  const feitas = doneToday(tasks).length;
  return (
    <div className={`fim-dia ${compacto ? 'compacto' : ''}`}>
      <div className="fim-dia-mascote">{mascote !== 'nenhum' ? <MascoteSVG id={mascote} size={compacto ? 56 : 84} /> : <span style={{ fontSize: 44 }}>🌙</span>}</div>
      <div className="col" style={{ gap: 8 }}>
        <div className="label">Dia concluído com sucesso</div>
        <div className="fim-dia-frase">{frase}</div>
        <div className="row" style={{ gap: 8 }}>
          {feitas > 0 && <span className="chip">✓ {feitas} {feitas === 1 ? 'coisa feita' : 'coisas feitas'} hoje</span>}
          <span className="chip">Amanhã a gente reajusta, sem culpa</span>
          <button className="btn link" disabled={girando} onClick={async () => { setGirando(true); await outra(); setGirando(false); }}>{girando ? 'Pensando' : '↻ Outra frase'}</button>
        </div>
        {extra}
      </div>
    </div>
  );
}
