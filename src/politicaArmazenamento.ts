// Política de Classificação, Limpeza Segura (Opção A), TTL (M2) e Inventário de Legados (M1) — Tarefa 1.6.3.
//
// Princípios obrigatórios:
// 1. Classificação explícita em 5 categorias:
//    - copia_recuperavel: cópia de leitura comprovadamente sincronizada com o servidor.
//    - pendencia: fila offline ou edição local ainda não confirmada no servidor.
//    - local_unico: conteúdo privado que existe apenas no aparelho (nunca removido no logout/TTL).
//    - preferencia_aparelho: preferência pública do dispositivo sem conteúdo privado.
//    - legado_ambiguo: chave solta sem uid na raiz ou quarentena anterior (bloqueada, nunca migrada por ultimo_uid, nunca purgada).
// 2. Fila vazia NUNCA é tratada sozinha como prova de sincronização: exige metadado explícito
//    de confirmação do servidor + ausência de pendência para a tabela/conta.
// 3. TTL aplica-se EXCLUSIVAMENTE a `copia_recuperavel` comprovadamente sincronizada.
// 4. Sem promessa de apagamento físico em disco (zero bytes) no navegador/SO.

import {
  CHAVES_CONTA_EXATAS,
  PREFIXOS_CONTA_DINAMICOS,
  inventariarLegadoAmbiguo,
  type StorageLike,
} from './acessoOffline';
import {
  PREFIXO_CONTA_STORAGE,
  PREFIXO_QUARENTENA_LEGADO,
  chavePorConta,
  type StorageLikeConta,
} from './storageConta';

export type CategoriaArmazenamento =
  | 'copia_recuperavel'
  | 'pendencia'
  | 'local_unico'
  | 'preferencia_aparelho'
  | 'legado_ambiguo';

export type TabelaCacheConhecida = 'tasks' | 'xp_events' | 'events' | 'settings' | 'itens' | 'cuidados_log';

export type MetadadoSincronizacaoCache = {
  v: 1;
  uid: string;
  chave: string;
  tabela: TabelaCacheConhecida | null;
  sincronizadoComServidor: boolean;
  origem: 'servidor' | 'local_otimista';
  sincronizadoEm: number | null;
  atualizadoEm: number;
};

// TTL aplicado EXCLUSIVAMENTE a cópias de leitura comprovadamente sincronizadas e recuperáveis (M2).
export const TTL_CACHE_RECUPERAVEL_MS = 14 * 24 * 60 * 60 * 1000; // 14 dias
export const PREFIXO_META_SYNC_CACHE = '__dito_meta_sync__:';
export const CHAVE_META_SETTINGS_SYNC = 'tempus.meta.settings.sync';

// Chaves de preferência pública do aparelho (sem conteúdo privado de usuário).
export const CHAVES_PREFERENCIA_APARELHO = new Set<string>([
  'tempus.idioma',
  'tempus.icones',
  'tempus.corIcone',
  'tempus.ajustes',
  'tempus.antesCalmo',
  'tempus.som',
  'tempus.sloganAnimado',
]);

// Chaves no storageConta que possuem espelho no servidor (podem ser recuperadas quando comprovadamente sincronizadas).
export const CHAVES_STORAGE_CONTA_RECUPERAVEIS = new Set<string>([
  'tempus.settings',
]);

// Chaves explicitamente locais-únicas (nunca apagadas em logout/troca nem por TTL).
export const CHAVES_LOCAL_UNICO_EXATAS = new Set<string>([
  'tempus.ansiedade',
  'tempus.ansiedade.slots',
  'tempus.ansiedade.frases',
  'tempus.coach',
  'tempus.audiododia',
  'tempus.agua',
  'tempus.agua.coach',
  'tempus.agua.hoje',
  'tempus.pausas',
  'tempus.foco',
  'tempus.foco.padrao60',
  'tempus.diaEncerrado',
  'tempus.antes',
  'tempus.frases.agora',
  'tempus.diaRuim',
  'tempus.cuidados.soneca',
  'tempus.remedios.tomados',
  'tempus.gaveta.ia',
  'tempus.mare',
  'tempus.reacoes',
  'tempus.fimdia',
  'tempus.ia',
  'tempus.leitura',
  'tempus.nav',
  'tempus.agenda',
  'tempus.ditado',
  'tempus.musica',
  'tempus.musica.fita',
  'tempus.ninho',
  'tempus.nivelFesta',
  'tempus.aviso_visto',
  'tempus.mini.fechada',
  'tempus.push',
  'tempus.ntfy',
  'tempus.ntfy.on',
  'tempus.device',
]);

