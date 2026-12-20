// Dito 3.0 Turbo — Catálogo extensível de planos, cortesias, exceções individuais e contagem segura.
// Separa plano, modalidade de cobrança, vigência, ferramentas e permissões individuais.
// Nenhuma assinatura ou cortesia concede acesso administrativo automaticamente.
import type { SupabaseClient } from '@supabase/supabase-js';

export type PlataformaDito = 'web' | 'pwa' | 'desktop' | 'ios' | 'android';
export type ModalidadeCobranca = 'trial' | 'mensal' | 'anual' | 'cortesia' | 'legado' | 'personalizado';
export type PeriodoRenovacao = 'diario' | 'semanal' | 'mensal' | 'anual' | 'vitalicio';
export type OrigemAssinatura =
  | 'legado'
  | 'trial'
  | 'cortesia_temporaria'
  | 'cortesia_permanente'
  | 'proprietario_app'
  | 'assinatura_futura';

export type StatusAssinatura = 'ativa' | 'expirada' | 'suspensa' | 'cancelada';

export type ConfigFerramentaPlano = {
  habilitada: boolean;
  visivel: boolean;
  quantidade: number | null;
  unidade: string;
  periodoRenovacao: PeriodoRenovacao;
  ilimitado: boolean;
};

export type PlanoCatalogo = {
  codigo: string;
  familia: string;
  nome: string;
  modalidadeCobranca: ModalidadeCobranca;
  duracaoDias: number | null;
  plataformas: PlataformaDito[];
  ferramentas: Record<string, ConfigFerramentaPlano>;
  precoCentavos: number | null;
  moeda: string | null;
  ativo: boolean;
  ordem: number;
};

export type AssinaturaContaRow = {
  user_id: string;
  plano_codigo: string;
  modalidade_cobranca: ModalidadeCobranca;
  origem: OrigemAssinatura;
  status: StatusAssinatura;
  cortesia: boolean;
  cortesia_permanente: boolean;
  cortesia_motivo?: string | null;
  vigencia_inicio: string;
  vigencia_fim?: string | null;
  restricoes_comerciais_ativas?: boolean;
  concede_admin?: false;
};

export type ExcecaoFerramentaRow = {
  user_id: string;
  ferramenta: string;
  habilitada?: boolean | null;
  visivel?: boolean | null;
  quantidade?: number | null;
  unidade?: string | null;
  periodo_renovacao?: PeriodoRenovacao | null;
  ilimitado?: boolean | null;
  motivo?: string | null;
};

export type FerramentaResolvida = {
  ferramenta: string;
  habilitada: boolean;
  visivel: boolean;
  quantidade: number | null;
  unidade: string;
  periodoRenovacao: PeriodoRenovacao;
  periodoChave: string;
  ilimitado: boolean;
  consumo: number;
  saldoDisponivel: number | null;
  tetoTecnico: number;
  origemRegra: 'excecao_individual' | 'padrao_plano' | 'legado';
};

export type PlanoEfetivoConta = {
  userId: string;
  plano: {
    codigo: string;
    familia: string;
    nome: string;
    plataformas: PlataformaDito[];
    precoCentavos: number | null;
    moeda: string | null;
  };
  modalidadeCobranca: ModalidadeCobranca;
  origem: OrigemAssinatura;
  status: StatusAssinatura;
  cortesia: {
    ativa: boolean;
    permanente: boolean;
    motivo: string | null;
  };
  vigencia: {
    inicio: string;
    fim: string | null;
    expirada: boolean;
    permanente: boolean;
  };
  restricoesComerciaisAtivas: boolean;
  concedeAdmin: false;
  ferramentas: Record<string, FerramentaResolvida>;
};

const TZ = 'America/Sao_Paulo';

// Limites técnicos de proteção contra abuso/loop infinito: SEMPRE prevalecem sobre qualquer plano ou "ilimitado".
export const TETOS_TECNICOS_PADRAO: Record<string, number> = {
  ia: 500,
  voz: 200,
  ditado: 500,
  integracoes: 1000,
  sonhos: 1000,
  cuidados: 1000,
  foco: 1000,
  arcade: 1000,
};

function ferramentasBase(comIA: boolean): Record<string, ConfigFerramentaPlano> {
  return {
    ia: { habilitada: comIA, visivel: comIA, quantidade: comIA ? null : 0, unidade: 'requisicoes', periodoRenovacao: 'diario', ilimitado: false },
    voz: { habilitada: comIA, visivel: comIA, quantidade: comIA ? null : 0, unidade: 'requisicoes', periodoRenovacao: 'diario', ilimitado: false },
    ditado: { habilitada: comIA, visivel: comIA, quantidade: comIA ? null : 0, unidade: 'requisicoes', periodoRenovacao: 'diario', ilimitado: false },
    sonhos: { habilitada: true, visivel: true, quantidade: null, unidade: 'itens', periodoRenovacao: 'vitalicio', ilimitado: true },
    cuidados: { habilitada: true, visivel: true, quantidade: null, unidade: 'itens', periodoRenovacao: 'vitalicio', ilimitado: true },
    foco: { habilitada: true, visivel: true, quantidade: null, unidade: 'sessoes', periodoRenovacao: 'diario', ilimitado: true },
    arcade: { habilitada: true, visivel: true, quantidade: null, unidade: 'partidas', periodoRenovacao: 'diario', ilimitado: true },
    integracoes: { habilitada: true, visivel: true, quantidade: null, unidade: 'requisicoes', periodoRenovacao: 'diario', ilimitado: true },
  };
}

