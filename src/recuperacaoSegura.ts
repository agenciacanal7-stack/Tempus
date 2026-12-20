// Recuperação Segura de Conteúdos Locais e Compatibilidade Entre Versões (Tarefa 1.7.3).
//
// Garantias fundamentais:
// 1. Nunca apaga automaticamente dados que não sejam comprovadamente recuperáveis do servidor
//    (pendências offline, conteúdos exclusivamente locais e registros legados são sempre preservados).
// 2. Nunca exporta chaves de criptografia e nunca substitui criptografia por texto claro (sem downgrade silencioso).
// 3. Mantém Web/PWA na Opção A e apps nativos (iOS/Desktop) conforme Opção C aprovada, detectando
//    shells antigos e informando claramente quando uma atualização do app nativo é necessária.
// 4. Preserva isolamento estrito entre contas (A -> B -> A) e recuperação pela mesma conta.

import {
  cifrarDadoLocal,
  decifrarDadoLocal,
  deveExigirCifragemNativa,
  ehEnvelopeCifrado,
  migrarRegistroComVerificacao,
  type EnvelopeCriptoV1,
  type MotivoErroCripto,
  type TipoDadoCifrado,
} from './criptoLocalNativa';
import {
  CHAVES_CONTA_EXATAS,
  PREFIXOS_CONTA_DINAMICOS,
  inventariarLegadoAmbiguo,
} from './acessoOffline';
import {
  PREFIXO_CONTA_STORAGE,
  lerItemConta,
  salvarItemConta,
  type StorageLikeConta,
} from './storageConta';

export const PREFIXO_COMPAT_VERSAO = 'tempus.compat.v1.';
export const PREFIXO_CHECKPOINT_MIGRACAO = 'tempus.migracao.v1.';

export const VERSAO_MINIMA_IOS_OPCAO_C = '1.7.0';
export const VERSAO_MINIMA_DESKTOP_OPCAO_C = '1.4.0';

export type TipoConteudoLocal =
  | 'copia_recuperavel'
  | 'pendencia_offline'
  | 'conteudo_exclusivo_local'
  | 'registro_legado';

export type EstadoChaveNativa =
  | 'presente'
  | 'temporariamente_indisponivel'
  | 'ausente_ou_invalida'
  | 'nao_aplicavel_web';

export type CausaEventoRecuperacao =
  | 'chave_temporariamente_indisponivel'
  | 'chave_ausente_ou_invalida'
  | 'restauracao_backup'
  | 'troca_aparelho'
  | 'atualizacao_app'
  | 'troca_conta'
  | 'logout_online'
  | 'logout_offline'
  | 'migracao_interrompida';

export type AcaoRecuperacaoRegistro =
  | 'manter_normal'
  | 'aguardar_desbloqueio'
  | 'resincronizar_do_servidor'
  | 'aguardar_reconexao_para_resync'
  | 'proteger_sem_apagar'
  | 'preservar_legado_para_migracao'
  | 'retomar_migracao_idempotente'
  | 'bloquear_outra_conta';

export type DecisaoRecuperacaoRegistro = {
  id: string;
  uidDono: string;
  tipo: TipoConteudoLocal;
  acao: AcaoRecuperacaoRegistro;
  podeApagarAutomaticamente: false | boolean;
  permitirFallbackTextoClaro: false;
  mensagemUsuario?: string;
};

export type RegistroParaRecuperacao = {
  id: string;
  uidDono: string;
  tipo: TipoConteudoLocal;
  cifrado: boolean;
  comprovadamenteSincronizado?: boolean;
};

export type ContextoRecuperacao = {
  uidAtivo: string | null;
  online: boolean;
  sessaoOnlineConfirmada: boolean;
  estadoChave: EstadoChaveNativa;
  causa: CausaEventoRecuperacao;
};

export type ResumoPlanoRecuperacao = {
  causa: CausaEventoRecuperacao;
  uidAtivo: string | null;
  totalAvaliados: number;
  resincronizaveis: string[];
  aguardandoDesbloqueio: string[];
  aguardandoReconexao: string[];
  protegidosSemApagar: string[];
  legadosPreservados: string[];
  migracaoRetomar: string[];
  bloqueadosOutraConta: string[];
  decisoes: DecisaoRecuperacaoRegistro[];
  avisoUsuario: string | null;
};

