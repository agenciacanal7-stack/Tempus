import { useEffect, useState } from 'react';
import { Ic } from './Ic';
import { useCuidados } from '../cuidados';
import { ehGarrafa, litros, recipiente, ritmoAgua } from '../agua';
import { toast } from './Toast';
import { today } from '../dates';
import { useTx } from '../i18n';
import { lerItemConta, salvarItemConta } from '../storageConta';

const PASSOS_ML = [100, 200, 300, 400, 500] as const;

function chaveEnchida() {
  return `tempus.agua.enchida.${today()}`;
}

// Garrafinha interativa na lateral do Agora:
// vai esvaziando conforme os ml clicados e pede para encher novamente quando zera.
export function AguaAgora({ irCuidados }: { irCuidados: () => void }) {
  const { tx } = useTx();
  const { agua, meta, copo, beber, desbeber } = useCuidados();
  const [enchidaCount, setEnchidaCount] = useState<number>(() => Number(lerItemConta(chaveEnchida()) || '0'));
  useEffect(() => {
    const onConta = () => setEnchidaCount(Number(lerItemConta(chaveEnchida()) || '0'));
    window.addEventListener('tempus-conta-mudou', onConta);
    return () => window.removeEventListener('tempus-conta-mudou', onConta);
  }, []);

  const r = recipiente(copo);
  const garrafa = ehGarrafa(copo);
  const totalGarrafas = Math.max(1, Math.ceil(meta / copo));
  const completas = Math.floor(agua / copo);
  const esperandoEncher = garrafa && agua > 0 && agua % copo === 0 && enchidaCount < completas;

  const bebidoNela = esperandoEncher ? copo : agua - completas * copo;
  const resta = esperandoEncher ? 0 : copo - bebidoNela;
  const nivel = Math.max(0, Math.min(1, resta / copo));
  const metaBatida = agua >= meta;
  const ritmo = ritmoAgua(meta, agua);
  const pct = Math.min(100, Math.round((agua / meta) * 100));

  // Altura útil da água dentro do corpo da garrafa no SVG (y=36 até y=144 -> 108px)
  const aguaY = 144 - nivel * 108;

  const registrar = async (ml: number) => {
    if (ml <= 0 || esperandoEncher) return;
    const vaiZerar = ml >= resta;
    await beber(ml);
    const depois = agua + ml;
    if (depois >= meta && agua < meta) {
      toast(`Meta de água batida: ${litros(depois)}!`);
    } else if (vaiZerar && garrafa) {
      toast('Garrafa vazia! Encha novamente para continuar.');
    } else {
      toast(`+${ml} ml de água registrados.`);
    }
  };

  const encherNovamente = () => {
    salvarItemConta(chaveEnchida(), String(completas));
    setEnchidaCount(completas);
    toast(`Garrafa cheia novamente (${r.nome})!`);
  };

  const desfazerUltimo = async () => {
    await desbeber();
    const novoCompletas = Math.floor(Math.max(0, agua - 100) / copo);
    if (enchidaCount > novoCompletas) {
      salvarItemConta(chaveEnchida(), String(novoCompletas));
      setEnchidaCount(novoCompletas);
    }
  };

  // Marcações de medição na garrafa (3 níveis proporcionais ao tamanho)
  const marcas = [0.75, 0.5, 0.25].map((f) => ({
    y: 144 - f * 108,
    txt: copo >= 1000 && f * copo >= 1000 ? `${((f * copo) / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 2 })}L` : `${Math.round(f * copo)}`,
  }));

  const opcoes = garrafa
    ? PASSOS_ML.filter((m) => m <= resta)
    : [copo, Math.round(copo / 2)].filter((m, i, arr) => m > 0 && arr.indexOf(m) === i);

  return (
    <aside className="card agua-agora" aria-label={tx.agua}>
      <div className="agua-agora-topo">
        <button type="button" className="agua-agora-titulo" onClick={irCuidados} title="Abrir detalhes de água">
          <Ic e="💧" />
          <b>{tx.agua}</b>
        </button>
        <span className="agua-agora-qtd">{litros(agua)} / {litros(meta)}</span>
      </div>

      <div className="agua-agora-palco">
        <button type="button" className="agua-agora-garrafa-btn" onClick={irCuidados} title={`${r.nome} · ${resta} ml restantes`}>
          <svg className="agua-agora-svg" viewBox="0 0 92 160" role="img" aria-label={`${r.nome} com ${resta} ml restantes`}>
            <defs>
              <linearGradient id="agua-grad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#74C0FC" />
                <stop offset="100%" stopColor="#339AF0" />
              </linearGradient>
              <linearGradient id="vidro-brilho" x1="0" y1="0" x2="1" y2="0">
                <stop offset="0%" stopColor="rgba(255,255,255,0.42)" />
                <stop offset="35%" stopColor="rgba(255,255,255,0.08)" />
                <stop offset="100%" stopColor="rgba(255,255,255,0.18)" />
              </linearGradient>
              <clipPath id="agua-garrafa-clip">
                {garrafa ? (
                  <path d="M35 20h22v10c0 5 15 10 15 22v82a10 10 0 0 1-10 10H30a10 10 0 0 1-10-10V52c0-12 15-17 15-22z" />
                ) : (
                  <path d="M22 28h48l-6 106a10 10 0 0 1-10 10H38a10 10 0 0 1-10-10z" />
                )}
              </clipPath>
            </defs>

            {/* Tampa da garrafa */}
            {garrafa && (
              <>
                <rect x="33" y="7" width="26" height="11" rx="4" fill="#4A90C2" />
                <rect x="37" y="4" width="18" height="4" rx="2" fill="#3A7CA8" />
              </>
            )}

            {/* Fundo interno */}
            <g clipPath="url(#agua-garrafa-clip)">
              <rect x="16" y="20" width="60" height="128" fill="var(--soft)" />
              {nivel > 0 && (
                <g className="agua-nivel-grupo" style={{ transform: `translateY(${aguaY}px)` }}>
                  <path
                    className="agua-onda"
                    d="M16 0 Q 29 -4, 42 0 T 68 0 T 92 0 L 92 130 L 16 130 Z"
                    fill="url(#agua-grad)"
                  />
                </g>
              )}
              <rect x="24" y="24" width="10" height="116" rx="5" fill="url(#vidro-brilho)" />
            </g>

            {/* Contorno */}
            {garrafa ? (
              <path
                d="M35 20h22v10c0 5 15 10 15 22v82a10 10 0 0 1-10 10H30a10 10 0 0 1-10-10V52c0-12 15-17 15-22z"
                fill="none"
                stroke="var(--line)"
                strokeWidth="2.5"
              />
            ) : (
              <path
                d="M22 28h48l-6 106a10 10 0 0 1-10 10H38a10 10 0 0 1-10-10z"
                fill="none"
                stroke="var(--line)"
                strokeWidth="2.5"
              />
            )}

            {/* Escala em ml na lateral */}
            {garrafa && marcas.map((m, i) => (
              <g key={i}>
                <line x1="62" y1={m.y} x2="69" y2={m.y} stroke="var(--muted)" strokeWidth="1.2" opacity="0.55" />
                <text x="74" y={m.y + 3} fontSize="8" fontWeight="700" fill="var(--muted)">{m.txt}</text>
              </g>
            ))}
          </svg>
        </button>

        <div className="agua-agora-resumo">
          <strong className="agua-agora-resta">
            {esperandoEncher ? '0 ml' : resta >= 1000 ? litros(resta) : `${resta} ml`}
          </strong>
          <span className="small muted">
            {esperandoEncher ? 'garrafa vazia' : `na ${garrafa ? 'garrafa' : 'xícara'} (${pct}% da meta)`}
          </span>
          <div className="dia-destaque-barra agua-agora-barra" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
            <i style={{ width: `${pct}%` }} />
          </div>
          {!esperandoEncher && (
            <span className={`small ${metaBatida || ritmo.noRitmo ? 'ok' : 'muted'}`}>
              {metaBatida
                ? tx.metaBatida
                : `${garrafa ? `Garrafa ${Math.min(completas + 1, totalGarrafas)} de ${totalGarrafas}` : 'Copo'} · ${ritmo.noRitmo ? 'no ritmo' : `meta agora: ${litros(ritmo.esperado)}`}`}
            </span>
          )}
        </div>
      </div>

      {esperandoEncher ? (
        <div className="agua-agora-encher">
          <div className="small muted">
            {metaBatida
              ? 'Meta do dia cumprida! Se quiser beber mais, encha sua garrafa.'
              : `Encha sua garrafa novamente para seguir rumo aos ${litros(meta)}.`}
          </div>
          <button type="button" className="btn agua-agora-encher-btn" onClick={encherNovamente}>
            <Ic e="💧" /> Enchi minha garrafa ({r.nome})
          </button>
        </div>
      ) : (
        <div className="agua-agora-grade">
          {opcoes.map((ml) => (
            <button key={ml} type="button" className="btn agua-agora-btn" onClick={() => registrar(ml)}>
              -{ml} ml
            </button>
          ))}
          {garrafa && resta > 0 && !PASSOS_ML.includes(resta as 100 | 200 | 300 | 400 | 500) && (
            <button type="button" className="btn agua-agora-btn agua-agora-btn-fim" onClick={() => registrar(resta)}>
              Zerar ({resta >= 1000 ? litros(resta) : `${resta} ml`})
            </button>
          )}
        </div>
      )}

      {agua > 0 && (
        <button type="button" className="btn link agua-agora-desfazer" onClick={desfazerUltimo}>
          {tx.desfazer} último registro
        </button>
      )}
    </aside>
  );
}
