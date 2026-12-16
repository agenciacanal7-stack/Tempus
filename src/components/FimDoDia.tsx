import { Ic, corDe } from './Ic';
import { useEffect, useState } from 'react';
import { useAssistente } from '../ia';
import { useTempus, doneToday } from '../store';
import { MascoteSVG, useMascote } from './Mascote';
import { today } from '../dates';
import { supabase } from '../supabase';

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
const RESPOSTAS: Record<string, string[]> = {
  '🙏': ['Amém! Recebi. Vou trazer mais fé nas próximas mensagens.', 'Amém. Guardei isso no coração do Dito.', 'Recebido com fé. Deus no comando do seu caminho.'],
  '❤️': ['Que bom que tocou você. Guardei isso.', 'Recebi seu carinho. Vou lembrar do que te faz bem.', 'Anotado: isso fez bem para você.'],
  '😢': ['Recebi. Sinto muito pelo peso de hoje. Amanhã venho com mais carinho.', 'Entendi, o dia foi difícil. Vou pegar mais leve com você.', 'Recebi. Você não está sozinho(a) nessa. Respira, amanhã é novo.'],
  '🤩': ['Que alegria! Guardei essa energia boa.', 'Recebi! Vamos manter esse ritmo bonito.', 'Anotado: dia de vitória. Vou lembrar disso.'],
};
const salvarLocal = (lista: Reacao[]) => localStorage.setItem('tempus.reacoes', JSON.stringify(lista.slice(-60)));
// Salva no aparelho e na conta (tabela itens, tipo 'reacao'), para a IA ler em qualquer lugar.
export async function salvarReacao(frase: string, e: string) {
  const lista = lerReacoes().filter((x) => !(x.data === today() && x.frase === frase));
  if (e) lista.push({ data: today(), frase, e });
  salvarLocal(lista);
  if (!navigator.onLine) return;
  try {
    const { data: velhas } = await supabase.from('itens').select('id, dados').eq('tipo', 'reacao');
    for (const v of (velhas || []) as { id: string; dados: Reacao }[]) if (v.dados.data === today() && v.dados.frase === frase) await supabase.from('itens').delete().eq('id', v.id);
    if (e) { const { error } = await supabase.from('itens').insert({ tipo: 'reacao', dados: { data: today(), frase, e } }); if (error) throw error; }
  } catch { /* sincronizarReacoes reenvia do localStorage quando a internet voltar */ }
}
let sincronizado = false;
export async function sincronizarReacoes() {
  if (sincronizado || !navigator.onLine) return;
  sincronizado = true;
  try {
    const { data, error } = await supabase.from('itens').select('dados, created_at').eq('tipo', 'reacao').order('created_at');
    if (error) { sincronizado = false; return; }
    const conta = (data || []).map((x) => (x as { dados: Reacao }).dados);
    const chave = (x: Reacao) => `${x.data}|${x.frase}`;
    const soAqui = lerReacoes().filter((x) => !conta.some((y) => chave(y) === chave(x)));
    for (const x of soAqui) await supabase.from('itens').insert({ tipo: 'reacao', dados: x });
    salvarLocal([...conta, ...soAqui]);
  } catch {
    sincronizado = false;
  }
}
export const reacaoDe = (frase: string) => lerReacoes().find((x) => x.data === today() && x.frase === frase)?.e || '';
export function Reacoes({ frase, pequeno = false, onReagir }: { frase: string; pequeno?: boolean; onReagir?: (e: string) => void }) {
  const [minha, setMinha] = useState(() => reacaoDe(frase));
  const [mudando, setMudando] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState(false);
  useEffect(() => { setMinha(reacaoDe(frase)); setMudando(false); }, [frase]);
  const resposta = minha ? RESPOSTAS[minha][(frase.length + minha.length) % RESPOSTAS[minha].length] : '';
  if (minha && !mudando) return (
    <div className={`reacao-recebida ${pequeno ? 'pequeno' : ''}`} style={{ '--rc': corDe(minha) } as React.CSSProperties} role="status">
      <span className="reacao-recebida-e" aria-hidden="true"><Ic e={minha} size={20} /></span>
      <span className="grow">{erro ? 'Guardei neste aparelho. Vou tentar salvar na conta de novo depois.' : resposta}</span>
      <button type="button" className="btn link" onClick={() => setMudando(true)}>Mudar</button>
    </div>
  );
  return (
    <div className={`reacoes ${pequeno ? 'pequeno' : ''}`} role="group" aria-label="Como isso te tocou?">
      {REACOES.map((r) => <button key={r.e} type="button" disabled={salvando} className={minha === r.e ? 'on' : ''} style={{ '--rc': corDe(r.e) } as React.CSSProperties} aria-pressed={minha === r.e} title={r.nome} onClick={async () => {
        const n = minha === r.e ? '' : r.e; setSalvando(true); setErro(false);
        try { await salvarReacao(frase, n); } catch { setErro(true); }
        setMinha(n); setMudando(false); setSalvando(false); if (n) onReagir?.(n);
      }}><span aria-hidden="true"><Ic e={r.e} size={pequeno ? 19 : 21} /></span><small>{r.nome}</small></button>)}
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
      <div className="fim-dia-mascote">{mascote !== 'nenhum' ? <MascoteSVG id={mascote} size={compacto ? 56 : 84} /> : <Ic e="🌙" size={44} />}</div>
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
