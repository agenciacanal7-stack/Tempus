import { useEffect, useState } from 'react';
import { Ic } from './Ic';

export type ConfigFerramentaPlanoUI = {
  habilitada: boolean;
  visivel: boolean;
  quantidade: number | null;
  unidade: string;
  periodoRenovacao: 'diario' | 'semanal' | 'mensal' | 'anual' | 'vitalicio';
  ilimitado: boolean;
};

export type PlanoCatalogoUI = {
  codigo: string;
  familia: string;
  nome: string;
  modalidadeCobranca: string;
  duracaoDias: number | null;
  plataformas: string[];
  ferramentas: Record<string, ConfigFerramentaPlanoUI>;
  precoCentavos: number | null;
  moeda: string | null;
  ativo: boolean;
  ordem: number;
};

export type FerramentaResolvidaUI = {
  ferramenta: string;
  habilitada: boolean;
  visivel: boolean;
  quantidade: number | null;
  unidade: string;
  periodoRenovacao: 'diario' | 'semanal' | 'mensal' | 'anual' | 'vitalicio';
  periodoChave: string;
  ilimitado: boolean;
  consumo: number;
  saldoDisponivel: number | null;
  tetoTecnico: number;
  origemRegra: 'excecao_individual' | 'padrao_plano' | 'legado';
};

export type PlanoEfetivoContaUI = {
  userId: string;
  plano: {
    codigo: string;
    familia: string;
    nome: string;
    plataformas: string[];
    precoCentavos: number | null;
    moeda: string | null;
  };
  modalidadeCobranca: string;
  origem: string;
  status: string;
  cortesia: { ativa: boolean; permanente: boolean; motivo: string | null };
  vigencia: { inicio: string; fim: string | null; expirada: boolean; permanente: boolean };
  restricoesComerciaisAtivas: boolean;
  concedeAdmin: false;
  ferramentas: Record<string, FerramentaResolvidaUI>;
};

export type AuditoriaAdminUI = {
  id: string;
  acao: string;
  resultado: string;
  alvo_id: string | null;
  detalhes_codigo: string | null;
  created_at: string;
};

type Props = {
  planos: PlanoCatalogoUI[];
  usuarios: Array<{ id: string; email: string }>;
  assinaturasPorUserId: Record<string, PlanoEfetivoContaUI>;
  auditoriaRecente: AuditoriaAdminUI[];
  ocupado: boolean;
  postAdmin: (body: Record<string, unknown>) => Promise<unknown>;
  setAvisoTela: (msg: string) => void;
};

const PLATAFORMAS_TODAS = [
  { id: 'web', nome: 'Web' },
  { id: 'pwa', nome: 'PWA' },
  { id: 'desktop', nome: 'Desktop' },
  { id: 'ios', nome: 'iOS' },
  { id: 'android', nome: 'Android' },
] as const;

const FERRAMENTAS_LISTA = [
  { key: 'ia', nome: 'IA Coach e Assistente', contagemAtiva: true },
  { key: 'voz', nome: 'Voz da IA e Áudio', contagemAtiva: true },
  { key: 'ditado', nome: 'Ditado por Voz', contagemAtiva: true },
  { key: 'sonhos', nome: 'Mural de Sonhos', contagemAtiva: false },
  { key: 'cuidados', nome: 'Cuidados e Remédios', contagemAtiva: false },
  { key: 'foco', nome: 'Foco e Música', contagemAtiva: false },
  { key: 'arcade', nome: 'Arcade e XP', contagemAtiva: false },
  { key: 'integracoes', nome: 'Agenda e IAs Externas', contagemAtiva: false },
] as const;

type FerrEdit = {
  habilitada: boolean;
  visivel: boolean;
  ilimitado: boolean;
  quantidade: string;
  unidade: string;
  periodoRenovacao: 'diario' | 'semanal' | 'mensal' | 'anual' | 'vitalicio';
};

function ferramentasIniciaisPlano(): Record<string, FerrEdit> {
  const out: Record<string, FerrEdit> = {};
  for (const f of FERRAMENTAS_LISTA) {
    out[f.key] = {
      habilitada: true,
      visivel: true,
      ilimitado: !['ia', 'voz', 'ditado'].includes(f.key),
      quantidade: '',
      unidade: 'requisicoes',
      periodoRenovacao: 'diario',
    };
  }
  return out;
}