// 5 opções comerciais iniciais (fallback quando a migração 021 ainda não foi aplicada no banco).
// Sem preços nem quantidades comerciais definitivas inventadas.
export const CATALOGO_INICIAL_PLANOS: Record<string, PlanoCatalogo> = {
  teste_14_dias: {
    codigo: 'teste_14_dias',
    familia: 'teste',
    nome: 'Teste gratuito de 14 dias',
    modalidadeCobranca: 'trial',
    duracaoDias: 14,
    plataformas: ['web', 'pwa', 'desktop', 'ios', 'android'],
    ferramentas: ferramentasBase(true),
    precoCentavos: null,
    moeda: null,
    ativo: true,
    ordem: 10,
  },
  dito_basic_mensal: {
    codigo: 'dito_basic_mensal',
    familia: 'basic',
    nome: 'Dito Basic Mensal',
    modalidadeCobranca: 'mensal',
    duracaoDias: 30,
    plataformas: ['web', 'pwa'],
    ferramentas: ferramentasBase(false),
    precoCentavos: null,
    moeda: null,
    ativo: true,
    ordem: 20,
  },
  dito_basic_anual: {
    codigo: 'dito_basic_anual',
    familia: 'basic',
    nome: 'Dito Basic Anual',
    modalidadeCobranca: 'anual',
    duracaoDias: 365,
    plataformas: ['web', 'pwa'],
    ferramentas: ferramentasBase(false),
    precoCentavos: null,
    moeda: null,
    ativo: true,
    ordem: 30,
  },
  dito_complete_mensal: {
    codigo: 'dito_complete_mensal',
    familia: 'complete',
    nome: 'Dito Complete Mensal',
    modalidadeCobranca: 'mensal',
    duracaoDias: 30,
    plataformas: ['web', 'pwa', 'desktop', 'ios', 'android'],
    ferramentas: ferramentasBase(true),
    precoCentavos: null,
    moeda: null,
    ativo: true,
    ordem: 40,
  },
  dito_complete_anual: {
    codigo: 'dito_complete_anual',
    familia: 'complete',
    nome: 'Dito Complete Anual',
    modalidadeCobranca: 'anual',
    duracaoDias: 365,
    plataformas: ['web', 'pwa', 'desktop', 'ios', 'android'],
    ferramentas: ferramentasBase(true),
    precoCentavos: null,
    moeda: null,
    ativo: true,
    ordem: 50,
  },
};

export function mapearCodigoPlanoLegado(planoBruto?: string | null): string {
  const p = String(planoBruto || '').trim().toLowerCase();
  if (!p || p === 'teste' || p === 'trial' || p === 'teste_14_dias') return 'teste_14_dias';
  if (p === 'basico' || p === 'basic' || p === 'dito_basic' || p === 'dito_basic_mensal') return 'dito_basic_mensal';
  if (p === 'basico_anual' || p === 'dito_basic_anual') return 'dito_basic_anual';
  if (p === 'completo' || p === 'complete' || p === 'dito_complete' || p === 'dito_complete_mensal') return 'dito_complete_mensal';
  if (p === 'completo_anual' || p === 'dito_complete_anual') return 'dito_complete_anual';
  // Qualquer código futuro cadastrado no banco (ex.: dito_complete_plus_mensal) passa sem hardcode.
  return p;
}

