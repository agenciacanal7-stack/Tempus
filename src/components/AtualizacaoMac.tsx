// Aviso "Atualização disponível" no app de Mac: um clique baixa a versão nova da nuvem,
// instala por cima e reinicia o Tempus.
import { useEffect, useState } from 'react';
import { isDesktop, checarAtualizacao, instalarAtualizacao, ouvirDesktop, type InfoAtualizacao } from '../desktop';
import { toast } from './Toast';

export function AtualizacaoMac() {
  const [info, setInfo] = useState<InfoAtualizacao | null>(null);
  const [pct, setPct] = useState<number | null>(null);
  const [baixando, setBaixando] = useState(false);

  useEffect(() => {
    if (!isDesktop()) return;
    checarAtualizacao().then((i) => i && setInfo(i));
    const a = ouvirDesktop<InfoAtualizacao>('atualizacao', (i) => { setInfo(i); if (!i.instalando) { setBaixando(false); setPct(null); } });
    const b = ouvirDesktop<number>('atualizacao-progresso', (p) => setPct(p));
    return () => { a(); b(); };
  }, []);

  if (!info?.nova) return null;
  const ocupado = baixando || info.instalando;
  const texto = !ocupado ? 'Atualização disponível' : pct === null ? 'Baixando atualização…' : pct >= 100 ? 'Instalando e reiniciando…' : `Baixando atualização… ${pct}%`;

  return (
    <button
      type="button"
      className="atualizacao-mac"
      disabled={ocupado}
      title={`Você está na ${info.atual}. Clique para instalar a ${info.nova}; o Tempus reinicia sozinho.`}
      onClick={() => {
        setBaixando(true);
        instalarAtualizacao().catch((e) => { setBaixando(false); setPct(null); toast(`Não deu para atualizar agora: ${String(e)}`); });
      }}
    >
      <span className="atualizacao-ponto" aria-hidden />
      <span><strong>{texto}</strong>{!ocupado && <span className="atualizacao-sub">Versão {info.nova} · clique para atualizar</span>}</span>
    </button>
  );
}