export function inferirTabelaDeChaveCache(chave: string): {
  uid: string | null;
  tabela: TabelaCacheConhecida | null;
} {
  const idx = chave.indexOf(':');
  if (idx <= 0) return { uid: null, tabela: null };
  const uid = chave.slice(0, idx).trim();
  const resto = chave.slice(idx + 1);
  if (!uid || !resto) return { uid: null, tabela: null };
  if (resto === 'tasks') return { uid, tabela: 'tasks' };
  if (resto === 'xp') return { uid, tabela: 'xp_events' };
  if (resto === 'events') return { uid, tabela: 'events' };
  if (resto === 'cuidados_log' || resto.startsWith('cuidados:')) return { uid, tabela: 'cuidados_log' };
  if (resto.startsWith('itens:') || resto.startsWith('itens_')) return { uid, tabela: 'itens' };
  return { uid, tabela: null };
}

export function classificarChaveLocalStorage(chaveCompleta: string): CategoriaArmazenamento {
  const k = String(chaveCompleta || '').trim();
  if (!k) return 'legado_ambiguo';
  if (k.startsWith(PREFIXO_QUARENTENA_LEGADO)) return 'legado_ambiguo';
  if (CHAVES_PREFERENCIA_APARELHO.has(k)) return 'preferencia_aparelho';

  if (k.startsWith(PREFIXO_CONTA_STORAGE)) {
    const semPref = k.slice(PREFIXO_CONTA_STORAGE.length);
    const ponto = semPref.indexOf('.');
    const subChave = ponto > 0 ? semPref.slice(ponto + 1) : '';
    if (CHAVES_STORAGE_CONTA_RECUPERAVEIS.has(subChave)) return 'copia_recuperavel';
    return 'local_unico';
  }

  if (
    CHAVES_CONTA_EXATAS.includes(k)
    || PREFIXOS_CONTA_DINAMICOS.some((pref) => k.startsWith(pref))
  ) {
    return 'legado_ambiguo';
  }

  return 'preferencia_aparelho';
}

export function classificarEntradaCache(
  chave: string,
  meta: MetadadoSincronizacaoCache | null,
  temPendenciaNaTabela: boolean,
): CategoriaArmazenamento {
  const { uid, tabela } = inferirTabelaDeChaveCache(chave);
  if (!uid || !tabela) return 'legado_ambiguo';
  if (temPendenciaNaTabela) return 'pendencia';
  if (!meta) return 'pendencia'; // Sem prova explícita de sincronização -> NUNCA assumir recuperável só por fila vazia.
  if (
    meta.uid !== uid
    || meta.chave !== chave
    || !meta.sincronizadoComServidor
    || meta.origem !== 'servidor'
    || typeof meta.sincronizadoEm !== 'number'
    || !Number.isFinite(meta.sincronizadoEm)
    || meta.sincronizadoEm <= 0
  ) {
    return 'pendencia';
  }
  return 'copia_recuperavel';
}

export function entradaCacheExpiradaPorTtl(
  chave: string,
  meta: MetadadoSincronizacaoCache | null,
  temPendenciaNaTabela: boolean,
  agora = Date.now(),
  ttlMs = TTL_CACHE_RECUPERAVEL_MS,
): boolean {
  // M2: TTL aplica-se EXCLUSIVAMENTE a cópias de leitura comprovadamente sincronizadas e recuperáveis.
  const cat = classificarEntradaCache(chave, meta, temPendenciaNaTabela);
  if (cat !== 'copia_recuperavel' || !meta?.sincronizadoEm) return false;
  if (!Number.isFinite(agora) || agora <= 0 || !Number.isFinite(ttlMs) || ttlMs <= 0) return false;
  return agora - meta.sincronizadoEm > ttlMs;
}

