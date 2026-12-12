import { useEffect, useState } from 'react';
import { fechar, useTrabalhos, type Trabalho } from '../iaTrabalho';
import { Organizar, useRevisao } from './Organizar';

// Caixinha no canto: "IA trabalhando" com animação e a etapa do momento. Não trava nada.
export function CentralIA() {
  const ts = useTrabalhos();
  const rev = useRevisao();
  return (
    <>
      {ts.length > 0 && (
        <div className="central-ia" aria-live="polite">
          {ts.map((t) => <Cartao key={t.id} t={t} />)}
        </div>
      )}
      {rev.atual && <Organizar key={rev.atual.transcricao + rev.atual.itens.length} resultado={rev.atual} onClose={rev.fechar} />}
    </>
  );
}

function Cartao({ t }: { t: Trabalho }) {
  const [i, setI] = useState(0);
  useEffect(() => {
    if (t.estado !== 'trabalhando') return;
    const x = setInterval(() => setI((n) => n + 1), 2600);
    return () => clearInterval(x);
  }, [t.estado]);
  const etapa = t.etapas[Math.min(i, t.etapas.length - 1)] || 'Trabalhando…';
  return (
    <div className={`ia-trabalho ${t.estado}`} role="status">
      <div className="ia-trabalho-icone" aria-hidden="true">
        {t.estado === 'trabalhando' ? <span className="ia-orbita"><span /><span /><span /></span> : t.estado === 'pronto' ? '✓' : '!'}
      </div>
      <div className="ia-trabalho-texto">
        <strong>{t.estado === 'trabalhando' ? `✦ ${t.titulo}` : t.estado === 'pronto' ? (t.resumo || 'Pronto!') : 'A IA não conseguiu agora'}</strong>
        {t.estado === 'trabalhando' && <span key={etapa} className="ia-etapa">{etapa}</span>}
        {t.estado === 'erro' && <span className="small">{t.erro}</span>}
        {t.estado === 'trabalhando' && <span className="ia-barra" aria-hidden="true"><span /></span>}
      </div>
      <div className="ia-trabalho-acoes">
        {(t.acoes || []).map((a) => <button key={a.nome} type="button" className={`btn pequeno ${a.principal ? 'primary' : 'ghost'}`} onClick={() => { a.fn(); }}>{a.nome}</button>)}
        {t.estado !== 'trabalhando' && <button type="button" className="ia-fechar" aria-label="Fechar aviso" onClick={() => fechar(t.id)}>×</button>}
      </div>
    </div>
  );
}
