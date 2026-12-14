import { Ic } from './Ic';
import { useState } from 'react';
import { falar, useAssistente, useAudio } from '../ia';
import { trabalhar } from '../iaTrabalho';
import { reacoesTexto } from './FimDoDia';
import { today } from '../dates';

// Áudio motivacional de ~30-40 s em 3 momentos do dia. A IA escreve um texto novo a cada vez.
const CHAVE = 'tempus.audiododia';
type Momento = 'manha' | 'tarde' | 'noite';
type Guard = { manha: string[]; tarde: string[]; noite: string[]; dia?: string; ouvidos?: Momento[] };
const ler = (): Guard => {
  try {
    const raw = JSON.parse(localStorage.getItem(CHAVE) || '{}');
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
  tarde: { icone: '☀️', titulo: 'Metade do dia', texto: '30 a 40 segundos sobre o que já foi e o próximo passo.', acao: 'audio_meio_dia' },
  noite: { icone: '🌙', titulo: 'Fechar o dia', texto: '30 a 40 segundos para agradecer e descansar.', acao: 'audio_noite' },
};

export function AudioDoDia({ fimDoDia }: { fimDoDia: boolean }) {
  const pedir = useAssistente();
  const audio = useAudio();
  const [ocupado, setOcupado] = useState(false);
  const [ouviuAgora, setOuviuAgora] = useState(0);
  const agora = new Date();
  const min = agora.getHours() * 60 + agora.getMinutes();
  const gAtual = ler();
  const jaOuviuManha = (gAtual.ouvidos || []).includes('manha') || ouviuAgora > 0 && min <= 12 * 60;

  let qual: Momento;
  if (fimDoDia || min > 18 * 60) qual = 'noite';
  else if (min > 12 * 60 || jaOuviuManha) qual = 'tarde';
  else qual = 'manha';

  const info = INFO[qual];
  const tocando = audio?.titulo === info.titulo;
  const ouvir = () => {
    if (ocupado) return;
    setOcupado(true);
    const g = ler();
    trabalhar('IA preparando o seu áudio', ['Olhando o seu dia…', 'Escrevendo um texto novo…', 'Preparando a voz…'],
      async () => { const r = await pedir(info.acao, g[qual].slice(-6).map((x) => x.slice(0, 160)).join(' | ') + reacoesTexto()); return r.texto; },
      (texto) => {
        const n = ler();
        n[qual] = [...n[qual], texto].slice(-12);
        n.ouvidos = Array.from(new Set([...(n.ouvidos || []), qual]));
        localStorage.setItem(CHAVE, JSON.stringify(n));
        falar(texto, info.titulo);
        setOcupado(false);
        setOuviuAgora((x) => x + 1);
        return { resumo: 'Texto novo pronto. Tocando no player do canto.' };
      },
      { sumirEm: 3000, aoErrar: () => { setOcupado(false); return {}; } }).catch(() => setOcupado(false));
  };
  return (
    <button type="button" className={`audio-dia ${qual}`} onClick={ouvir} disabled={ocupado || tocando}>
      <span className="audio-dia-play" aria-hidden="true">{tocando ? '♪' : '▶'}</span>
      <span className="col" style={{ gap: 2, textAlign: 'left' }}>
        <b><Ic e={info.icone} cor="currentColor" /> {info.titulo}</b>
        <small>{ocupado ? 'A IA está escrevendo um texto novo' : tocando ? 'Tocando no player do canto' : info.texto}</small>
      </span>
    </button>
  );
}