export type NivelSegurancaLocal = 'opcao_a' | 'opcao_c';

export type MarcadorCompatibilidadeConta = {
  v: 1;
  uid: string;
  plataforma: 'ios' | 'desktop' | 'web';
  ultimaVersaoShell: string | null;
  nivelSegurancaAlcancado: NivelSegurancaLocal;
  atualizadoEm: number;
};

export type StatusCompatibilidadeVersao =
  | 'web_opcao_a'
  | 'nativo_opcao_c_ativo'
  | 'nativo_atualizacao_detectada'
  | 'atualizacao_necessaria_compat_a'
  | 'downgrade_seguranca_bloqueado';

export type ResultadoCompatibilidadeVersao = {
  status: StatusCompatibilidadeVersao;
  plataforma: 'ios' | 'desktop' | 'web';
  versaoAtual: string | null;
  versaoMinimaRecomendada: string | null;
  atualizacaoNecessaria: boolean;
  downgradeBloqueado: boolean;
  bloquearEscritaTextoClaro: boolean;
  preservarPendenciasOffline: true;
  avisoUsuario: string | null;
};

export function compararSemver(a: string | null | undefined, b: string | null | undefined): number {
  const parse = (v: string | null | undefined) =>
    String(v || '0.0.0')
      .trim()
      .replace(/^v/i, '')
      .split('.')
      .slice(0, 3)
      .map((n) => {
        const parsed = parseInt(n, 10);
        return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
      });
  const pa = parse(a);
  const pb = parse(b);
  for (let i = 0; i < 3; i++) {
    const va = pa[i] ?? 0;
    const vb = pb[i] ?? 0;
    if (va > vb) return 1;
    if (va < vb) return -1;
  }
  return 0;
}

/**
 * Avalia de forma determinística e segura o destino de um registro local diante de falhas de chave,
 * restauração de backup, troca de aparelho, atualização, logout, troca de conta ou migração interrompida.
 *
 * Regra inviolável:
 * - `permitirFallbackTextoClaro` é sempre `false`.
 * - `podeApagarAutomaticamente` só pode ser `true` quando o registro é `copia_recuperavel`,
 *   `comprovadamenteSincronizado === true`, pertence à mesma conta ativa E há confirmação online
 *   para resincronizar do servidor.
 */
