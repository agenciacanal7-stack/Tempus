// Camada centralizada de provedores de IA, proteção de comunicações externas,
// contratos de arquitetura futura (assinaturas, memória híbrida) e métricas agregadas sem PII.
import type { SupabaseClient } from '@supabase/supabase-js';
import { verificarEstadoIAPausada } from './_controle.js';

export type ModalidadeIA = 'texto' | 'audio' | 'visao' | 'voz';
export type EscopoDadosIA = 'publico' | 'privado';
export type PlataformaCliente = 'web' | 'desktop' | 'ios' | 'android' | 'api';

// Contratos preparados para fases futuras (sem implementar pagamentos, preços ou faturamento agora).
export type PlanoAcessoDito = 'web_pwa' | 'nativo_completo';
export interface PermissoesAssinatura {
  plano: PlanoAcessoDito;
  acessoWebPwa: boolean;
  acessoAppsNativos: boolean;
  origemLicenca: 'web' | 'apple_app_store' | 'google_play' | 'cortesia';
  sincronizacaoContaUnica: true;
}

export interface PoliticaFallbackLocal {
  // Nunca envia conteúdo privado à nuvem automaticamente quando o reconhecimento local falha.
  permitirFallbackNuvemPrivado: false;
  modoAdaptativoDispositivo: 'leve' | 'padrao' | 'avancado';
}

export interface ConformidadePrivacidadeIA {
  autorizado: boolean;
  motivo: string;
  provedor: string;
  verificacoes: {
    flagPrivacidade: boolean;
    semTreinamentoConfirmado: boolean;
    referenciaContratual: boolean;
  };
}

export interface RequisicaoIAExterna {
  db: SupabaseClient;
  modalidade: ModalidadeIA;
  escopoDados: EscopoDadosIA;
  plataforma?: PlataformaCliente;
  modelos: string[];
  parts: unknown[];
  systemInstruction?: string;
  generationConfig: Record<string, unknown>;
  thinkingPreferido?: 'off' | 'low' | 'minimal';
  timeoutMs?: number;
}

export type ResultadoIAExterna =
  | { ok: true; texto: string; modelo: string; provedor: string; latenciaMs: number; tokensEntrada: number; tokensSaida: number }
  | { ok: false; status: number; erro: string; bloqueadoPor?: 'pausa' | 'privacidade' | 'limite' | 'config' | 'provedor' };

export interface ProvedorIA {
  readonly id: string;
  readonly modalidades: readonly ModalidadeIA[];
  avaliarPrivacidade(): ConformidadePrivacidadeIA;
  executar(req: RequisicaoIAExterna): Promise<ResultadoIAExterna>;
}

// Métricas agregadas sem conteúdo pessoal (prontas para o Dito Control Center).
export interface ResumoMetricasIA {
  chamadas: number;
  sucessos: number;
  erros: number;
  bloqueiosPrivacidade: number;
  bloqueiosPausa: number;
  latenciaTotalMs: number;
  latenciaMediaMs: number;
  tokensEntradaEstimados: number;
  tokensSaidaEstimados: number;
  custoEstimadoUsd: number;
  porPlataforma: Record<PlataformaCliente, number>;
  porModalidade: Record<ModalidadeIA, number>;
}

const metricas: Omit<ResumoMetricasIA, 'latenciaMediaMs'> = {
  chamadas: 0,
  sucessos: 0,
  erros: 0,
  bloqueiosPrivacidade: 0,
  bloqueiosPausa: 0,
  latenciaTotalMs: 0,
  tokensEntradaEstimados: 0,
  tokensSaidaEstimados: 0,
  custoEstimadoUsd: 0,
  porPlataforma: { web: 0, desktop: 0, ios: 0, android: 0, api: 0 },
  porModalidade: { texto: 0, audio: 0, visao: 0, voz: 0 },
};

export function detectarPlataforma(raw?: string): PlataformaCliente {
  const s = String(raw || '').toLowerCase();
  if (s.includes('iphone') || s.includes('ios')) return 'ios';
  if (s.includes('android')) return 'android';
  if (s.includes('mac') || s.includes('desktop') || s.includes('tauri')) return 'desktop';
  if (s.includes('web') || s.includes('navegador') || s.includes('pwa')) return 'web';
  return 'api';
}

