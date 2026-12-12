import { Ic } from './Ic';
import { useState } from 'react';
import { falar, useAssistente, useAudio } from '../ia';
import { trabalhar } from '../iaTrabalho';
import { reacoesTexto } from './FimDoDia';

// Áudio motivacional de ~40 s para começar e para fechar o dia. A IA escreve um texto novo a cada vez.
const CHAVE = 'tempus.audiododia';
type Guard = Record<'manha' | 'noite', string[]>;
const ler = (): Guard => { try { return { manha: [], noite: [], ...JSON.parse(localStorage.getItem(CHAVE) || '{}') }; } catch { return { manha: [], noite: [] }; } };

export function AudioDoDia({ fimDoDia }: { fimDoDia: boolean }) {
  const pedir = useAssistente();
  const audio = useAudio();
  const [ocupado, setOcupado] = useState(false);
  const h = new Date().getHours();
  const qual: 'manha' | 'noite' = fimDoDia || h >= 18 ? 'noite' : 'manha';
  const info = qual === 'manha'
    ? { icone: '🌅', titulo: 'Começar o dia', texto: 'Uns 40 segundos de energia para abrir o dia.' }
    : { icone: '🌙', titulo: 'Fechar o dia', texto: 'Uns 40 segundos para agradecer e descansar.' };
  const tocando = audio?.titulo === info.titulo;
  const ouvir = () => {
    if (ocupado) return;
    setOcupado(true);
    const g = ler();
    trabalhar('IA preparando o seu áudio', ['Olhando o seu dia…', 'Escrevendo um texto novo…', 'Preparando a voz…'],
      async () => { const r = await pedir(qual === 'manha' ? 'audio_manha' : 'audio_noite', g[qual].slice(-6).map((x) => x.slice(0, 160)).join(' | ') + reacoesTexto()); return r.texto; },
      (texto) => { const n = ler(); n[qual] = [...n[qual], texto].slice(-12); localStorage.setItem(CHAVE, JSON.stringify(n)); falar(texto, info.titulo); setOcupado(false); return { resumo: 'Texto novo pronto. Tocando no player do canto.' }; },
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