function formatarDataCurta(iso: string | null) {
  if (!iso) return 'Sem vencimento';
  try {
    return new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
  } catch {
    return iso;
  }
}

export function AdminAssinaturas({
  planos,
  usuarios,
  assinaturasPorUserId,
  auditoriaRecente,
  ocupado,
  postAdmin,
  setAvisoTela,
}: Props) {
  // Estado do editor de planos (cadastro ou edição)
  const [planoCodigo, setPlanoCodigo] = useState('');
  const [planoNome, setPlanoNome] = useState('');
  const [planoFamilia, setPlanoFamilia] = useState('complete');
  const [planoModalidade, setPlanoModalidade] = useState('mensal');
  const [planoDuracao, setPlanoDuracao] = useState('');
  const [planoOrdem, setPlanoOrdem] = useState('60');
  const [planoAtivo, setPlanoAtivo] = useState(true);
  const [planoPlats, setPlanoPlats] = useState<string[]>(['web', 'pwa', 'desktop', 'ios', 'android']);
  const [planoFerrs, setPlanoFerrs] = useState<Record<string, FerrEdit>>(ferramentasIniciaisPlano);
  const [mostrandoFormPlano, setMostrandoFormPlano] = useState(false);

  // Estado da gestão por conta
  const [contaSelId, setContaSelId] = useState<string>(() => usuarios[0]?.id || '');
  const [contaPlanoCod, setContaPlanoCod] = useState('teste_14_dias');
  const [contaTipo, setContaTipo] = useState<'plano' | 'cortesia_temporaria' | 'cortesia_permanente' | 'proprietario_app'>('plano');
  const [contaVigenciaFim, setContaVigenciaFim] = useState('');
  const [contaMotivo, setContaMotivo] = useState('');
  const [contaRestricoes, setContaRestricoes] = useState(false);

  // Estado local de edição de exceção individual por ferramenta da conta selecionada
  const [excEdits, setExcEdits] = useState<Record<string, FerrEdit>>({});

  useEffect(() => {
    if (!contaSelId && usuarios[0]?.id) {
      setContaSelId(usuarios[0].id);
    }
  }, [usuarios, contaSelId]);

  const contaAtual = contaSelId ? assinaturasPorUserId[contaSelId] : undefined;

  useEffect(() => {
    if (!contaAtual) return;
    setContaPlanoCod(contaAtual.plano.codigo);
    if (contaAtual.origem === 'proprietario_app') {
      setContaTipo('proprietario_app');
    } else if (contaAtual.cortesia.ativa) {
      setContaTipo(contaAtual.cortesia.permanente ? 'cortesia_permanente' : 'cortesia_temporaria');
    } else {
      setContaTipo('plano');
    }
    setContaVigenciaFim(contaAtual.vigencia.fim ? contaAtual.vigencia.fim.slice(0, 10) : '');
    setContaMotivo(contaAtual.cortesia.motivo || '');
    setContaRestricoes(Boolean(contaAtual.restricoesComerciaisAtivas));

    const prox: Record<string, FerrEdit> = {};
    for (const f of FERRAMENTAS_LISTA) {
      const fr = contaAtual.ferramentas[f.key];
      prox[f.key] = {
        habilitada: fr ? fr.habilitada : true,
        visivel: fr ? fr.visivel : true,
        ilimitado: fr ? fr.ilimitado : false,
        quantidade: fr && fr.quantidade !== null ? String(fr.quantidade) : '',
        unidade: fr?.unidade || 'requisicoes',
        periodoRenovacao: fr?.periodoRenovacao || 'diario',
      };
    }
    setExcEdits(prox);
  }, [contaAtual]);

  const abrirEdicaoPlano = (p: PlanoCatalogoUI) => {
    setPlanoCodigo(p.codigo);
    setPlanoNome(p.nome);
    setPlanoFamilia(p.familia);
    setPlanoModalidade(p.modalidadeCobranca);
    setPlanoDuracao(p.duracaoDias !== null ? String(p.duracaoDias) : '');
    setPlanoOrdem(String(p.ordem));
    setPlanoAtivo(p.ativo);
    setPlanoPlats([...p.plataformas]);
    const mapa = ferramentasIniciaisPlano();
    for (const f of FERRAMENTAS_LISTA) {
      const cf = p.ferramentas[f.key];
      if (cf) {
        mapa[f.key] = {
          habilitada: cf.habilitada,
          visivel: cf.visivel,
          ilimitado: cf.ilimitado,
          quantidade: cf.quantidade !== null ? String(cf.quantidade) : '',
          unidade: cf.unidade || 'requisicoes',
          periodoRenovacao: cf.periodoRenovacao || 'diario',
        };
      }
    }
    setPlanoFerrs(mapa);
    setMostrandoFormPlano(true);
  };

  const abrirNovoPlano = () => {
    setPlanoCodigo('');
    setPlanoNome('');
    setPlanoFamilia('complete_plus');
    setPlanoModalidade('mensal');
    setPlanoDuracao('30');
    setPlanoOrdem(String((planos.length + 1) * 10));
    setPlanoAtivo(true);
    setPlanoPlats(['web', 'pwa', 'desktop', 'ios', 'android']);
    setPlanoFerrs(ferramentasIniciaisPlano());
    setMostrandoFormPlano(true);
  };

  const togglePlatPlano = (plat: string) => {
    setPlanoPlats((prev) => (prev.includes(plat) ? prev.filter((x) => x !== plat) : [...prev, plat]));
  };

  const salvarPlano = async (e: React.FormEvent) => {
    e.preventDefault();
    const ferramentasPayload: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(planoFerrs)) {
      ferramentasPayload[k] = {
        habilitada: v.habilitada,
        visivel: v.visivel,
        ilimitado: v.ilimitado,
        quantidade: v.ilimitado || v.quantidade === '' ? null : Number(v.quantidade),
        unidade: v.unidade,
        periodoRenovacao: v.periodoRenovacao,
      };
    }
    const ok = await postAdmin({
      acao: 'salvar_plano',
      codigo: planoCodigo,
      nome: planoNome,
      familia: planoFamilia,
      modalidade_cobranca: planoModalidade,
      duracao_dias: planoDuracao === '' ? null : Number(planoDuracao),
      ordem: Number(planoOrdem) || 100,
      ativo: planoAtivo,
      plataformas: planoPlats,
      ferramentas: ferramentasPayload,
    });
    if (ok) {
      setMostrandoFormPlano(false);
      setAvisoTela(`Plano "${planoNome}" salvo no catálogo com auditoria registrada.`);
    }
  };

  const salvarAssinaturaConta = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!contaSelId) return;
    const semVencimento = contaTipo === 'cortesia_permanente' || contaTipo === 'proprietario_app';
    const vigenciaIso = !semVencimento && contaVigenciaFim
      ? new Date(`${contaVigenciaFim}T23:59:59Z`).toISOString()
      : null;
    const ok = await postAdmin({
      acao: 'salvar_assinatura_conta',
      user_id: contaSelId,
      plano_codigo: contaPlanoCod,
      tipo: contaTipo,
      vigencia_fim: vigenciaIso,
      motivo: contaMotivo || null,
      restricoes_comerciais_ativas: contaRestricoes,
    });
    if (ok) setAvisoTela('Assinatura/cortesia da conta atualizada com registro na auditoria.');
  };

  return (
    <div className="col" style={{ gap: 18 }}>
      {/* SEÇÃO 1: CATÁLOGO DE PLANOS */}
      <section className="adm-card">
        <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
          <div className="col" style={{ gap: 2 }}>
            <div className="row" style={{ gap: 8 }}>
              <Ic e="📦" size={18} />
              <h2 className="h2">Catálogo de Planos ({planos.length})</h2>
            </div>
            <span className="adm-sub">
              Teste de 14 dias libera funcionalidades completas nas plataformas suportadas. Preços e cotas comerciais continuam sem valores inventados até aprovação.
            </span>
          </div>
          <button type="button" className="adm-btn primary" onClick={abrirNovoPlano}>
            + Cadastrar novo plano
          </button>
        </div>

        <div className="adm-grid-3">
          {planos.map((p) => (
            <div key={p.codigo} className="adm-box col" style={{ gap: 8 }}>
              <div className="row" style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
                <div className="col" style={{ gap: 2 }}>
                  <strong>{p.nome}</strong>
                  <span className="adm-sub">{p.codigo} · {p.modalidadeCobranca}{p.duracaoDias ? ` (${p.duracaoDias}d)` : ''}</span>
                </div>
                <span className={`adm-chip ${p.ativo ? 'ok' : 'warn'}`}>{p.ativo ? 'Ativo' : 'Inativo'}</span>
              </div>
              <div className="row" style={{ gap: 4, flexWrap: 'wrap' }}>
                {p.plataformas.map((pl) => (
                  <span key={pl} className="adm-chip">{pl.toUpperCase()}</span>
                ))}
              </div>
              <span className="adm-sub">
                Preço: {p.precoCentavos !== null ? `${p.moeda || 'BRL'} ${(p.precoCentavos / 100).toFixed(2)}` : 'A definir'}
              </span>
              <div>
                <button type="button" className="adm-btn ghost" onClick={() => abrirEdicaoPlano(p)}>
                  Editar plano e limites padrão
                </button>
              </div>
            </div>
          ))}
        </div>

        {mostrandoFormPlano && (
          <form className="adm-box col" style={{ gap: 12, padding: 16 }} onSubmit={salvarPlano}>
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <strong>{planoCodigo ? `Editando plano: ${planoCodigo}` : 'Cadastrar novo plano no catálogo'}</strong>
              <button type="button" className="adm-btn ghost" onClick={() => setMostrandoFormPlano(false)}>Fechar</button>
            </div>
            <div className="adm-grid-3">
              <div className="col" style={{ gap: 4 }}>
                <label className="adm-sub">Código (slug único)</label>
                <input className="adm-input" placeholder="ex: dito_complete_plus_mensal" value={planoCodigo} onChange={(e) => setPlanoCodigo(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''))} required />
              </div>
              <div className="col" style={{ gap: 4 }}>
                <label className="adm-sub">Nome do plano</label>
                <input className="adm-input" placeholder="ex: Dito Complete Plus Mensal" value={planoNome} onChange={(e) => setPlanoNome(e.target.value)} required />
              </div>
              <div className="col" style={{ gap: 4 }}>
                <label className="adm-sub">Família</label>
                <input className="adm-input" placeholder="basic, complete, complete_plus" value={planoFamilia} onChange={(e) => setPlanoFamilia(e.target.value)} required />
              </div>
            </div>

            <div className="adm-grid-4">
              <div className="col" style={{ gap: 4 }}>
                <label className="adm-sub">Modalidade</label>
                <select className="adm-input" value={planoModalidade} onChange={(e) => setPlanoModalidade(e.target.value)}>
                  <option value="trial">Trial</option>
                  <option value="mensal">Mensal</option>
                  <option value="anual">Anual</option>
                  <option value="cortesia">Cortesia</option>
                  <option value="personalizado">Personalizado</option>
                </select>
              </div>
              <div className="col" style={{ gap: 4 }}>
                <label className="adm-sub">Duração (dias, opcional)</label>
                <input className="adm-input" type="number" min={1} max={3650} placeholder="14, 30, 365..." value={planoDuracao} onChange={(e) => setPlanoDuracao(e.target.value)} />
              </div>
              <div className="col" style={{ gap: 4 }}>
                <label className="adm-sub">Ordem de exibição</label>
                <input className="adm-input" type="number" min={1} max={999} value={planoOrdem} onChange={(e) => setPlanoOrdem(e.target.value)} />
              </div>
              <label className="row" style={{ gap: 8, alignSelf: 'end', paddingBottom: 8 }}>
                <input type="checkbox" checked={planoAtivo} onChange={(e) => setPlanoAtivo(e.target.checked)} />
                <span>Plano ativo</span>
              </label>
            </div>

            <div className="col" style={{ gap: 6 }}>
              <span className="adm-sub">Plataformas incluídas</span>
              <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}>
                {PLATAFORMAS_TODAS.map((pl) => (
                  <label key={pl.id} className="row" style={{ gap: 6, fontSize: 13 }}>
                    <input type="checkbox" checked={planoPlats.includes(pl.id)} onChange={() => togglePlatPlano(pl.id)} />
                    <span>{pl.nome}</span>
                  </label>
                ))}
              </div>
            </div>

            <div className="col" style={{ gap: 8 }}>
              <span className="adm-sub">Limites padrão por ferramenta (deixe quantidade vazia para não fixar cota comercial agora)</span>
              {FERRAMENTAS_LISTA.map((f) => {
                const st = planoFerrs[f.key];
                return (
                  <div key={f.key} className="adm-grid-4" style={{ alignItems: 'center', gap: 8 }}>
                    <strong style={{ fontSize: 13 }}>{f.nome}</strong>
                    <div className="row" style={{ gap: 10, flexWrap: 'wrap', fontSize: 12 }}>
                      <label className="row" style={{ gap: 4 }}>
                        <input type="checkbox" checked={st.habilitada} onChange={(e) => setPlanoFerrs({ ...planoFerrs, [f.key]: { ...st, habilitada: e.target.checked } })} />
                        Habilitada
                      </label>
                      <label className="row" style={{ gap: 4 }}>
                        <input type="checkbox" checked={st.visivel} onChange={(e) => setPlanoFerrs({ ...planoFerrs, [f.key]: { ...st, visivel: e.target.checked } })} />
                        Visível
                      </label>
                      <label className="row" style={{ gap: 4 }}>
                        <input type="checkbox" checked={st.ilimitado} onChange={(e) => setPlanoFerrs({ ...planoFerrs, [f.key]: { ...st, ilimitado: e.target.checked } })} />
                        Ilimitado
                      </label>
                    </div>
                    <div className="row" style={{ gap: 6 }}>
                      <input
                        className="adm-input"
                        type="number"
                        min={0}
                        disabled={st.ilimitado}
                        placeholder={st.ilimitado ? 'Ilimitado' : 'Qtd padrão'}
                        value={st.quantidade}
                        onChange={(e) => setPlanoFerrs({ ...planoFerrs, [f.key]: { ...st, quantidade: e.target.value } })}
                      />
                      <input
                        className="adm-input"
                        placeholder="Unidade"
                        value={st.unidade}
                        onChange={(e) => setPlanoFerrs({ ...planoFerrs, [f.key]: { ...st, unidade: e.target.value } })}
                      />
                    </div>
                    <select
                      className="adm-input"
                      value={st.periodoRenovacao}
                      onChange={(e) => setPlanoFerrs({ ...planoFerrs, [f.key]: { ...st, periodoRenovacao: e.target.value as FerrEdit['periodoRenovacao'] } })}
                    >
                      <option value="diario">Diário</option>
                      <option value="semanal">Semanal</option>
                      <option value="mensal">Mensal</option>
                      <option value="anual">Anual</option>
                      <option value="vitalicio">Vitalício</option>
                    </select>
                  </div>
                );
              })}
            </div>

            <div className="adm-actions">
              <button type="submit" className="adm-btn primary" disabled={ocupado}>Salvar plano no catálogo</button>
            </div>
          </form>
        )}
      </section>

      {/* SEÇÃO 2: GESTÃO DE ASSINATURA, CORTESIA, PERMISSÕES INDIVIDUAIS, CONSUMO E SALDO */}
      <section className="adm-card">
        <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
          <div className="row" style={{ gap: 8 }}>
            <Ic e="🎟️" size={18} />
            <h2 className="h2">Assinatura, Cortesias, Limites, Consumo e Saldo por Conta</h2>
          </div>
          <span className="adm-chip ok">Cortesia nunca concede acesso admin</span>
        </div>

        <div className="col" style={{ gap: 6 }}>
          <label className="adm-sub" htmlFor="adm-conta-sel">Selecionar conta</label>
          <select id="adm-conta-sel" className="adm-input" value={contaSelId} onChange={(e) => setContaSelId(e.target.value)}>
            {usuarios.map((u) => {
              const ef = assinaturasPorUserId[u.id];
              return (
                <option key={u.id} value={u.id}>
                  {u.email} — {ef ? `${ef.plano.nome} (${ef.cortesia.ativa ? (ef.cortesia.permanente ? 'Cortesia permanente' : 'Cortesia temporária') : ef.modalidadeCobranca})` : 'Sem assinatura'}
                </option>
              );
            })}
          </select>
        </div>

        {contaAtual && (
          <div className="col" style={{ gap: 14 }}>
            <div className="adm-grid-4">
              <div className="adm-box">
                <span className="adm-sub">Plano atual</span>
                <strong>{contaAtual.plano.nome}</strong>
              </div>
              <div className="adm-box">
                <span className="adm-sub">Status / Cobrança</span>
                <strong>{contaAtual.status} · {contaAtual.modalidadeCobranca}</strong>
              </div>
              <div className="adm-box">
                <span className="adm-sub">Cortesia</span>
                <strong>{contaAtual.cortesia.ativa ? (contaAtual.cortesia.permanente ? 'Permanente' : 'Temporária') : 'Não'}</strong>
              </div>
              <div className="adm-box">
                <span className="adm-sub">Vigência</span>
                <strong>{contaAtual.vigencia.permanente ? 'Permanente' : formatarDataCurta(contaAtual.vigencia.fim)}</strong>
              </div>
            </div>

            <form className="adm-box col" style={{ gap: 12, padding: 14 }} onSubmit={salvarAssinaturaConta}>
              <strong style={{ fontSize: 14 }}>Alterar plano ou conceder cortesia</strong>
              <div className="adm-grid-3">
                <div className="col" style={{ gap: 4 }}>
                  <label className="adm-sub">Plano</label>
                  <select className="adm-input" value={contaPlanoCod} onChange={(e) => setContaPlanoCod(e.target.value)}>
                    {planos.map((p) => <option key={p.codigo} value={p.codigo}>{p.nome}</option>)}
                  </select>
                </div>
                <div className="col" style={{ gap: 4 }}>
                  <label className="adm-sub">Tipo de concessão</label>
                  <select className="adm-input" value={contaTipo} onChange={(e) => setContaTipo(e.target.value as typeof contaTipo)}>
                    <option value="plano">Plano padrão (sem cobrança ativa)</option>
                    <option value="cortesia_temporaria">Cortesia temporária</option>
                    <option value="cortesia_permanente">Cortesia permanente</option>
                    <option value="proprietario_app">Proprietário no app (completo, sem cobrança e sem admin automático)</option>
                  </select>
                </div>
                <div className="col" style={{ gap: 4 }}>
                  <label className="adm-sub">Fim da vigência (opcional)</label>
                  <input className="adm-input" type="date" disabled={contaTipo === 'cortesia_permanente' || contaTipo === 'proprietario_app'} value={contaVigenciaFim} onChange={(e) => setContaVigenciaFim(e.target.value)} />
                </div>
              </div>
              <div className="adm-grid-2">
                <input className="adm-input" placeholder="Motivo interno (opcional)" value={contaMotivo} onChange={(e) => setContaMotivo(e.target.value)} />
                <label className="row" style={{ gap: 8, fontSize: 13 }}>
                  <input type="checkbox" checked={contaRestricoes} onChange={(e) => setContaRestricoes(e.target.checked)} />
                  Aplicar restrições comerciais do plano para esta conta
                </label>
              </div>
              <div>
                <button type="submit" className="adm-btn primary" disabled={ocupado}>Salvar assinatura / cortesia</button>
              </div>
            </form>

            <div className="col" style={{ gap: 10 }}>
              <strong style={{ fontSize: 14 }}>Permissões individuais, limites personalizados, consumo e saldo disponível</strong>
              <span className="adm-sub">
                Exceções individuais prevalecem sobre o plano, mas nunca sobre bloqueios de segurança, privacidade, pausa da IA ou teto técnico. Ocultar (Visível) não desativa o acesso real (Habilitada).
              </span>
              {FERRAMENTAS_LISTA.map((f) => {
                const fr = contaAtual.ferramentas[f.key];
                const ed = excEdits[f.key];
                if (!fr || !ed) return null;
                return (
                  <div key={f.key} className="adm-box col" style={{ gap: 8 }}>
                    <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                        <strong>{f.nome}</strong>
                        <span className={`adm-chip ${fr.origemRegra === 'excecao_individual' ? 'warn' : ''}`}>
                          {fr.origemRegra === 'excecao_individual' ? 'Exceção individual' : fr.origemRegra === 'padrao_plano' ? 'Padrão do plano' : 'Legado'}
                        </span>
                        <span className={`adm-chip ${f.contagemAtiva ? 'ok' : ''}`}>
                          {f.contagemAtiva ? 'Contagem ativa no servidor' : 'Contagem pendente de integração'}
                        </span>
                      </div>
                      <span className="adm-sub">
                        Consumo: <strong>{fr.consumo}</strong> {fr.unidade} · Limite: <strong>{fr.ilimitado ? 'Ilimitado' : (fr.quantidade ?? 'Sem cota fixa')}</strong> · Saldo: <strong>{fr.ilimitado ? 'Ilimitado' : (fr.saldoDisponivel ?? '—')}</strong> ({fr.periodoRenovacao} · teto técnico {fr.tetoTecnico})
                      </span>
                    </div>

                    <div className="adm-grid-4" style={{ alignItems: 'center', gap: 8 }}>
                      <div className="row" style={{ gap: 10, flexWrap: 'wrap', fontSize: 12 }}>
                        <label className="row" style={{ gap: 4 }}>
                          <input type="checkbox" checked={ed.habilitada} onChange={(e) => setExcEdits({ ...excEdits, [f.key]: { ...ed, habilitada: e.target.checked } })} />
                          Habilitada
                        </label>
                        <label className="row" style={{ gap: 4 }}>
                          <input type="checkbox" checked={ed.visivel} onChange={(e) => setExcEdits({ ...excEdits, [f.key]: { ...ed, visivel: e.target.checked } })} />
                          Visível
                        </label>
                        <label className="row" style={{ gap: 4 }}>
                          <input type="checkbox" checked={ed.ilimitado} onChange={(e) => setExcEdits({ ...excEdits, [f.key]: { ...ed, ilimitado: e.target.checked } })} />
                          Ilimitado
                        </label>
                      </div>
                      <div className="row" style={{ gap: 6 }}>
                        <input
                          className="adm-input"
                          type="number"
                          min={0}
                          disabled={ed.ilimitado}
                          placeholder={ed.ilimitado ? 'Ilimitado' : 'Quantidade'}
                          value={ed.quantidade}
                          onChange={(e) => setExcEdits({ ...excEdits, [f.key]: { ...ed, quantidade: e.target.value } })}
                        />
                        <input
                          className="adm-input"
                          placeholder="Unidade"
                          value={ed.unidade}
                          onChange={(e) => setExcEdits({ ...excEdits, [f.key]: { ...ed, unidade: e.target.value } })}
                        />
                      </div>
                      <select
                        className="adm-input"
                        value={ed.periodoRenovacao}
                        onChange={(e) => setExcEdits({ ...excEdits, [f.key]: { ...ed, periodoRenovacao: e.target.value as FerrEdit['periodoRenovacao'] } })}
                      >
                        <option value="diario">Diário</option>
                        <option value="semanal">Semanal</option>
                        <option value="mensal">Mensal</option>
                        <option value="anual">Anual</option>
                        <option value="vitalicio">Vitalício</option>
                      </select>
                      <div className="row" style={{ gap: 6 }}>
                        <button
                          type="button"
                          className="adm-btn"
                          disabled={ocupado}
                          onClick={async () => {
                            const ok = await postAdmin({
                              acao: 'salvar_excecao_ferramenta',
                              user_id: contaSelId,
                              ferramenta: f.key,
                              habilitada: ed.habilitada,
                              visivel: ed.visivel,
                              ilimitado: ed.ilimitado,
                              quantidade: ed.ilimitado || ed.quantidade === '' ? null : Number(ed.quantidade),
                              unidade: ed.unidade,
                              periodo_renovacao: ed.periodoRenovacao,
                            });
                            if (ok) setAvisoTela(`Exceção de "${f.nome}" salva.`);
                          }}
                        >
                          Salvar
                        </button>
                        {fr.origemRegra === 'excecao_individual' && (
                          <button
                            type="button"
                            className="adm-btn ghost"
                            disabled={ocupado}
                            onClick={async () => {
                              const ok = await postAdmin({
                                acao: 'restaurar_padrao_ferramenta',
                                user_id: contaSelId,
                                ferramenta: f.key,
                              });
                              if (ok) setAvisoTela(`Padrão do plano restaurado para "${f.nome}".`);
                            }}
                          >
                            Restaurar padrão
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </section>

      {/* SEÇÃO 3: AUDITORIA ADMINISTRATIVA RECENTE (SOMENTE LEITURA) */}
      <section className="adm-card">
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <div className="row" style={{ gap: 8 }}>
            <Ic e="🛡️" size={18} />
            <h2 className="h2">Auditoria Administrativa (imutável)</h2>
          </div>
          <span className="adm-chip">Somente leitura · AAL2</span>
        </div>
        {auditoriaRecente.length === 0 ? (
          <span className="adm-sub">Nenhum evento de auditoria registrado ainda neste ambiente.</span>
        ) : (
          <div className="col" style={{ gap: 6 }}>
            {auditoriaRecente.slice(0, 12).map((a) => (
              <div key={a.id} className="adm-box row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 }}>
                <div className="row" style={{ gap: 8 }}>
                  <strong>{a.acao}</strong>
                  <span className={`adm-chip ${a.resultado === 'ok' ? 'ok' : a.resultado === 'negado' ? 'bad' : 'warn'}`}>{a.resultado}</span>
                  {a.detalhes_codigo && <span className="adm-sub">{a.detalhes_codigo}</span>}
                </div>
                <span className="adm-sub">{formatarDataCurta(a.created_at)}</span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