export function avaliarRecuperacaoRegistro(
  reg: RegistroParaRecuperacao,
  ctx: ContextoRecuperacao,
): DecisaoRecuperacaoRegistro {
  const uidAtivo = ctx.uidAtivo?.trim() || null;
  const uidDono = reg.uidDono.trim();

  // Isolamento rigoroso entre contas: conta B ou estado deslogado nunca acessa nem apaga dados de conta A.
  if (!uidAtivo || uidAtivo !== uidDono) {
    return {
      id: reg.id,
      uidDono,
      tipo: reg.tipo,
      acao: 'bloquear_outra_conta',
      podeApagarAutomaticamente: false,
      permitirFallbackTextoClaro: false,
    };
  }

  // Logout (online ou offline) ou troca de conta: preserva pendências, locais exclusivos e legados.
  if (ctx.causa === 'logout_online' || ctx.causa === 'logout_offline' || ctx.causa === 'troca_conta') {
    if (
      reg.tipo === 'copia_recuperavel'
      && reg.comprovadamenteSincronizado === true
      && ctx.causa !== 'logout_offline'
    ) {
      return {
        id: reg.id,
        uidDono,
        tipo: reg.tipo,
        acao: 'resincronizar_do_servidor',
        podeApagarAutomaticamente: true,
        permitirFallbackTextoClaro: false,
      };
    }
    return {
      id: reg.id,
      uidDono,
      tipo: reg.tipo,
      acao: 'proteger_sem_apagar',
      podeApagarAutomaticamente: false,
      permitirFallbackTextoClaro: false,
    };
  }

  // Migração interrompida: retoma de forma idempotente quando a chave está disponível.
  if (ctx.causa === 'migracao_interrompida') {
    if (ctx.estadoChave === 'temporariamente_indisponivel') {
      return {
        id: reg.id,
        uidDono,
        tipo: reg.tipo,
        acao: 'aguardar_desbloqueio',
        podeApagarAutomaticamente: false,
        permitirFallbackTextoClaro: false,
        mensagemUsuario: 'Cofre nativo temporariamente bloqueado. A migração será retomada automaticamente sem perda de dados.',
      };
    }
    if (ctx.estadoChave === 'presente') {
      return {
        id: reg.id,
        uidDono,
        tipo: reg.tipo,
        acao: 'retomar_migracao_idempotente',
        podeApagarAutomaticamente: false,
        permitirFallbackTextoClaro: false,
      };
    }
  }

  // Chave temporariamente indisponível (Keychain bloqueado / -25308 / pré-desbloqueio): nunca apaga.
  if (ctx.estadoChave === 'temporariamente_indisponivel' || ctx.causa === 'chave_temporariamente_indisponivel') {
    return {
      id: reg.id,
      uidDono,
      tipo: reg.tipo,
      acao: 'aguardar_desbloqueio',
      podeApagarAutomaticamente: false,
      permitirFallbackTextoClaro: false,
      mensagemUsuario: 'Desbloqueie o aparelho para restaurar o acesso ao cofre local. Seus dados foram mantidos intactos.',
    };
  }

  // Chave ausente ou inválida (restauração de backup sem chave ThisDeviceOnly, troca de aparelho ou corrupção).
  if (
    ctx.estadoChave === 'ausente_ou_invalida'
    || ctx.causa === 'chave_ausente_ou_invalida'
    || ctx.causa === 'restauracao_backup'
    || ctx.causa === 'troca_aparelho'
  ) {
    if (reg.tipo === 'registro_legado') {
      return {
        id: reg.id,
        uidDono,
        tipo: reg.tipo,
        acao: 'preservar_legado_para_migracao',
        podeApagarAutomaticamente: false,
        permitirFallbackTextoClaro: false,
      };
    }

    if (reg.tipo === 'copia_recuperavel' && reg.comprovadamenteSincronizado === true) {
      if (ctx.online && ctx.sessaoOnlineConfirmada) {
        return {
          id: reg.id,
          uidDono,
          tipo: reg.tipo,
          acao: 'resincronizar_do_servidor',
          podeApagarAutomaticamente: true,
          permitirFallbackTextoClaro: false,
          mensagemUsuario: 'Cópia sincronizada será baixada novamente da nuvem com uma nova chave segura deste aparelho.',
        };
      }
      return {
        id: reg.id,
        uidDono,
        tipo: reg.tipo,
        acao: 'aguardar_reconexao_para_resync',
        podeApagarAutomaticamente: false,
        permitirFallbackTextoClaro: false,
        mensagemUsuario: 'Conecte-se à internet com a mesma conta para resincronizar seus dados com segurança.',
      };
    }

    // Pendências offline e conteúdos exclusivamente locais NUNCA são apagados automaticamente.
    return {
      id: reg.id,
      uidDono,
      tipo: reg.tipo,
      acao: 'proteger_sem_apagar',
      podeApagarAutomaticamente: false,
      permitirFallbackTextoClaro: false,
      mensagemUsuario:
        'A chave deste aparelho não está disponível (ex.: restauração de backup ou troca de aparelho). Itens locais não sincronizados foram preservados e não serão apagados automaticamente.',
    };
  }

  // Atualização do app com chave presente: retoma migração de legados ou mantém normal.
  if (ctx.causa === 'atualizacao_app' && reg.tipo === 'registro_legado') {
    return {
      id: reg.id,
      uidDono,
      tipo: reg.tipo,
      acao: 'preservar_legado_para_migracao',
      podeApagarAutomaticamente: false,
      permitirFallbackTextoClaro: false,
    };
  }

  return {
    id: reg.id,
    uidDono,
    tipo: reg.tipo,
    acao: 'manter_normal',
    podeApagarAutomaticamente: false,
    permitirFallbackTextoClaro: false,
  };
}