export function registrarMetricaIA(evento: {
  plataforma?: PlataformaCliente;
  modalidade?: ModalidadeIA;
  sucesso?: boolean;
  erro?: boolean;
  bloqueioPrivacidade?: boolean;
  bloqueioPausa?: boolean;
  latenciaMs?: number;
  tokensEntrada?: number;
  tokensSaida?: number;
  custoEstimadoUsd?: number;
}) {
  const plat = evento.plataforma || 'api';
  const mod = evento.modalidade || 'texto';
  metricas.chamadas += 1;
  metricas.porPlataforma[plat] = (metricas.porPlataforma[plat] || 0) + 1;
  metricas.porModalidade[mod] = (metricas.porModalidade[mod] || 0) + 1;
  if (evento.sucesso) metricas.sucessos += 1;
  if (evento.erro) metricas.erros += 1;
  if (evento.bloqueioPrivacidade) metricas.bloqueiosPrivacidade += 1;
  if (evento.bloqueioPausa) metricas.bloqueiosPausa += 1;
  if (evento.latenciaMs && evento.latenciaMs > 0) metricas.latenciaTotalMs += Math.round(evento.latenciaMs);
  if (evento.tokensEntrada && evento.tokensEntrada > 0) metricas.tokensEntradaEstimados += Math.round(evento.tokensEntrada);
  if (evento.tokensSaida && evento.tokensSaida > 0) metricas.tokensSaidaEstimados += Math.round(evento.tokensSaida);
  if (evento.custoEstimadoUsd && evento.custoEstimadoUsd > 0) {
    metricas.custoEstimadoUsd = Number((metricas.custoEstimadoUsd + evento.custoEstimadoUsd).toFixed(6));
  }
}

export function obterResumoMetricasIA(): ResumoMetricasIA {
  return {
    ...metricas,
    porPlataforma: { ...metricas.porPlataforma },
    porModalidade: { ...metricas.porModalidade },
    latenciaMediaMs: metricas.sucessos > 0 ? Math.round(metricas.latenciaTotalMs / metricas.sucessos) : 0,
  };
}

export function resetarMetricasIA() {
  metricas.chamadas = 0;
  metricas.sucessos = 0;
  metricas.erros = 0;
  metricas.bloqueiosPrivacidade = 0;
  metricas.bloqueiosPausa = 0;
  metricas.latenciaTotalMs = 0;
  metricas.tokensEntradaEstimados = 0;
  metricas.tokensSaidaEstimados = 0;
  metricas.custoEstimadoUsd = 0;
  metricas.porPlataforma = { web: 0, desktop: 0, ios: 0, android: 0, api: 0 };
  metricas.porModalidade = { texto: 0, audio: 0, visao: 0, voz: 0 };
}

// Chave única do projeto configurado: elimina rodízio entre múltiplas chaves para respeitar limites por projeto.
export function chaveGeminiUnica(): string {
  return (process.env.GEMINI_API_KEY || '').trim();
}

// Uma flag manual isolada ou um plano pago, por si só, não basta para liberar dados privados.
// Exige verificação formal acumulada: flag de privacidade + garantia de não treinamento + referência contratual/DPA.
export function avaliarConformidadePrivacidade(): ConformidadePrivacidadeIA {
  const flagPrivacidade = process.env.GEMINI_PRIVACY_VERIFIED === 'true';
  const semTreinamentoConfirmado = process.env.GEMINI_ZERO_TRAINING_VERIFIED === 'true';
  const referenciaContratual = (process.env.GEMINI_PRIVACY_CONTRACT_REF || '').trim().length >= 8;
  const autorizado = flagPrivacidade && semTreinamentoConfirmado && referenciaContratual;

  return {
    autorizado,
    provedor: (process.env.IA_PROVEDOR_ATIVO || 'gemini').trim().toLowerCase(),
    motivo: autorizado
      ? 'Privacidade contratual e política de não treinamento verificadas.'
      : 'Chamadas externas com dados privados estão bloqueadas até a verificação formal de contrato, retenção e política de não treinamento.',
    verificacoes: { flagPrivacidade, semTreinamentoConfirmado, referenciaContratual },
  };
}

function estimarTokensTexto(parts: unknown[], systemInstruction?: string): number {
  let chars = systemInstruction ? systemInstruction.length : 0;
  for (const p of parts) {
    if (p && typeof p === 'object' && 'text' in p && typeof (p as { text?: unknown }).text === 'string') {
      chars += ((p as { text: string }).text).length;
    }
  }
  return Math.max(1, Math.ceil(chars / 4));
}

