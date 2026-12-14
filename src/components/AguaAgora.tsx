import { Ic } from './Ic';
import { useCuidados } from '../cuidados';
import { ehGarrafa, litros, recipiente, ritmoAgua } from '../agua';
import { toast } from './Toast';
import { useTx } from '../i18n';

// Lembrete visual de água direto na tela Agora, com desenho de garrafa/copo e quantidades claras em ml/L.
export function AguaAgora({ irCuidados }: { irCuidados: () => void }) {
  const { tx } = useTx();
  const { agua, meta, copo, beber, desbeber } = useCuidados();
  const r = recipiente(copo);
  const garrafa = ehGarrafa(copo);
  const total = Math.max(1, Math.ceil(meta / copo));
  const atual = Math.floor(agua / copo);
  const bebidoNela = agua - atual * copo;
  const resta = copo - bebidoNela;
  const nivel = Math.max(0, Math.min(1, resta / copo));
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

  // Opções claras de quantidade em ml (sem frações confusas)
  const opcoesGarrafa = (() => {
    const lista: { ml: number; label: string; fim: boolean }[] = [];
    const passoPequeno = Math.min(250, resta);
    if (passoPequeno > 0 && passoPequeno < resta) {
      lista.push({ ml: passoPequeno, label: `+${passoPequeno} ml`, fim: false });
    }
    const meio = Math.round(copo / 2);
    if (meio > passoPequeno && meio < resta) {
      lista.push({ ml: meio, label: `+${meio} ml`, fim: false });
    }
    if (resta > 0) {
      lista.push({
        ml: resta,
        label: resta >= 1000 ? `Terminei (${litros(resta)})` : `Terminei (${resta} ml)`,
        fim: true,
      });
    }
    return lista;
  })();

  return (
    <section className="card agua-agora" aria-label={tx.agua}>
      <div className="agua-agora-corpo">
        <button type="button" className="agua-agora-garrafa-btn" onClick={irCuidados} title="Abrir detalhes de água e cuidados">
          <svg className="agua-agora-svg" viewBox="0 0 60 120" role="img" aria-label={`${r.nome} com ${resta} ml`}>
            <defs>
              <clipPath id="agua-agora-clip">
                {garrafa ? (
                  <path d="M22 4h16v14c0 4 12 8 12 20v72a6 6 0 0 1-6 6H16a6 6 0 0 1-6-6V38c0-12 12-16 12-20z" />
                ) : (
                  <path d="M12 16h36l-4 94a6 6 0 0 1-6 6H22a6 6 0 0 1-6-6z" />
                )}
              </clipPath>
            </defs>
            <g clipPath="url(#agua-agora-clip)">
              <rect x="0" y="0" width="60" height="120" fill="var(--soft)" />
              <rect className="garrafa-agua" x="0" y={120 - nivel * 112} width="60" height="120" fill="#6BAED6" />
            </g>
            {garrafa ? (
              <path d="M22 4h16v14c0 4 12 8 12 20v72a6 6 0 0 1-6 6H16a6 6 0 0 1-6-6V38c0-12 12-16 12-20z" fill="none" stroke="var(--line)" strokeWidth="2.5" />
            ) : (
              <path d="M12 16h36l-4 94a6 6 0 0 1-6 6H22a6 6 0 0 1-6-6z" fill="none" stroke="var(--line)" strokeWidth="2.5" />
            )}
          </svg>
        </button>

        <div className="agua-agora-info">
          <div className="agua-agora-topo">
            <button type="button" className="agua-agora-titulo" onClick={irCuidados}>
              <Ic e="💧" />
              <b>{tx.agua}</b>
              <span className="agua-agora-qtd">{litros(agua)} de {litros(meta)}</span>
            </button>
            <span className="agua-agora-pct">{pct}%</span>
          </div>

          <div className="dia-destaque-barra agua-agora-barra" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Progresso de água">
            <i style={{ width: `${pct}%` }} />
          </div>

          <div className="small muted">
            {metaBatida ? (
              <span className="ok"><b>{tx.metaBatida}</b></span>
            ) : (
              <>
                {garrafa ? `${r.nome} ${Math.min(atual + 1, total)} de ${total} · ainda tem ${resta} ml · ` : `Copo de ${copo} ml · `}
                <span className={ritmo.noRitmo ? 'ok' : ''}>
                  {ritmo.noRitmo ? 'no ritmo certo' : `ideal até agora: ${litros(ritmo.esperado)}`}
                </span>
              </>
            )}
          </div>

          <div className="agua-agora-acoes">
            {garrafa ? (
              opcoesGarrafa.map((o) => (
                <button key={o.label} type="button" className="btn agua-agora-btn" onClick={() => registrar(o.ml, o.fim)}>
                  {o.label}
                </button>
              ))
            ) : (
              <>
                <button type="button" className="btn agua-agora-btn" onClick={() => registrar(copo, true)}>+1 copo ({copo} ml)</button>
                <button type="button" className="btn agua-agora-btn" onClick={() => registrar(Math.round(copo / 2), false)}>+{Math.round(copo / 2)} ml</button>
              </>
            )}
            {agua > 0 && <button type="button" className="btn link" onClick={desbeber}>{tx.desfazer}</button>}
          </div>
        </div>
      </div>
    </section>
  );
}