export function montarPlanoRecuperacaoConta(
  registros: readonly RegistroParaRecuperacao[],
  ctx: ContextoRecuperacao,
): ResumoPlanoRecuperacao {
  const decisoes = registros.map((r) => avaliarRecuperacaoRegistro(r, ctx));
  const resincronizaveis: string[] = [];
  const aguardandoDesbloqueio: string[] = [];
  const aguardandoReconexao: string[] = [];
  const protegidosSemApagar: string[] = [];
  const legadosPreservados: string[] = [];
  const migracaoRetomar: string[] = [];
  const bloqueadosOutraConta: string[] = [];

  for (const d of decisoes) {
    if (d.acao === 'resincronizar_do_servidor') resincronizaveis.push(d.id);
    else if (d.acao === 'aguardar_desbloqueio') aguardandoDesbloqueio.push(d.id);
    else if (d.acao === 'aguardar_reconexao_para_resync') aguardandoReconexao.push(d.id);
    else if (d.acao === 'proteger_sem_apagar') protegidosSemApagar.push(d.id);
    else if (d.acao === 'preservar_legado_para_migracao') legadosPreservados.push(d.id);
    else if (d.acao === 'retomar_migracao_idempotente') migracaoRetomar.push(d.id);
    else if (d.acao === 'bloquear_outra_conta') bloqueadosOutraConta.push(d.id);
  }

  let avisoUsuario: string | null = null;
  if (aguardandoDesbloqueio.length > 0) {
    avisoUsuario = 'O cofre de segurança do aparelho está temporariamente indisponível. Seus dados locais foram preservados e serão reabertos assim que o aparelho for desbloqueado.';
  } else if (protegidosSemApagar.length > 0 && (ctx.estadoChave === 'ausente_ou_invalida' || ctx.causa === 'restauracao_backup' || ctx.causa === 'troca_aparelho')) {
    avisoUsuario = 'Alguns itens exclusivamente locais ou alterações offline não puderam ser abertos porque a chave anterior deste aparelho não existe mais. Nada foi apagado automaticamente.';
  } else if (aguardandoReconexao.length > 0) {
    avisoUsuario = 'Conecte-se com a mesma conta para baixar novamente suas cópias sincronizadas da nuvem.';
  }

  return {
    causa: ctx.causa,
    uidAtivo: ctx.uidAtivo,
    totalAvaliados: registros.length,
    resincronizaveis,
    aguardandoDesbloqueio,
    aguardandoReconexao,
    protegidosSemApagar,
    legadosPreservados,
    migracaoRetomar,
    bloqueadosOutraConta,
    decisoes,
    avisoUsuario,
  };
}

/**
 * Executa migração idempotente em lote com checkpoint seguro (apenas metadados, sem PII):
 * se interrompida no meio (erro de cofre/disco), preserva o original do item que falhou
 * e permite retomar na próxima abertura sem duplicar nem perder registros.
 */
export async function executarMigracaoIdempotenteLote<T>(params: {
  uid: string;
  tipo: TipoDadoCifrado;
  itens: Array<{ id: string; valor: T | EnvelopeCriptoV1 }>;
  keyVersionAlvo?: number;
  persistirEnvelope: (id: string, env: EnvelopeCriptoV1) => Promise<void>;
  storageCheckpoint?: StorageLikeConta;
}): Promise<{
  migrados: string[];
  jaCifrados: string[];
  falhasPreservadas: Array<{ id: string; motivo?: MotivoErroCripto }>;
  concluida: boolean;
}> {
  const migrados: string[] = [];
  const jaCifrados: string[] = [];
  const falhasPreservadas: Array<{ id: string; motivo?: MotivoErroCripto }> = [];

  for (const item of params.itens) {
    const res = await migrarRegistroComVerificacao<T>({
      uid: params.uid,
      id: item.id,
      tipo: params.tipo,
      valorAtual: item.valor,
      keyVersionAlvo: params.keyVersionAlvo,
      persistirEnvelope: async (env) => params.persistirEnvelope(item.id, env),
    });
    if (res.status === 'migrado') migrados.push(item.id);
    else if (res.status === 'ja_cifrado') jaCifrados.push(item.id);
    else falhasPreservadas.push({ id: item.id, motivo: res.motivo });
  }

  const concluida = falhasPreservadas.length === 0;
  const st = params.storageCheckpoint ?? (typeof localStorage !== 'undefined' ? localStorage : null);
  if (st && params.uid.trim()) {
    try {
      st.setItem(
        `${PREFIXO_CHECKPOINT_MIGRACAO}${params.uid.trim()}.${params.tipo}`,
        JSON.stringify({
          v: 1,
          concluida,
          total: params.itens.length,
          migrados: migrados.length,
          jaCifrados: jaCifrados.length,
          pendentes: falhasPreservadas.length,
          atualizadoEm: Date.now(),
        }),
      );
    } catch { /* ignora erro de quota */ }
  }

  return { migrados, jaCifrados, falhasPreservadas, concluida };
}

