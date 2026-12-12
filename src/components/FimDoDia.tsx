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

// Reações às frases: ensinam a IA como a pessoa está se sentindo.
export const REACOES = [
  { e: '🙏', nome: 'Amém', sentido: 'concordou com fé, gratidão' },
  { e: '❤️', nome: 'Amei', sentido: 'gostou, se sentiu acolhido(a)' },
  { e: '😢', nome: 'Triste', sentido: 'dia difícil, tristeza ou cansaço' },
  { e: '🤩', nome: 'Muito feliz', sentido: 'muita alegria e animação' },
];
type Reacao = { data: string; frase: string; e: string };
export const lerReacoes = (): Reacao[] => { try { return JSON.parse(localStorage.getItem('tempus.reacoes') || '[]'); } catch { return []; } };
export function salvarReacao(frase: string, e: string) {
  const lista = lerReacoes().filter((x) => !(x.data === today() && x.frase === frase));
  if (e) lista.push({ data: today(), frase, e });
  localStorage.setItem('tempus.reacoes', JSON.stringify(lista.slice(-60)));
}
export const reacaoDe = (frase: string) => lerReacoes().find((x) => x.data === today() && x.frase === frase)?.e || '';
export function Reacoes({ frase, pequeno = false }: { frase: string; pequeno?: boolean }) {
  const [minha, setMinha] = useState(() => reacaoDe(frase));
  useEffect(() => setMinha(reacaoDe(frase)), [frase]);
  return (
    <div className={`reacoes ${pequeno ? 'pequeno' : ''}`} role="group" aria-label="Como isso te tocou?">
      {REACOES.map((r) => <button key={r.e} type="button" className={minha === r.e ? 'on' : ''} aria-pressed={minha === r.e} title={r.nome} onClick={() => { const n = minha === r.e ? '' : r.e; salvarReacao(frase, n); setMinha(n); }}><span aria-hidden="true">{r.e}</span><small>{r.nome}</small></button>)}
    </div>
  );
}
export function reacoesTexto() {
  const r = lerReacoes().slice(-10);
  if (!r.length) return '';
  return `\n\nCOMO A PESSOA SE SENTIU (reações dela às frases e áudios da IA, da mais antiga para a mais recente):\n${r.map((x) => `${x.data} (${x.frase.slice(0, 40)}): ${x.e} ${REACOES.find((y) => y.e === x.e)?.sentido || ''}`).join('\n')}`;
}
type Guardado = { data: string; frase: string; antigas: string[] };
const ler = (): Guardado => { try { return { data: '', frase: '', antigas: [], ...JSON.parse(localStorage.getItem(CHAVE) || '{}') }; } catch { return { data: '', frase: '', antigas: [] }; } };

export function useFraseFimDoDia(ativo: boolean) {
  const pedir = useAssistente();
  const [g, setG] = useState<Guardado>(ler);
  const reserva = RESERVA[new Date().getDate() % RESERVA.length];
  useEffect(() => {
    if (!ativo || g.data === today()) return;
    let vivo = true;
    pedir('fim_dia', g.antigas.slice(-12).join(' | ') + reacoesTexto()).then((r) => {
      const frase = (r.texto || '').trim();
      if (!vivo || !frase) return;
      const novo = { data: today(), frase, antigas: [...g.antigas, frase].slice(-20) };
      localStorage.setItem(CHAVE, JSON.stringify(novo)); setG(novo);
    }).catch(() => {});
    return () => { vivo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ativo]);
  const outra = async () => {
    try { const r = await pedir('fim_dia', [...g.antigas].slice(-12).join(' | ') + reacoesTexto()); const frase = (r.texto || '').trim(); if (frase) { const novo = { data: today(), frase, antigas: [...g.antigas, frase].slice(-20) }; localStorage.setItem(CHAVE, JSON.stringify(novo)); setG(novo); } } catch { /* fica a atual */ }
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
        <Reacoes frase={frase} />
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