export const provedorGemini: ProvedorIA = {
  id: 'gemini',
  modalidades: ['texto', 'audio', 'visao', 'voz'],
  avaliarPrivacidade: avaliarConformidadePrivacidade,
  async executar(req: RequisicaoIAExterna): Promise<ResultadoIAExterna> {
    const t0 = Date.now();
    const plataforma = req.plataforma || 'api';

    // 1. Pausa global (fail-closed)
    const pausa = await verificarEstadoIAPausada(req.db);
    if (pausa.pausada) {
      registrarMetricaIA({ plataforma, modalidade: req.modalidade, bloqueioPausa: true });
      return { ok: false, status: 503, erro: pausa.erro || 'A IA está pausada temporariamente pelo administrador.', bloqueadoPor: 'pausa' };
    }

    // 2. Proteção de privacidade para dados privados
    if (req.escopoDados === 'privado') {
      const conf = avaliarConformidadePrivacidade();
      if (!conf.autorizado) {
        registrarMetricaIA({ plataforma, modalidade: req.modalidade, bloqueioPrivacidade: true });
        return { ok: false, status: 403, erro: conf.motivo, bloqueadoPor: 'privacidade' };
      }
    }

    // 3. Chave única sem rodízio
    const gkey = chaveGeminiUnica();
    if (!gkey) {
      registrarMetricaIA({ plataforma, modalidade: req.modalidade, erro: true });
      return { ok: false, status: 501, erro: 'Chave principal de IA não configurada.', bloqueadoPor: 'config' };
    }

    const thinkingOpts: Record<string, unknown>[] = req.thinkingPreferido === 'low'
      ? [{ thinkingConfig: { thinkingBudget: 256 } }, { thinkingConfig: { thinkingLevel: 'low' } }, {}]
      : [{ thinkingConfig: { thinkingBudget: 0 } }, { thinkingConfig: { thinkingLevel: 'minimal' } }, {}];

    const timeoutMs = req.timeoutMs || 40000;
    const tokensInEst = estimarTokensTexto(req.parts, req.systemInstruction);
    let ultimoErro = 'A IA não respondeu.';
    let ultimoStatus = 502;
    let bateuLimite = false;

    for (const model of req.modelos) {
      for (const extra of thinkingOpts) {
        if ((await verificarEstadoIAPausada(req.db)).pausada) {
          registrarMetricaIA({ plataforma, modalidade: req.modalidade, bloqueioPausa: true });
          return { ok: false, status: 503, erro: 'A IA está pausada temporariamente pelo administrador.', bloqueadoPor: 'pausa' };
        }
        try {
          const payload: Record<string, unknown> = {
            contents: [{ role: 'user', parts: req.parts }],
            generationConfig: { ...req.generationConfig, ...extra },
          };
          if (req.systemInstruction) {
            payload.systemInstruction = { parts: [{ text: req.systemInstruction }] };
          }
          const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'x-goog-api-key': gkey },
            body: JSON.stringify(payload),
            signal: AbortSignal.timeout(timeoutMs),
          });
          const j = (await r.json().catch(() => ({}))) as {
            candidates?: Array<{ content?: { parts?: Array<{ thought?: boolean; text?: string }> } }>;
            usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
            error?: { message?: string };
          };
          if (r.ok) {
            if ((await verificarEstadoIAPausada(req.db)).pausada) {
              registrarMetricaIA({ plataforma, modalidade: req.modalidade, bloqueioPausa: true });
              return { ok: false, status: 503, erro: 'A IA está pausada temporariamente pelo administrador.', bloqueadoPor: 'pausa' };
            }
            const txt = j?.candidates?.[0]?.content?.parts
              ?.filter((p: { thought?: boolean; text?: string }) => !p.thought && typeof p.text === 'string')
              .map((p: { text?: string }) => p.text || '')
              .join('') || '';
            if (txt.trim()) {
              const latenciaMs = Date.now() - t0;
              const tokensEntrada = Number(j?.usageMetadata?.promptTokenCount) || tokensInEst;
              const tokensSaida = Number(j?.usageMetadata?.candidatesTokenCount) || Math.ceil(txt.length / 4);
              // Estimativa de referência (plano pago Gemini 2.5 Flash: US$ 0,30/1M in, US$ 2,50/1M out).
              const custoEstimadoUsd = (tokensEntrada / 1_000_000) * 0.30 + (tokensSaida / 1_000_000) * 2.50;
              registrarMetricaIA({
                plataforma,
                modalidade: req.modalidade,
                sucesso: true,
                latenciaMs,
                tokensEntrada,
                tokensSaida,
                custoEstimadoUsd,
              });
              return { ok: true, texto: txt, modelo: model, provedor: 'gemini', latenciaMs, tokensEntrada, tokensSaida };
            }
            ultimoErro = 'Resposta vazia da IA.';
            break;
          }
          ultimoStatus = r.status;
          ultimoErro = j?.error?.message || `HTTP ${r.status}`;
          if (r.status === 400) continue;
          if (r.status === 429) { bateuLimite = true; break; }
          if (r.status === 404) break;
          break;
        } catch (e) {
          ultimoErro = e instanceof Error ? e.message : 'tempo esgotado';
          break;
        }
      }
      // Respeita limite por projeto: se bateu 429, não contorna com outra chave nem insiste em cascata.
      if (bateuLimite) break;
    }

    registrarMetricaIA({ plataforma, modalidade: req.modalidade, erro: true, latenciaMs: Date.now() - t0 });
    return {
      ok: false,
      status: bateuLimite ? 429 : ultimoStatus,
      erro: bateuLimite ? 'A IA atingiu o limite temporário do projeto. Tente novamente em instantes.' : `A IA não respondeu: ${ultimoErro}`,
      bloqueadoPor: bateuLimite ? 'limite' : 'provedor',
    };
  },
};

export function obterProvedorIA(): ProvedorIA {
  // Pronto para selecionar outros provedores verificados (ex.: OpenAI, Anthropic, Vertex AI) em fases futuras.
  return provedorGemini;
}

export async function executarChamadaIACentralizada(req: RequisicaoIAExterna): Promise<ResultadoIAExterna> {
  return obterProvedorIA().executar(req);
}
