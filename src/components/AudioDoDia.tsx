import { Ic } from './Ic';
import { useEffect, useState } from 'react';
import { falar, falarRoteiroPublico, useAssistente, useAudio } from '../ia';
import { trabalhar } from '../iaTrabalho';
import { reacoesTexto } from './FimDoDia';
import { today } from '../dates';
import {
  lerItemConta,
  obterGeracaoStorageConta,
  obterUidStorageConta,
  salvarItemConta,
} from '../storageConta';

// Áudio motivacional de ~30-40 s em 3 momentos do dia, isolado por conta e geração (A1).
const CHAVE = 'tempus.audiododia';
type Momento = 'manha' | 'tarde' | 'noite';
type Guard = { manha: string[]; tarde: string[]; noite: string[]; dia?: string; ouvidos?: Momento[] };
const ler = (uid?: string | null): Guard => {
  try {
    const raw = JSON.parse(lerItemConta(CHAVE, uid) || '{}');
    const hj = today();
    return {
      manha: [], tarde: [], noite: [],
      ...raw,
      dia: hj,
      ouvidos: raw.dia === hj && Array.isArray(raw.ouvidos) ? raw.ouvidos : [],
    };
  } catch {
    return { manha: [], tarde: [], noite: [], dia: today(), ouvidos: [] };
  }
};

const INFO: Record<Momento, { icone: string; titulo: string; texto: string; acao: 'audio_manha' | 'audio_meio_dia' | 'audio_noite' }> = {
  manha: { icone: '🌅', titulo: 'Começar o dia', texto: '30 a 40 segundos de energia para abrir o dia.', acao: 'audio_manha' },
  tarde: { icone: '☀️', titulo: 'Metade do dia', texto: 'Uma pausa de motivação para seguir o dia.', acao: 'audio_meio_dia' },
  noite: { icone: '🌙', titulo: 'Fechar o dia', texto: '30 a 40 segundos para agradecer e descansar.', acao: 'audio_noite' },
};

export function AudioDoDia({ fimDoDia }: { fimDoDia: boolean }) {
  const pedir = useAssistente();
  const audio = useAudio();
  const [ocupado, setOcupado] = useState(false);
  const [ouviuAgora, setOuviuAgora] = useState(0);
  const [resumoLocal, setResumoLocal] = useState<{ titulo: string; texto: string; vozPublica?: boolean } | null>(null);

  useEffect(() => {
    const onConta = () => {
      setOcupado(false);
      setOuviuAgora(0);
      setResumoLocal(null);
    };
    window.addEventListener('tempus-conta-mudou', onConta);
    return () => window.removeEventListener('tempus-conta-mudou', onConta);
  }, []);

  const agora = new Date();
  const min = agora.getHours() * 60 + agora.getMinutes();
  const gAtual = ler();
  const jaOuviuManha = (gAtual.ouvidos || []).includes('manha') || ouviuAgora > 0 && min <= 12 * 60;

  let qual: Momento;
  if (fimDoDia || min > 18 * 60) qual = 'noite';
  else if (min > 12 * 60 || jaOuviuManha) qual = 'tarde';
  else qual = 'manha';

  const info = INFO[qual];
  const tocando = audio?.estado !== 'fim' && (audio?.titulo === info.titulo || audio?.titulo === `${info.titulo} · Motivação`);
  const ouvir = () => {
    if (ocupado) return;
    const uid = obterUidStorageConta();
    const geracao = obterGeracaoStorageConta();
    if (!uid) return;
    setOcupado(true);
    setResumoLocal(null);
    const g = ler(uid);
    trabalhar('Preparando seu resumo', ['Olhando o seu dia…', 'Preparando o resumo…'],
      () => pedir(info.acao, g[qual].slice(-6).map((x) => x.slice(0, 160)).join(' | ') + reacoesTexto()),
      async (resposta) => {
        if (obterUidStorageConta() !== uid || obterGeracaoStorageConta() !== geracao) {
          setOcupado(false);
          return {};
        }
        const texto = resposta.texto;
        if (resposta.origem === 'local') {
          setResumoLocal({ titulo: 'Seu resumo do dia', texto, vozPublica: resposta.vozPublica });
        }
        const sucesso = resposta.origem === 'local'
          ? resposta.vozPublica === true && await falarRoteiroPublico(qual, `${info.titulo} · Motivação`)
          : await falar(texto, info.titulo);
        if (obterUidStorageConta() !== uid || obterGeracaoStorageConta() !== geracao) return {};
        setOcupado(false);
        if (!sucesso) return { resumo: resposta.origem === 'local' ? 'Seu resumo está pronto. Áudio indisponível.' : 'Áudio indisponível. Tente novamente.' };
        const n = ler(uid);
        if (resposta.origem !== 'local') n[qual] = [...n[qual], texto].slice(-12);
        n.ouvidos = Array.from(new Set([...(n.ouvidos || []), qual]));
        salvarItemConta(CHAVE, JSON.stringify(n), uid);
        setOuviuAgora((x) => x + 1);
        return { resumo: 'Áudio natural pronto no player.' };
      },
      { sumirEm: 3000, aoErrar: () => { setOcupado(false); return {}; } }).catch(() => setOcupado(false));
  };
  return (
    <>
    <button type="button" className={`audio-dia ${qual}`} onClick={ouvir} disabled={ocupado || tocando}>
      <span className="audio-dia-play" aria-hidden="true">{tocando ? '♪' : '▶'}</span>
      <span className="col" style={{ gap: 2, textAlign: 'left' }}>
        <b><Ic e={info.icone} cor="currentColor" /> {info.titulo}</b>
        <small>{ocupado ? 'Preparando seu resumo' : tocando ? 'Tocando no player do canto' : info.texto}</small>
      </span>
    </button>
    {resumoLocal && <div className="card col" role="status" style={{ gap: 8 }}>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <strong>{resumoLocal.titulo}</strong>
        <button type="button" className="btn ghost" onClick={() => setResumoLocal(null)} aria-label="Fechar resumo">Fechar</button>
      </div>
      <div className="small muted">Resumo pessoal — seus dados ficam no app.</div>
      <div>{resumoLocal.texto}</div>
      {resumoLocal.vozPublica ? <div className="small muted">O áudio da IA é uma mensagem motivacional geral, separada do seu resumo pessoal.</div> : <div className="small muted">A voz natural está indisponível neste momento.</div>}
    </div>}
    </>
  );
}