export function registrarSettingsSincronizadoNoServidor(
  uid: string | null | undefined,
  sincronizado: boolean,
  agora = Date.now(),
  storage?: StorageLikeConta,
): void {
  const uidLimpo = String(uid || '').trim();
  const st = storage ?? (typeof localStorage !== 'undefined' ? localStorage : null);
  if (!uidLimpo || !st) return;
  try {
    st.setItem(
      chavePorConta(uidLimpo, CHAVE_META_SETTINGS_SYNC),
      JSON.stringify({
        v: 1,
        sincronizadoComServidor: Boolean(sincronizado),
        sincronizadoEm: sincronizado ? Math.floor(agora) : null,
        atualizadoEm: Math.floor(agora),
      }),
    );
  } catch { /* quota/storage indisponível: preserva dados sem lançar */ }
}

export function limparStorageContaRecuperavel(
  uid: string | null | undefined,
  opts: {
    temPendenciaSettings: boolean;
    storage?: StorageLikeConta;
  },
): { removidas: string[]; preservadas: string[]; erro: boolean } {
  const uidLimpo = String(uid || '').trim();
  const st = opts.storage ?? (typeof localStorage !== 'undefined' ? localStorage : null);
  const removidas: string[] = [];
  const preservadas: string[] = [];
  if (!uidLimpo || !st) return { removidas, preservadas, erro: false };

  let erro = false;
  try {
    // Somente chaves explicitamente classificadas como `copia_recuperavel` no storageConta (ex.: tempus.settings)
    // podem ser removidas no logout/troca — e SOMENTE se houver prova explícita de sincronização e zero pendência.
    const metaKey = chavePorConta(uidLimpo, CHAVE_META_SETTINGS_SYNC);
    const settingsKey = chavePorConta(uidLimpo, 'tempus.settings');
    const existeSettings = st.getItem(settingsKey) !== null;
    if (existeSettings) {
      let comprovado = false;
      if (!opts.temPendenciaSettings) {
        try {
          const rawMeta = st.getItem(metaKey);
          if (rawMeta) {
            const parsed = JSON.parse(rawMeta) as { sincronizadoComServidor?: boolean; sincronizadoEm?: number | null };
            comprovado = Boolean(parsed?.sincronizadoComServidor && typeof parsed?.sincronizadoEm === 'number' && parsed.sincronizadoEm > 0);
          }
        } catch {
          comprovado = false;
        }
      }
      if (comprovado) {
        st.removeItem(settingsKey);
        st.removeItem(metaKey);
        removidas.push('tempus.settings');
      } else {
        preservadas.push('tempus.settings');
      }
    }
  } catch {
    erro = true;
  }

  return { removidas, preservadas, erro };
}

export type RelatorioLegadoMetadados = {
  totalRaizSemUid: number;
  totalQuarentenaAnterior: number;
  chavesRaizSemUid: string[];
  chavesQuarentenaAnterior: string[];
  temUltimoUidLegado: boolean;
  atribuicaoAutomaticaBloqueada: true;
  purgaAutomaticaBloqueada: true;
  fluxoRecuperacaoProposto: 'revisao_autorizada_sem_prova_falsa_titularidade';
};

/**
 * Inventaria apenas metadados (nomes de chaves e contagens, ZERO valores e ZERO PII)
 * de registros legados ambíguos na raiz ou em quarentena anterior (M1).
 */
export function gerarRelatorioLegadoSeguro(storage?: StorageLike): RelatorioLegadoMetadados {
  const st = storage ?? (typeof localStorage !== 'undefined' ? localStorage : null);
  const inv = inventariarLegadoAmbiguo(st ?? undefined);
  let temUltimoUidLegado = false;
  try {
    temUltimoUidLegado = Boolean(st && st.getItem('tempus.ultimo_uid'));
  } catch {
    temUltimoUidLegado = false;
  }
  return {
    totalRaizSemUid: inv.totalRaiz,
    totalQuarentenaAnterior: inv.totalQuarentenaAnterior,
    chavesRaizSemUid: inv.chavesRaiz,
    chavesQuarentenaAnterior: inv.chavesQuarentenaAnterior,
    temUltimoUidLegado,
    atribuicaoAutomaticaBloqueada: true,
    purgaAutomaticaBloqueada: true,
    fluxoRecuperacaoProposto: 'revisao_autorizada_sem_prova_falsa_titularidade',
  };
}

export type ResultadoLimpezaRecuperavel = {
  ok: boolean;
  uid: string | null;
  cacheRemovido: number;
  cachePreservado: number;
  storageRemovido: number;
  storagePreservado: number;
  pendenciasPreservadas: number;
  falhaParcial: boolean;
};