export function calcularPeriodoChave(periodo: PeriodoRenovacao, agora: Date = new Date()): string {
  if (periodo === 'vitalicio') return 'vitalicio';
  const partes = new Intl.DateTimeFormat('en-CA', {
    timeZone: TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(agora);
  const ano = partes.find((x) => x.type === 'year')?.value || '2026';
  const mes = partes.find((x) => x.type === 'month')?.value || '01';
  const dia = partes.find((x) => x.type === 'day')?.value || '01';

  if (periodo === 'diario') return `${ano}-${mes}-${dia}`;
  if (periodo === 'mensal') return `${ano}-${mes}`;
  if (periodo === 'anual') return ano;

  // Semanal ISO aproximado pela segunda-feira local
  const d = new Date(`${ano}-${mes}-${dia}T12:00:00Z`);
  const dow = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - dow);
  return `W-${d.toISOString().slice(0, 10)}`;
}

export function plataformaPermitidaNoPlano(
  planoEfetivo: Pick<PlanoEfetivoConta, 'plano' | 'restricoesComerciaisAtivas'>,
  plataforma?: string | null
): boolean {
  if (!plataforma || !planoEfetivo.restricoesComerciaisAtivas) return true;
  const p = String(plataforma).trim().toLowerCase() as PlataformaDito;
  return planoEfetivo.plano.plataformas.includes(p);
}

/**
 * Carrega catálogo dinamicamente do banco (suportando novos planos futuros como Complete Plus
 * sem alteração de código) com fallback seguro para os 5 planos iniciais.
 */
export async function listarCatalogoPlanos(db: SupabaseClient): Promise<Record<string, PlanoCatalogo>> {
  const mapa: Record<string, PlanoCatalogo> = {};
  for (const [k, v] of Object.entries(CATALOGO_INICIAL_PLANOS)) {
    mapa[k] = {
      ...v,
      plataformas: [...v.plataformas],
      ferramentas: Object.fromEntries(Object.entries(v.ferramentas).map(([fk, fv]) => [fk, { ...fv }])),
    };
  }

  try {
    const [planosRes, limitesRes] = await Promise.all([
      db.from('planos_catalogo').select('codigo, familia, nome, modalidade_cobranca, duracao_dias, plataformas, ferramentas_padrao, preco_centavos, moeda, ativo, ordem').order('ordem', { ascending: true }),
      db.from('plano_limites_padrao').select('plano_codigo, ferramenta, habilitada, visivel, quantidade, unidade, periodo_renovacao, ilimitado'),
    ]);

    if (!planosRes.error && Array.isArray(planosRes.data) && planosRes.data.length > 0) {
      for (const row of planosRes.data as Array<Record<string, unknown>>) {
        const codigo = String(row.codigo || '').trim();
        if (!codigo) continue;
        const rawFerr = (row.ferramentas_padrao && typeof row.ferramentas_padrao === 'object'
          ? row.ferramentas_padrao
          : {}) as Record<string, { habilitada?: boolean; visivel?: boolean }>;

        const ferramentas: Record<string, ConfigFerramentaPlano> = mapa[codigo]?.ferramentas
          ? Object.fromEntries(Object.entries(mapa[codigo].ferramentas).map(([fk, fv]) => [fk, { ...fv }]))
          : ferramentasBase(true);

        for (const [fk, fv] of Object.entries(rawFerr)) {
          const prev = ferramentas[fk] || {
            habilitada: true,
            visivel: true,
            quantidade: null,
            unidade: 'requisicoes',
            periodoRenovacao: 'diario' as PeriodoRenovacao,
            ilimitado: false,
          };
          ferramentas[fk] = {
            ...prev,
            habilitada: typeof fv?.habilitada === 'boolean' ? fv.habilitada : prev.habilitada,
            visivel: typeof fv?.visivel === 'boolean' ? fv.visivel : prev.visivel,
          };
        }

        mapa[codigo] = {
          codigo,
          familia: String(row.familia || 'personalizado'),
          nome: String(row.nome || codigo),
          modalidadeCobranca: (String(row.modalidade_cobranca || 'personalizado') as ModalidadeCobranca),
          duracaoDias: typeof row.duracao_dias === 'number' ? row.duracao_dias : null,
          plataformas: Array.isArray(row.plataformas)
            ? (row.plataformas as PlataformaDito[])
            : ['web', 'pwa'],
          ferramentas,
          precoCentavos: typeof row.preco_centavos === 'number' ? row.preco_centavos : null,
          moeda: typeof row.moeda === 'string' ? row.moeda : null,
          ativo: typeof row.ativo === 'boolean' ? row.ativo : true,
          ordem: typeof row.ordem === 'number' ? row.ordem : 100,
        };
      }
    }

    if (!limitesRes.error && Array.isArray(limitesRes.data)) {
      for (const lim of limitesRes.data as Array<Record<string, unknown>>) {
        const codigo = String(lim.plano_codigo || '').trim();
        const ferr = String(lim.ferramenta || '').trim();
        if (!codigo || !ferr || !mapa[codigo]) continue;
        const prev = mapa[codigo].ferramentas[ferr] || {
          habilitada: true,
          visivel: true,
          quantidade: null,
          unidade: 'requisicoes',
          periodoRenovacao: 'diario' as PeriodoRenovacao,
          ilimitado: false,
        };
        mapa[codigo].ferramentas[ferr] = {
          habilitada: typeof lim.habilitada === 'boolean' ? lim.habilitada : prev.habilitada,
          visivel: typeof lim.visivel === 'boolean' ? lim.visivel : prev.visivel,
          quantidade: typeof lim.quantidade === 'number' ? lim.quantidade : null,
          unidade: typeof lim.unidade === 'string' && lim.unidade ? lim.unidade : prev.unidade,
          periodoRenovacao: (typeof lim.periodo_renovacao === 'string' ? lim.periodo_renovacao : prev.periodoRenovacao) as PeriodoRenovacao,
          ilimitado: typeof lim.ilimitado === 'boolean' ? lim.ilimitado : prev.ilimitado,
        };
      }
    }
  } catch {
    // Fallback silencioso para CATALOGO_INICIAL_PLANOS caso a migração 021 ainda não exista no banco.
  }

  return mapa;
}

export async function resolverPlanoEfetivoConta(
  db: SupabaseClient,
  params: {
    userId: string;
    planoLegado?: string | null;
    flagsLegado?: Record<string, boolean> | null;
    limiteIaLegado?: number | null;
    limiteVozLegado?: number | null;
    limiteIaGlobal?: number | null;
    limiteVozGlobal?: number | null;
    ehProprietarioApp?: boolean;
    agora?: Date;
    catalogoPrecarregado?: Record<string, PlanoCatalogo>;
  }
): Promise<PlanoEfetivoConta> {
  const agora = params.agora || new Date();
  const catalogo = params.catalogoPrecarregado || await listarCatalogoPlanos(db);

  let assinatura: AssinaturaContaRow | null = null;
  let excecoes: ExcecaoFerramentaRow[] = [];
  let consumosMap: Record<string, number> = {};
  let usoHoje: { ia_usos?: number; voz_usos?: number } | null = null;

  const diaAtual = calcularPeriodoChave('diario', agora);

  try {
    const [assRes, excRes, consRes, usoRes] = await Promise.all([
      db.from('assinaturas_conta').select('user_id, plano_codigo, modalidade_cobranca, origem, status, cortesia, cortesia_permanente, cortesia_motivo, vigencia_inicio, vigencia_fim, restricoes_comerciais_ativas, concede_admin').eq('user_id', params.userId).maybeSingle(),
      db.from('conta_permissoes_ferramenta').select('user_id, ferramenta, habilitada, visivel, quantidade, unidade, periodo_renovacao, ilimitado, motivo').eq('user_id', params.userId),
      db.from('consumo_ferramenta').select('ferramenta, periodo_chave, consumo').eq('user_id', params.userId),
      db.from('uso_diario').select('ia_usos, voz_usos').eq('user_id', params.userId).eq('dia', diaAtual).maybeSingle(),
    ]);
    if (!assRes.error && assRes.data) assinatura = assRes.data as AssinaturaContaRow;
    if (!excRes.error && Array.isArray(excRes.data)) excecoes = excRes.data as ExcecaoFerramentaRow[];
    if (!consRes.error && Array.isArray(consRes.data)) {
      for (const c of consRes.data as Array<{ ferramenta: string; periodo_chave: string; consumo: number }>) {
        consumosMap[`${c.ferramenta}::${c.periodo_chave}`] = Number(c.consumo) || 0;
      }
    }
    if (!usoRes.error && usoRes.data) usoHoje = usoRes.data as { ia_usos?: number; voz_usos?: number };
  } catch {
    // Compatibilidade total caso tabelas 021 ainda não tenham sido aplicadas.
  }

  // Proprietário sem linha explícita recebe acesso completo sem cobrança no app comum (sem conceder admin).
  const codigoPlano = assinatura?.plano_codigo
    ? assinatura.plano_codigo
    : params.ehProprietarioApp
      ? 'dito_complete_anual'
      : mapearCodigoPlanoLegado(params.planoLegado);

  const planoDef = catalogo[codigoPlano] || catalogo.teste_14_dias || CATALOGO_INICIAL_PLANOS.teste_14_dias;

  const vigenciaInicio = assinatura?.vigencia_inicio || agora.toISOString();
  const vigenciaFim = assinatura?.cortesia_permanente ? null : (assinatura?.vigencia_fim ?? null);
  const expirada = Boolean(
    vigenciaFim && !assinatura?.cortesia_permanente && Date.parse(vigenciaFim) <= agora.getTime()
  );

  let status: StatusAssinatura = assinatura?.status || 'ativa';
  if (status === 'ativa' && expirada) status = 'expirada';

  const cortesiaAtiva = assinatura
    ? Boolean(assinatura.cortesia && status === 'ativa')
    : Boolean(params.ehProprietarioApp);
  const cortesiaPermanente = assinatura
    ? Boolean(assinatura.cortesia_permanente)
    : Boolean(params.ehProprietarioApp);

  const restricoesComerciaisAtivas = assinatura
    ? Boolean(assinatura.restricoes_comerciais_ativas)
    : false;

  const excPorFerramenta = new Map<string, ExcecaoFerramentaRow>();
  for (const e of excecoes) excPorFerramenta.set(e.ferramenta, e);

  const nomesFerramentas = new Set<string>([
    ...Object.keys(planoDef.ferramentas),
    ...Object.keys(TETOS_TECNICOS_PADRAO),
    ...excPorFerramenta.keys(),
  ]);

  const ferramentas: Record<string, FerramentaResolvida> = {};
  const flagsLegado = params.flagsLegado || {};

  for (const ferr of nomesFerramentas) {
    const padrao = planoDef.ferramentas[ferr] || {
      habilitada: true,
      visivel: true,
      quantidade: null,
      unidade: 'requisicoes',
      periodoRenovacao: 'diario' as PeriodoRenovacao,
      ilimitado: false,
    };
    const exc = excPorFerramenta.get(ferr);

    // 1. Base do plano (respeitando que contas legadas sem restricoesComerciaisAtivas não sofrem bloqueio comercial)
    let habilitada = restricoesComerciaisAtivas ? padrao.habilitada : true;
    let visivel = restricoesComerciaisAtivas ? padrao.visivel : true;
    let quantidade: number | null = padrao.quantidade;
    let unidade = padrao.unidade;
    let periodoRenovacao: PeriodoRenovacao = padrao.periodoRenovacao;
    let ilimitado = padrao.ilimitado;
    let origemRegra: FerramentaResolvida['origemRegra'] = assinatura ? 'padrao_plano' : 'legado';

    // Compatibilidade com limites diários herdados de admin_config/convites quando o plano não definiu quantidade comercial
    if (quantidade === null && !ilimitado) {
      if (ferr === 'voz') {
        quantidade = typeof params.limiteVozLegado === 'number'
          ? params.limiteVozLegado
          : (typeof params.limiteVozGlobal === 'number' ? params.limiteVozGlobal : 5);
      } else if (ferr === 'ia' || ferr === 'ditado') {
        quantidade = typeof params.limiteIaLegado === 'number'
          ? params.limiteIaLegado
          : (typeof params.limiteIaGlobal === 'number' ? params.limiteIaGlobal : 40);
      }
    }

    // Proprietário no app comum tem acesso completo sem cobrança (ainda sujeito a segurança, privacidade, pausa IA e teto técnico)
    if (params.ehProprietarioApp && !exc) {
      ilimitado = true;
      habilitada = true;
      visivel = true;
    }

    // 2. Flags legadas de convites (exceção individual de desativação)
    if (flagsLegado.sem_ia && (ferr === 'ia' || ferr === 'voz' || ferr === 'ditado')) {
      habilitada = false;
      origemRegra = 'excecao_individual';
    } else if (typeof flagsLegado[ferr] === 'boolean') {
      habilitada = flagsLegado[ferr];
      origemRegra = 'excecao_individual';
    }

    // 3. Exceções individuais da tabela conta_permissoes_ferramenta prevalecem sobre o plano
    if (exc) {
      origemRegra = 'excecao_individual';
      if (typeof exc.habilitada === 'boolean') habilitada = exc.habilitada;
      if (typeof exc.visivel === 'boolean') visivel = exc.visivel;
      if (typeof exc.unidade === 'string' && exc.unidade) unidade = exc.unidade;
      if (exc.periodo_renovacao) periodoRenovacao = exc.periodo_renovacao;
      if (typeof exc.ilimitado === 'boolean') ilimitado = exc.ilimitado;
      if (typeof exc.quantidade === 'number') quantidade = exc.quantidade;
    }

    // Se a vigência expirou e restrições comerciais estão ativas, desativa ferramentas de IA/pagas sem apagar nenhum dado.
    if (status === 'expirada' && restricoesComerciaisAtivas && !exc?.habilitada) {
      if (ferr === 'ia' || ferr === 'voz' || ferr === 'ditado') {
        habilitada = false;
      }
    }

    const periodoChave = calcularPeriodoChave(periodoRenovacao, agora);
    const consumoTabela = consumosMap[`${ferr}::${periodoChave}`] ?? 0;
    const consumoLegado = periodoRenovacao === 'diario'
      ? (ferr === 'voz' ? (usoHoje?.voz_usos || 0) : (ferr === 'ia' || ferr === 'ditado') ? (usoHoje?.ia_usos || 0) : 0)
      : 0;
    const consumo = Math.max(consumoTabela, consumoLegado);
    const tetoTecnico = TETOS_TECNICOS_PADRAO[ferr] ?? 1000;

    const saldoDisponivel = ilimitado
      ? null
      : (quantidade === null ? null : Math.max(0, quantidade - consumo));

    ferramentas[ferr] = {
      ferramenta: ferr,
      habilitada,
      visivel,
      quantidade: ilimitado ? null : quantidade,
      unidade,
      periodoRenovacao,
      periodoChave,
      ilimitado,
      consumo,
      saldoDisponivel,
      tetoTecnico,
      origemRegra,
    };
  }

  return {
    userId: params.userId,
    plano: {
      codigo: planoDef.codigo,
      familia: planoDef.familia,
      nome: planoDef.nome,
      plataformas: [...planoDef.plataformas],
      precoCentavos: planoDef.precoCentavos,
      moeda: planoDef.moeda,
    },
    modalidadeCobranca: assinatura?.modalidade_cobranca || (params.ehProprietarioApp ? 'cortesia' : 'legado'),
    origem: assinatura?.origem || (params.ehProprietarioApp ? 'proprietario_app' : 'legado'),
    status,
    cortesia: {
      ativa: cortesiaAtiva,
      permanente: cortesiaPermanente,
      motivo: assinatura?.cortesia_motivo ?? (params.ehProprietarioApp ? 'Acesso completo do proprietário no app' : null),
    },
    vigencia: {
      inicio: vigenciaInicio,
      fim: vigenciaFim,
      expirada,
      permanente: vigenciaFim === null,
    },
    restricoesComerciaisAtivas,
    concedeAdmin: false, // Invariante estrutural: assinatura/cortesia nunca concede acesso administrativo.
    ferramentas,
  };
}

// Fila de serialização em memória para fallback quando a RPC SQL não está disponível (ex.: testes locais ou pré-migração).
const locksConcorrencia = new Map<string, Promise<void>>();

async function comLockSerial<T>(chave: string, fn: () => Promise<T>): Promise<T> {
  const anterior = locksConcorrencia.get(chave) || Promise.resolve();
  let liberar!: () => void;
  const atual = new Promise<void>((r) => { liberar = r; });
  locksConcorrencia.set(chave, anterior.then(() => atual));
  await anterior;
  try {
    return await fn();
  } finally {
    liberar();
    if (locksConcorrencia.get(chave) === atual) {
      locksConcorrencia.delete(chave);
    }
  }
}

export type ResultadoConsumo = {
  permitido: boolean;
  duplicado: boolean;
  statusHttp: number;
  consumoAtual: number;
  saldoDisponivel: number | null;
  motivo: string;
  erro?: string;
};

/**
 * Contagem persistente e segura no servidor:
 * - Impede duplicação em retries (requestId idempotente)
 * - Impede contorno por chamadas simultâneas (RPC SQL FOR UPDATE ou lock serial)
 * - Respeita limite técnico mesmo com `ilimitado: true`
 * - Nunca apaga dados do usuário quando o limite é alcançado
 * - Espelha contadores diários em `uso_diario` quando aplicável
 */
export async function consumirRecursoSeguro(
  db: SupabaseClient,
  params: {
    planoEfetivo: PlanoEfetivoConta;
    ferramenta: string;
    quantidade?: number;
    requestId?: string | null;
    plataforma?: string | null;
    tetoTecnicoOverride?: number;
  }
): Promise<ResultadoConsumo> {
  const qtd = Math.max(1, Math.floor(params.quantidade ?? 1));
  const ferr = params.planoEfetivo.ferramentas[params.ferramenta];

  if (!ferr) {
    return {
      permitido: false,
      duplicado: false,
      statusHttp: 403,
      consumoAtual: 0,
      saldoDisponivel: 0,
      motivo: 'ferramenta_desconhecida',
      erro: 'Ferramenta não autorizada.',
    };
  }

  if (!plataformaPermitidaNoPlano(params.planoEfetivo, params.plataforma)) {
    return {
      permitido: false,
      duplicado: false,
      statusHttp: 403,
      consumoAtual: ferr.consumo,
      saldoDisponivel: ferr.saldoDisponivel,
      motivo: 'plataforma_nao_incluida',
      erro: 'Seu plano atual não inclui acesso nesta plataforma.',
    };
  }

  // Diferenciação estrita: `visivel: false` apenas oculta na UI; apenas `habilitada: false` bloqueia no servidor.
  if (!ferr.habilitada) {
    return {
      permitido: false,
      duplicado: false,
      statusHttp: 403,
      consumoAtual: ferr.consumo,
      saldoDisponivel: 0,
      motivo: 'ferramenta_desativada',
      erro: 'Esta ferramenta está desativada para a sua conta.',
    };
  }

  const tetoTecnico = params.tetoTecnicoOverride ?? ferr.tetoTecnico;
  const userId = params.planoEfetivo.userId;
  const reqId = params.requestId ? String(params.requestId).trim().slice(0, 120) : null;

  // 1. Caminho preferencial: RPC SQL atômica com FOR UPDATE e tabela de idempotência
  if (typeof (db as unknown as { rpc?: unknown }).rpc === 'function') {
    try {
      const { data, error } = await db.rpc('consumir_limite_ferramenta', {
        p_user_id: userId,
        p_ferramenta: ferr.ferramenta,
        p_periodo_chave: ferr.periodoChave,
        p_unidade: ferr.unidade,
        p_quantidade: qtd,
        p_limite: ferr.quantidade,
        p_ilimitado: ferr.ilimitado,
        p_teto_tecnico: tetoTecnico,
        p_request_id: reqId,
      });

      if (!error && data) {
        const row = (Array.isArray(data) ? data[0] : data) as {
          permitido: boolean;
          duplicado: boolean;
          consumo_atual: number;
          saldo_disponivel: number | null;
          motivo: string;
        };
        if (row) {
          if (row.permitido && !row.duplicado) {
            await espelharUsoDiarioSeAplicavel(db, userId, ferr, qtd);
          }
          return {
            permitido: Boolean(row.permitido),
            duplicado: Boolean(row.duplicado),
            statusHttp: row.permitido ? 200 : 429,
            consumoAtual: Number(row.consumo_atual) || 0,
            saldoDisponivel: row.saldo_disponivel === null || row.saldo_disponivel === undefined ? null : Number(row.saldo_disponivel),
            motivo: String(row.motivo || (row.permitido ? 'ok' : 'limite_ferramenta')),
            erro: row.permitido ? undefined : mensagemLimite(row.motivo, ferr),
          };
        }
      }
    } catch {
      // Fallback controlado abaixo se a função SQL 021 ainda não existir no banco.
    }
  }

  // 2. Fallback serializado para compatibilidade pré-021 e testes locais com mocks
  const lockKey = `${userId}::${ferr.ferramenta}::${ferr.periodoChave}`;
  return comLockSerial(lockKey, async () => {
    if (reqId) {
      try {
        const { data: idem } = await db
          .from('consumo_idempotencia')
          .select('consumo_apos')
          .eq('user_id', userId)
          .eq('ferramenta', ferr.ferramenta)
          .eq('periodo_chave', ferr.periodoChave)
          .eq('request_id', reqId)
          .maybeSingle();
        if (idem) {
          const atual = Number(idem.consumo_apos) || 0;
          const saldo = ferr.ilimitado ? null : (ferr.quantidade === null ? null : Math.max(0, ferr.quantidade - atual));
          return {
            permitido: true,
            duplicado: true,
            statusHttp: 200,
            consumoAtual: atual,
            saldoDisponivel: saldo,
            motivo: 'idempotente',
          };
        }
      } catch { /* segue */ }
    }

    let atual = 0;
    try {
      const { data: row } = await db
        .from('consumo_ferramenta')
        .select('consumo')
        .eq('user_id', userId)
        .eq('ferramenta', ferr.ferramenta)
        .eq('periodo_chave', ferr.periodoChave)
        .maybeSingle();
      if (row && typeof row.consumo === 'number') atual = row.consumo;
    } catch { /* segue */ }

    if (ferr.periodoRenovacao === 'diario' && (ferr.ferramenta === 'ia' || ferr.ferramenta === 'ditado' || ferr.ferramenta === 'voz')) {
      try {
        const { data: uRow } = await db
          .from('uso_diario')
          .select('voz_usos, ia_usos')
          .eq('user_id', userId)
          .eq('dia', ferr.periodoChave)
          .maybeSingle();
        const legado = ferr.ferramenta === 'voz' ? (uRow?.voz_usos || 0) : (uRow?.ia_usos || 0);
        atual = Math.max(atual, Number(legado) || 0);
      } catch { /* segue */ }
    }

    if (tetoTecnico !== null && atual + qtd > tetoTecnico) {
      return {
        permitido: false,
        duplicado: false,
        statusHttp: 429,
        consumoAtual: atual,
        saldoDisponivel: Math.max(0, tetoTecnico - atual),
        motivo: 'limite_tecnico',
        erro: mensagemLimite('limite_tecnico', ferr),
      };
    }

    if (!ferr.ilimitado && ferr.quantidade !== null && atual + qtd > ferr.quantidade) {
      return {
        permitido: false,
        duplicado: false,
        statusHttp: 429,
        consumoAtual: atual,
        saldoDisponivel: Math.max(0, ferr.quantidade - atual),
        motivo: 'limite_ferramenta',
        erro: mensagemLimite('limite_ferramenta', ferr),
      };
    }

    const novo = atual + qtd;
    try {
      await db.from('consumo_ferramenta').upsert(
        {
          user_id: userId,
          ferramenta: ferr.ferramenta,
          periodo_chave: ferr.periodoChave,
          unidade: ferr.unidade,
          consumo: novo,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'user_id,ferramenta,periodo_chave' }
      );
      if (reqId) {
        await db.from('consumo_idempotencia').insert({
          user_id: userId,
          ferramenta: ferr.ferramenta,
          periodo_chave: ferr.periodoChave,
          request_id: reqId,
          quantidade: qtd,
          consumo_apos: novo,
        });
      }
    } catch { /* compatibilidade pré-021 */ }

    await espelharUsoDiarioSeAplicavel(db, userId, ferr, qtd);

    return {
      permitido: true,
      duplicado: false,
      statusHttp: 200,
      consumoAtual: novo,
      saldoDisponivel: ferr.ilimitado ? null : (ferr.quantidade === null ? null : Math.max(0, ferr.quantidade - novo)),
      motivo: 'ok',
    };
  });
}

async function espelharUsoDiarioSeAplicavel(
  db: SupabaseClient,
  userId: string,
  ferr: FerramentaResolvida,
  qtd: number
) {
  if (ferr.periodoRenovacao !== 'diario') return;
  if (ferr.ferramenta !== 'voz' && ferr.ferramenta !== 'ia' && ferr.ferramenta !== 'ditado') return;
  try {
    const { data: uso } = await db
      .from('uso_diario')
      .select('aberturas, minutos_uso, voz_usos, ia_usos, telas')
      .eq('user_id', userId)
      .eq('dia', ferr.periodoChave)
      .maybeSingle();
    await db.from('uso_diario').upsert(
      {
        user_id: userId,
        dia: ferr.periodoChave,
        aberturas: uso?.aberturas || 0,
        minutos_uso: uso?.minutos_uso || 0,
        voz_usos: (uso?.voz_usos || 0) + (ferr.ferramenta === 'voz' ? qtd : 0),
        ia_usos: (uso?.ia_usos || 0) + (ferr.ferramenta === 'ia' || ferr.ferramenta === 'ditado' ? qtd : 0),
        telas: uso?.telas || {},
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'user_id,dia' }
    );
  } catch { /* não interrompe se tabela legada estiver indisponível */ }
}

function mensagemLimite(motivo: string, ferr: FerramentaResolvida): string {
  if (motivo === 'limite_tecnico') {
    return 'Limite técnico de proteção atingido temporariamente. Tente novamente mais tarde.';
  }
  if (ferr.ferramenta === 'voz') {
    return `Você atingiu o limite de ${ferr.quantidade ?? 0} usos de voz neste período. Seus dados continuam salvos.`;
  }
  return `Você atingiu o limite de ${ferr.quantidade ?? 0} ${ferr.unidade} para esta ferramenta neste período. Seus dados continuam salvos.`;
}

// Operações administrativas server-side (reaproveitadas pela futura UI 1.2.9, sempre via service_role após validação admin AAL2)
export async function aplicarCortesiaConta(
  db: SupabaseClient,
  params: {
    userId: string;
    planoCodigo: string;
    permanente: boolean;
    vigenciaFim?: string | null;
    motivo?: string | null;
    origem?: 'cortesia_temporaria' | 'cortesia_permanente' | 'proprietario_app';
    restricoesComerciaisAtivas?: boolean;
  }
): Promise<{ ok: true; assinatura: AssinaturaContaRow } | { ok: false; erro: string }> {
  const catalogo = await listarCatalogoPlanos(db);
  if (!catalogo[params.planoCodigo]) {
    return { ok: false, erro: 'Plano não encontrado no catálogo.' };
  }
  if (!params.permanente && !params.vigenciaFim) {
    return { ok: false, erro: 'Cortesia temporária exige data de término da vigência.' };
  }
  const agoraIso = new Date().toISOString();
  const row: AssinaturaContaRow = {
    user_id: params.userId,
    plano_codigo: params.planoCodigo,
    modalidade_cobranca: 'cortesia',
    origem: params.origem || (params.permanente ? 'cortesia_permanente' : 'cortesia_temporaria'),
    status: 'ativa',
    cortesia: true,
    cortesia_permanente: params.permanente,
    cortesia_motivo: params.motivo || null,
    vigencia_inicio: agoraIso,
    vigencia_fim: params.permanente ? null : (params.vigenciaFim || null),
    restricoes_comerciais_ativas: params.restricoesComerciaisAtivas ?? true,
    concede_admin: false,
  };
  const { error } = await db.from('assinaturas_conta').upsert(row, { onConflict: 'user_id' });
  if (error) return { ok: false, erro: 'Não foi possível salvar a cortesia da conta.' };
  return { ok: true, assinatura: row };
}

export async function trocarPlanoConta(
  db: SupabaseClient,
  params: {
    userId: string;
    planoCodigo: string;
    modalidadeCobranca?: ModalidadeCobranca;
    vigenciaFim?: string | null;
    restricoesComerciaisAtivas?: boolean;
  }
): Promise<{ ok: true; assinatura: AssinaturaContaRow } | { ok: false; erro: string }> {
  const catalogo = await listarCatalogoPlanos(db);
  const plano = catalogo[params.planoCodigo];
  if (!plano) return { ok: false, erro: 'Plano não encontrado no catálogo.' };

  const row: AssinaturaContaRow = {
    user_id: params.userId,
    plano_codigo: plano.codigo,
    modalidade_cobranca: params.modalidadeCobranca || plano.modalidadeCobranca,
    origem: plano.modalidadeCobranca === 'trial' ? 'trial' : 'assinatura_futura',
    status: 'ativa',
    cortesia: false,
    cortesia_permanente: false,
    cortesia_motivo: null,
    vigencia_inicio: new Date().toISOString(),
    vigencia_fim: params.vigenciaFim ?? null,
    restricoes_comerciais_ativas: params.restricoesComerciaisAtivas ?? true,
    concede_admin: false,
  };
  const { error } = await db.from('assinaturas_conta').upsert(row, { onConflict: 'user_id' });
  if (error) return { ok: false, erro: 'Não foi possível atualizar o plano da conta.' };
  return { ok: true, assinatura: row };
}

export async function definirExcecaoFerramenta(
  db: SupabaseClient,
  excecao: ExcecaoFerramentaRow
): Promise<{ ok: true } | { ok: false; erro: string }> {
  const { error } = await db.from('conta_permissoes_ferramenta').upsert(
    {
      ...excecao,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'user_id,ferramenta' }
  );
  if (error) return { ok: false, erro: 'Não foi possível salvar a exceção da ferramenta.' };
  return { ok: true };
}

export async function restaurarPadraoFerramenta(
  db: SupabaseClient,
  userId: string,
  ferramenta: string
): Promise<{ ok: true } | { ok: false; erro: string }> {
  const { error } = await db
    .from('conta_permissoes_ferramenta')
    .delete()
    .eq('user_id', userId)
    .eq('ferramenta', ferramenta);
  if (error) return { ok: false, erro: 'Não foi possível restaurar o padrão da ferramenta.' };
  return { ok: true };
}