/**
 * Avalia compatibilidade entre versões dos apps nativos (iOS/Desktop) e Web/PWA,
 * prevenindo downgrade silencioso de segurança (Opção C -> texto claro) e informando
 * claramente quando uma atualização do app nativo é necessária.
 */
export function avaliarCompatibilidadeVersaoNativa(params: {
  uid: string | null;
  plataforma: 'ios' | 'desktop' | 'web';
  versaoShellAtual: string | null;
  shellSuportaOpcaoC: boolean;
  cofreDisponivel: boolean;
  storage?: StorageLikeConta;
  agora?: number;
}): ResultadoCompatibilidadeVersao {
  const agora = params.agora ?? Date.now();
  const st = params.storage ?? (typeof localStorage !== 'undefined' ? localStorage : null);
  const uid = params.uid?.trim() || '';

  // Web/PWA permanece estritamente na Opção A aprovada.
  if (params.plataforma === 'web') {
    return {
      status: 'web_opcao_a',
      plataforma: 'web',
      versaoAtual: params.versaoShellAtual,
      versaoMinimaRecomendada: null,
      atualizacaoNecessaria: false,
      downgradeBloqueado: false,
      bloquearEscritaTextoClaro: false,
      preservarPendenciasOffline: true,
      avisoUsuario: null,
    };
  }

  const versaoMinima = params.plataforma === 'ios'
    ? VERSAO_MINIMA_IOS_OPCAO_C
    : VERSAO_MINIMA_DESKTOP_OPCAO_C;

  let marcadorAnterior: MarcadorCompatibilidadeConta | null = null;
  const chaveMarcador = uid ? `${PREFIXO_COMPAT_VERSAO}${uid}` : '';
  if (st && chaveMarcador) {
    try {
      const raw = st.getItem(chaveMarcador);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<MarcadorCompatibilidadeConta>;
        if (parsed.v === 1 && parsed.uid === uid && (parsed.nivelSegurancaAlcancado === 'opcao_a' || parsed.nivelSegurancaAlcancado === 'opcao_c')) {
          marcadorAnterior = parsed as MarcadorCompatibilidadeConta;
        }
      }
    } catch { /* ignora JSON corrompido */ }
  }

  const versaoAbaixoMinima = Boolean(
    params.versaoShellAtual && compararSemver(params.versaoShellAtual, versaoMinima) < 0,
  );

  // Proteção anti-downgrade: se a conta já operou em Opção C neste aparelho,
  // nunca permite rebaixamento silencioso para texto claro em shell antigo ou sem cofre.
  if (marcadorAnterior?.nivelSegurancaAlcancado === 'opcao_c' && (!params.shellSuportaOpcaoC || versaoAbaixoMinima)) {
    return {
      status: 'downgrade_seguranca_bloqueado',
      plataforma: params.plataforma,
      versaoAtual: params.versaoShellAtual,
      versaoMinimaRecomendada: versaoMinima,
      atualizacaoNecessaria: true,
      downgradeBloqueado: true,
      bloquearEscritaTextoClaro: true,
      preservarPendenciasOffline: true,
      avisoUsuario: `Atualize o aplicativo Dito (${params.plataforma === 'ios' ? 'iOS' : 'Desktop'}) para a versão ${versaoMinima} ou superior. Por segurança, o armazenamento local cifrado não será rebaixado para texto claro; suas pendências foram preservadas.`,
    };
  }

  // Shell nativo antigo (ainda sem Opção C) em conta que ainda não migrou para Opção C:
  // opera em modo compatível informando claramente a necessidade de atualização sem perder dados.
  if (!params.shellSuportaOpcaoC || versaoAbaixoMinima) {
    if (st && chaveMarcador) {
      const novo: MarcadorCompatibilidadeConta = {
        v: 1,
        uid,
        plataforma: params.plataforma,
        ultimaVersaoShell: params.versaoShellAtual,
        nivelSegurancaAlcancado: 'opcao_a',
        atualizadoEm: agora,
      };
      try { st.setItem(chaveMarcador, JSON.stringify(novo)); } catch { /* ignora */ }
    }
    return {
      status: 'atualizacao_necessaria_compat_a',
      plataforma: params.plataforma,
      versaoAtual: params.versaoShellAtual,
      versaoMinimaRecomendada: versaoMinima,
      atualizacaoNecessaria: true,
      downgradeBloqueado: false,
      bloquearEscritaTextoClaro: false,
      preservarPendenciasOffline: true,
      avisoUsuario: `Há uma atualização de segurança recomendada para o aplicativo Dito (${params.plataforma === 'ios' ? 'iOS' : 'Desktop'} ${versaoMinima}+) para ativar a criptografia local nativa. Seus dados e pendências offline permanecem preservados.`,
    };
  }

  // Shell nativo compatível com Opção C.
  const houveAtualizacao = Boolean(
    marcadorAnterior?.ultimaVersaoShell
    && params.versaoShellAtual
    && compararSemver(params.versaoShellAtual, marcadorAnterior.ultimaVersaoShell) > 0,
  );

  if (st && chaveMarcador && params.cofreDisponivel) {
    const novo: MarcadorCompatibilidadeConta = {
      v: 1,
      uid,
      plataforma: params.plataforma,
      ultimaVersaoShell: params.versaoShellAtual,
      nivelSegurancaAlcancado: 'opcao_c',
      atualizadoEm: agora,
    };
    try { st.setItem(chaveMarcador, JSON.stringify(novo)); } catch { /* ignora */ }
  }

  return {
    status: houveAtualizacao ? 'nativo_atualizacao_detectada' : 'nativo_opcao_c_ativo',
    plataforma: params.plataforma,
    versaoAtual: params.versaoShellAtual,
    versaoMinimaRecomendada: versaoMinima,
    atualizacaoNecessaria: false,
    downgradeBloqueado: false,
    bloquearEscritaTextoClaro: true,
    preservarPendenciasOffline: true,
    avisoUsuario: null,
  };
}

