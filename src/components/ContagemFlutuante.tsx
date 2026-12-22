import { useEffect, useState } from 'react';
import { useTempus } from '../store';
import { useAlertas, destaque, relogio } from '../alertas';
import { lerItemConta, salvarItemConta } from '../storageConta';

// Caixinha flutuante de contagem regressiva dentro do app (Web, iPhone/Mobile e Desktop).
// Pode ser minimizada ou fechada sem interromper a contagem.
export function ContagemFlutuante({
  esconder,
  onAbrirFoco,
}: {
  esconder?: boolean;
  onAbrirFoco: () => void;
}) {
  const { tasks, session } = useTempus();
  const alertas = useAlertas();
  const [agora, setAgora] = useState(Date.now());
  const [minimizada, setMinimizada] = useState(false);
  const [fechadaChave, setFechadaChave] = useState<string>(() => lerItemConta('tempus.flutuante.fechada') || '');

  useEffect(() => {
    const id = setInterval(() => setAgora(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  if (esconder || !session) return null;
  const c = destaque(tasks, alertas, agora);
  if (!c || fechadaChave === c.chave) return null;

  const min = c.falta / 60000;
  const nivel = c.foco ? 'calmo' : c.falta <= 0 ? 'agora' : min <= 10 ? 'urgente' : min <= 30 ? 'perto' : 'calmo';
  const duracao = Math.max(1, c.fim - c.inicio);
  const pct = Math.min(100, Math.max(0, ((agora - c.inicio) / duracao) * 100));
  const textoRelogio = c.falta > 0 ? relogio(c.falta) : c.foco ? 'Tempo!' : 'Agora!';

  const fechar = () => {
    salvarItemConta('tempus.flutuante.fechada', c.chave);
    setFechadaChave(c.chave);
  };

  if (minimizada) {
    return (
      <div className={`contagem-flutuante minimizada ${nivel}`} role="status" aria-live="off">
        <button
          type="button"
          className="cf-expandir-area"
          onClick={() => setMinimizada(false)}
          title="Expandir contagem"
          aria-label="Expandir contagem"
        >
          <span className="mini-ponto" aria-hidden="true" />
          <span className="cf-relogio-mini">{textoRelogio}</span>
        </button>
        <button
          type="button"
          className="mini-fechar"
          aria-label="Fechar contagem flutuante"
          title="Fechar (a contagem continua no app)"
          onClick={fechar}
        >
          ✕
        </button>
      </div>
    );
  }

  return (
    <div className={`contagem-flutuante ${nivel}`} role="status" aria-live="off">
      <div className="mini-linha">
        <span className="mini-ponto" aria-hidden="true" />
        <button
          type="button"
          className="cf-titulo-btn"
          onClick={onAbrirFoco}
          title="Abrir modo foco"
        >
          {c.titulo}{c.hora ? ` · ${c.foco ? 'até ' : ''}${c.hora}` : ''}
        </button>
        <span className="mini-acoes">
          <button
            type="button"
            className="mini-fechar"
            aria-label="Minimizar contagem"
            title="Minimizar (a contagem continua ativa)"
            onClick={() => setMinimizada(true)}
          >
            —
          </button>
          <button
            type="button"
            className="mini-fechar"
            aria-label="Fechar contagem flutuante"
            title="Fechar (a contagem continua no app)"
            onClick={fechar}
          >
            ✕
          </button>
        </span>
      </div>
      <button type="button" className="cf-relogio-btn" onClick={onAbrirFoco} title="Abrir modo foco">
        {textoRelogio}
      </button>
      <span className="contagem-barra mini-barra-progresso"><span style={{ width: `${pct}%` }} /></span>
    </div>
  );
}
