import { Ic } from './Ic';
import { useCuidados } from '../cuidados';
import { ehGarrafa, litros, recipiente, ritmoAgua } from '../agua';
import { toast } from './Toast';
import { useTx } from '../i18n';

const NIVEIS = [[0.75, '¾'], [0.5, 'Metade'], [0.25, '¼'], [0, 'Acabou']] as const;

// Lembrete rápido e marcação de água direto na tela Agora.
export function AguaAgora({ irCuidados }: { irCuidados: () => void }) {
  const { tx } = useTx();
  const { agua, meta, copo, beber, desbeber } = useCuidados();
  const r = recipiente(copo);
  const garrafa = ehGarrafa(copo);
  const total = Math.max(1, Math.ceil(meta / copo));
  const atual = Math.floor(agua / copo);
  const bebidoNela = agua - atual * copo;
  const resta = copo - bebidoNela;
  const nivel = resta / copo;
  const metaBatida = agua >= meta;
  const ritmo = ritmoAgua(meta, agua);
  const pct = Math.min(100, Math.round((agua / meta) * 100));

  const registrar = async (ml: number, fimGarrafa: boolean) => {
    if (ml <= 0) return;
    await beber(ml);
    const depois = agua + ml;
    toast(
      depois >= meta && agua < meta
        ? `Meta de água batida: ${litros(depois)}!`
        : fimGarrafa && garrafa
          ? `+${ml} ml. ${atual + 2 <= total ? `Pode encher a ${atual + 2}ª garrafa.` : 'Última garrafa do dia!'}`
          : `+${ml} ml de água registrados.`,
    );
  };

  return (
    <section className="card agua-agora" aria-label={tx.agua}>
      <div className="agua-agora-topo">
        <button type="button" className="agua-agora-titulo" onClick={irCuidados} title="Abrir detalhes de água e cuidados">
          <Ic e="💧" />
          <b>{tx.agua}</b>
          <span className="agua-agora-qtd">{litros(agua)} / {litros(meta)}</span>
        </button>
        <span className={`small ${metaBatida || ritmo.noRitmo ? 'ok' : 'muted'}`}>
          {metaBatida
            ? tx.metaBatida
            : ritmo.noRitmo
              ? `No ritmo · ${r.nome}`
              : `Hora de beber · ideal agora: ${litros(ritmo.esperado)}`}
        </span>
      </div>
      <div className="dia-destaque-barra agua-agora-barra" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Progresso de água">
        <i style={{ width: `${pct}%` }} />
      </div>
      <div className="agua-agora-acoes">
        {garrafa ? (
          <>
            <span className="small muted">Na garrafa agora:</span>
            {NIVEIS.filter(([f]) => f < nivel - 0.01).map(([f, nome]) => (
              <button key={nome} type="button" className="btn agua-agora-btn" onClick={() => registrar(Math.round(resta - f * copo), f === 0)}>
                {nome}
              </button>
            ))}
          </>
        ) : (
          <>
            <button type="button" className="btn agua-agora-btn" onClick={() => registrar(copo, true)}>+ 1 copo ({copo} ml)</button>
            <button type="button" className="btn agua-agora-btn" onClick={() => registrar(Math.round(copo / 2), false)}>+ Meio copo</button>
          </>
        )}
        {agua > 0 && <button type="button" className="btn link" onClick={desbeber}>Desfazer</button>}
      </div>
    </section>
  );
}