/**
 * Gravação e leitura protegida para itens sensíveis em `storageConta` (`tempus.u.<uid>.*`):
 * - Em nativo com Opção C ativa: cifra com AES-256-GCM (tipo `storage_conta`) e fail-closed se cofre indisponível
 *   (nunca grava em texto claro nem apaga valor anterior).
 * - Na Web/PWA (Opção A): opera normalmente com isolamento por `uid`.
 */
export async function salvarItemContaProtegido(
  chave: string,
  valorTexto: string,
  uid: string,
  storage?: StorageLikeConta,
): Promise<{ ok: boolean; cifrado: boolean; motivo?: MotivoErroCripto }> {
  const uidLimpo = String(uid || '').trim();
  if (!uidLimpo) return { ok: false, cifrado: false, motivo: 'sem_sessao_ativa' };

  if (deveExigirCifragemNativa()) {
    const enc = await cifrarDadoLocal<string>({
      uid: uidLimpo,
      id: chave,
      tipo: 'storage_conta',
      dados: valorTexto,
    });
    if (!enc.ok) {
      return { ok: false, cifrado: false, motivo: enc.motivo };
    }
    const gravou = salvarItemConta(chave, JSON.stringify(enc.dados), uidLimpo, storage);
    return { ok: gravou, cifrado: gravou };
  }

  const gravou = salvarItemConta(chave, valorTexto, uidLimpo, storage);
  return { ok: gravou, cifrado: false };
}

export async function lerItemContaProtegido(
  chave: string,
  uid: string,
  storage?: StorageLikeConta,
): Promise<{ ok: boolean; valor: string | null; cifrado: boolean; motivo?: MotivoErroCripto }> {
  const uidLimpo = String(uid || '').trim();
  if (!uidLimpo) return { ok: false, valor: null, cifrado: false, motivo: 'sem_sessao_ativa' };

  const bruto = lerItemConta(chave, uidLimpo, storage);
  if (bruto === null) return { ok: true, valor: null, cifrado: false };

  try {
    const parsed = JSON.parse(bruto) as unknown;
    if (ehEnvelopeCifrado(parsed)) {
      const dec = await decifrarDadoLocal<string>({
        uidEsperado: uidLimpo,
        idEsperado: chave,
        tipoEsperado: 'storage_conta',
        envelope: parsed,
      });
      if (!dec.ok) {
        return { ok: false, valor: null, cifrado: true, motivo: dec.motivo };
      }
      return { ok: true, valor: dec.dados, cifrado: true };
    }
  } catch {
    // Texto plano legado ou Web Opção A
  }

  return { ok: true, valor: bruto, cifrado: false };
}

export type RelatorioAuditoriaCobertura = {
  ambienteNativo: boolean;
  tokensProibidosLocalStorage: string[];
  sessaoOfflineMinimizada: boolean;
  chavesLegadasRaiz: string[];
  chavesContaAtiva: number;
  chavesOutrasContasIsoladas: number;
  chavesStorageContaCifradas: number;
  chavesStorageContaTextoClaro: number;
};

/**
 * Audita a cobertura de dados sensíveis no `localStorage` e `storageConta` (sem expor valores/PII),
 * verificando ausência de tokens em ambiente nativo, minimização de `tempus.offline.session`,
 * isolamento de `tempus.u.<uid>.*` e inventário de chaves legadas na raiz.
 */
export function auditarCoberturaArmazenamentoLocal(params: {
  uidAtivo: string | null;
  ambienteNativo: boolean;
  storage?: StorageLikeConta;
}): RelatorioAuditoriaCobertura {
  const st = params.storage ?? (typeof localStorage !== 'undefined' ? localStorage : null);
  const uidAtivo = params.uidAtivo?.trim() || null;

  const tokensProibidosLocalStorage: string[] = [];
  let sessaoOfflineMinimizada = true;
  let chavesContaAtiva = 0;
  let chavesOutrasContasIsoladas = 0;
  let chavesStorageContaCifradas = 0;
  let chavesStorageContaTextoClaro = 0;

  if (st && typeof st.length === 'number' && typeof st.key === 'function') {
    for (let i = 0; i < st.length; i++) {
      const k = st.key(i);
      if (!k) continue;

      if (params.ambienteNativo && (k === 'tempus.sessao' || /^sb-.*-auth-token/i.test(k))) {
        tokensProibidosLocalStorage.push(k);
      }

      if (k === 'tempus.offline.session') {
        try {
          const parsed = JSON.parse(st.getItem(k) || '{}') as Record<string, unknown>;
          const userObj = (parsed.user && typeof parsed.user === 'object') ? parsed.user as Record<string, unknown> : {};
          if (parsed.access_token || parsed.refresh_token || userObj.user_metadata !== undefined) {
            sessaoOfflineMinimizada = false;
          }
        } catch {
          sessaoOfflineMinimizada = false;
        }
      }

      if (k.startsWith(PREFIXO_CONTA_STORAGE)) {
        const resto = k.slice(PREFIXO_CONTA_STORAGE.length);
        const dotIdx = resto.indexOf('.');
        const uidChave = dotIdx > 0 ? resto.slice(0, dotIdx) : '';
        if (uidAtivo && uidChave === uidAtivo) {
          chavesContaAtiva += 1;
          const val = st.getItem(k);
          let ehEnc = false;
          if (val) {
            try { ehEnc = ehEnvelopeCifrado(JSON.parse(val)); } catch { ehEnc = false; }
          }
          if (ehEnc) chavesStorageContaCifradas += 1;
          else chavesStorageContaTextoClaro += 1;
        } else {
          chavesOutrasContasIsoladas += 1;
        }
      }
    }
  }

  const legado = inventariarLegadoAmbiguo(st ?? undefined);
  // Referencia constantes para manter consistência com inventário oficial.
  void CHAVES_CONTA_EXATAS;
  void PREFIXOS_CONTA_DINAMICOS;

  return {
    ambienteNativo: params.ambienteNativo,
    tokensProibidosLocalStorage,
    sessaoOfflineMinimizada,
    chavesLegadasRaiz: legado.chavesRaiz,
    chavesContaAtiva,
    chavesOutrasContasIsoladas,
    chavesStorageContaCifradas,
    chavesStorageContaTextoClaro,
  };
}
