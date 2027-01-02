// Coordenação segura de renovação de sessão em primeiro e segundo plano (Tarefa 1.3.3).
// - Desktop (macOS/Tauri): serializa renovação via mutex nativo no Rust (mesmo com janela fechada) + Keychain.
// - iOS / futuro Android (Capacitor): respeita limites do SO (sem prometer execução permanente em segundo plano);
//   renova de forma coordenada ao retomar o app, recuperar foco ou voltar a ter internet, usando Keychain/Keystore.
// - Web/PWA: renovação coordenada em primeiro plano e ao reconectar.
// - Nunca utiliza service_role, nunca faz fallback para armazenamento inseguro e bloqueia ressurreição após logout/troca de conta.

import {
  carregarSessaoNativaSegura,
  detectarPlataformaSessao,
  ehAmbienteNativo,
  limparSessaoNativaSegura,
  salvarSessaoNativaSegura,
  type BridgeNativa,
  type PlataformaSessaoNativa,
  type SessaoNativaSegura,
} from './sessaoSegura';

export type PoliticaSegundoPlano = {
  plataforma: PlataformaSessaoNativa;
  segundoPlanoContinuoPermitido: boolean;
  estrategia: string;
};

export type ResultadoRenovacao = {
  ok: boolean;
  motivo:
    | 'renovada'
    | 'ainda_valida'
    | 'sem_sessao'
    | 'em_backoff'
    | 'offline'
    | 'erro_rede'
    | 'revogada'
    | 'cofre_indisponivel'
    | 'descartada_troca_ou_logout';
  sessao?: SessaoNativaSegura | null;
  proximaTentativaMs?: number;
};

export type DependenciasRenovacao = {
  plataforma?: PlataformaSessaoNativa;
  bridge?: BridgeNativa | null;
  estaOffline?: () => boolean;
  agoraMs?: () => number;
  renovarViaDesktopNativo?: (forcar: boolean) => Promise<{
    status: 'refreshed' | 'still_valid' | 'no_session' | 'backoff' | 'network_error' | 'revoked' | 'storage_unavailable' | 'discarded';
    uid?: string | null;
    expires_at?: number | null;
  }>;
  renovarViaSupabaseJs?: (refreshToken: string) => Promise<{
    ok: boolean;
    revogada?: boolean;
    erroRede?: boolean;
    sessao?: { uid: string; access_token: string; refresh_token: string; expires_at: number | null };
  }>;
  aplicarSessaoNoCliente?: (s: { access_token: string; refresh_token: string }) => Promise<void>;
  limparSessaoLocal?: () => Promise<void> | void;
  onSessaoExpirada?: (motivo: string) => void;
  margemSegundos?: number;
};

export function descreverPoliticaSegundoPlano(
  plataforma: PlataformaSessaoNativa = detectarPlataformaSessao(),
): PoliticaSegundoPlano {
  if (plataforma === 'macos-tauri') {
    return {
      plataforma,
      segundoPlanoContinuoPermitido: true,
      estrategia: 'Renovação coordenada via processo nativo (Keychain + mutex) mesmo com a janela fechada.',
    };
  }
  if (plataforma === 'ios-capacitor') {
    return {
      plataforma,
      segundoPlanoContinuoPermitido: false,
      estrategia: 'Respeita suspensão do iOS; renova de forma coordenada ao retomar o app, recuperar foco ou reconectar, usando iOS Keychain.',
    };
  }
  if (plataforma === 'android-capacitor') {
    return {
      plataforma,
      segundoPlanoContinuoPermitido: false,
      estrategia: 'Respeita limites de segundo plano/Doze do Android; renova ao retomar o app ou reconectar, usando Android Keystore.',
    };
  }
  return {
    plataforma: 'web',
    segundoPlanoContinuoPermitido: false,
    estrategia: 'Renovação coordenada com aba ativa, foco e reconexão de rede.',
  };
}

// Estado de coordenação global (single-flight + geração monotônica + backoff exponencial).
let geracaoSessao = 0;
let uidAtivo: string | null = null;
let renovacaoEmCurso: Promise<ResultadoRenovacao> | null = null;
let backoffAtualMs = 0;
let proximaTentativaPermitidaMs = 0;

const BACKOFF_INICIAL_MS = 15_000;
const BACKOFF_MAXIMO_MS = 300_000; // 5 minutos

export function marcarGeracaoSessao(uid: string | null): number {
  const normalizado = uid && uid.trim() ? uid.trim() : null;
  if (normalizado !== uidAtivo || normalizado === null) {
    geracaoSessao += 1;
    uidAtivo = normalizado;
    backoffAtualMs = 0;
    proximaTentativaPermitidaMs = 0;
  }
  return geracaoSessao;
}

export function obterEstadoCoordenacao() {
  return {
    geracao: geracaoSessao,
    uid: uidAtivo,
    emCurso: Boolean(renovacaoEmCurso),
    backoffAtualMs,
    proximaTentativaPermitidaMs,
  };
}

export function resetarCoordenacaoParaTeste() {
  geracaoSessao = 0;
  uidAtivo = null;
  renovacaoEmCurso = null;
  backoffAtualMs = 0;
  proximaTentativaPermitidaMs = 0;
}

export function ehErroSessaoRevogada(err: unknown): boolean {
  if (!err) return false;
  const obj = err as { status?: number; code?: string; message?: string; error?: string; error_description?: string };
  const texto = `${obj.code || ''} ${obj.error || ''} ${obj.error_description || ''} ${obj.message || ''} ${String(err)}`.toLowerCase();
  return (
    texto.includes('invalid_grant')
    || texto.includes('refresh_token_not_found')
    || texto.includes('refresh_token_already_used')
    || texto.includes('invalid refresh token')
    || texto.includes('session_not_found')
    || texto.includes('user_banned')
    || texto.includes('jwt expired') && obj.status === 401
    || (obj.status === 400 && texto.includes('refresh'))
  );
}

function registrarBackoff(agora: number): number {
  backoffAtualMs = backoffAtualMs === 0 ? BACKOFF_INICIAL_MS : Math.min(BACKOFF_MAXIMO_MS, backoffAtualMs * 2);
  proximaTentativaPermitidaMs = agora + backoffAtualMs;
  return proximaTentativaPermitidaMs;
}

function limparBackoff() {
  backoffAtualMs = 0;
  proximaTentativaPermitidaMs = 0;
}

// Executa renovação coordenada (single-flight), garantindo:
// 1. Apenas uma renovação ativa por vez (sem duplicação nem reutilização de refresh_token antigo).
// 2. Verificação de geração/uid antes e depois da rede (impede ressuscitar sessão após logout ou troca de conta).
// 3. Backoff exponencial em falha de rede (preserva sessão offline sem loop).
// 4. Limpeza imediata do cofre em sessão revogada/expirada.
// 5. Falha segura sem fallback quando Keychain/Keystore estiver indisponível.
export async function renovarSessaoCoordenada(
  opts?: { forcar?: boolean; deps?: DependenciasRenovacao },
): Promise<ResultadoRenovacao> {
  if (renovacaoEmCurso) {
    return renovacaoEmCurso;
  }

  const tarefa = (async (): Promise<ResultadoRenovacao> => {
    const deps = opts?.deps || {};
    const forcar = Boolean(opts?.forcar);
    const plataforma = deps.plataforma ?? detectarPlataformaSessao();
    const agora = deps.agoraMs ? deps.agoraMs() : Date.now();
    const margemSeg = deps.margemSegundos ?? 120;

    if (deps.estaOffline ? deps.estaOffline() : (typeof navigator !== 'undefined' && navigator.onLine === false)) {
      return { ok: false, motivo: 'offline' };
    }

    if (!forcar && proximaTentativaPermitidaMs > agora) {
      return { ok: false, motivo: 'em_backoff', proximaTentativaMs: proximaTentativaPermitidaMs };
    }

    const genAntes = geracaoSessao;
    const uidAntes = uidAtivo;

    // Caminho 1: macOS Desktop (Tauri) — serializa no mutex nativo do Rust para coordenar com o vigia em segundo plano.
    if (plataforma === 'macos-tauri' && deps.renovarViaDesktopNativo) {
      const r = await deps.renovarViaDesktopNativo(forcar);
      if (geracaoSessao !== genAntes || uidAtivo !== uidAntes) {
        return { ok: false, motivo: 'descartada_troca_ou_logout' };
      }
      if (r.status === 'storage_unavailable') {
        return { ok: false, motivo: 'cofre_indisponivel' };
      }
      if (r.status === 'no_session') {
        return { ok: false, motivo: 'sem_sessao' };
      }
      if (r.status === 'still_valid') {
        limparBackoff();
        return { ok: true, motivo: 'ainda_valida' };
      }
      if (r.status === 'backoff') {
        return { ok: false, motivo: 'em_backoff' };
      }
      if (r.status === 'discarded') {
        return { ok: false, motivo: 'descartada_troca_ou_logout' };
      }
      if (r.status === 'network_error') {
        const prox = registrarBackoff(agora);
        return { ok: false, motivo: 'erro_rede', proximaTentativaMs: prox };
      }
      if (r.status === 'revoked') {
        limparBackoff();
        marcarGeracaoSessao(null);
        await limparSessaoNativaSegura(deps.bridge);
        if (deps.limparSessaoLocal) await deps.limparSessaoLocal();
        deps.onSessaoExpirada?.('revogada');
        return { ok: false, motivo: 'revogada' };
      }

      // Renovada pelo processo nativo: lê a sessão fresca diretamente do Keychain (zero tokens trafegando em eventos)
      // e sincroniza o cliente Supabase em memória.
      limparBackoff();
      const lida = await carregarSessaoNativaSegura({ bridge: deps.bridge, uidEsperado: uidAntes });
      if (geracaoSessao !== genAntes || uidAtivo !== uidAntes) {
        return { ok: false, motivo: 'descartada_troca_ou_logout' };
      }
      if (lida.indisponivel) return { ok: false, motivo: 'cofre_indisponivel' };
      if (!lida.sessao) return { ok: false, motivo: 'sem_sessao' };
      if (deps.aplicarSessaoNoCliente) {
        await deps.aplicarSessaoNoCliente({
          access_token: lida.sessao.access_token,
          refresh_token: lida.sessao.refresh_token,
        });
      }
      return { ok: true, motivo: 'renovada', sessao: lida.sessao };
    }

    // Caminho 2: iOS, futuro Android ou Web — lê cofre seguro nativo (se nativo) e renova via mecanismo oficial do Supabase.
    const nativo = plataforma !== 'web';
    if (!nativo && !forcar) {
      // Na Web/PWA (Safari, Chrome, Edge), o Supabase JS já mantém autoRefreshToken + persistSession em localStorage.
      // Forçar refreshSession() a cada focus/visibilitychange causa corrida de refresh_token e derruba a sessão.
      return { ok: true, motivo: 'ainda_valida' };
    }
    let sessaoAtual: SessaoNativaSegura | null = null;
    if (nativo) {
      const lida = await carregarSessaoNativaSegura({ bridge: deps.bridge, uidEsperado: uidAntes });
      if (lida.indisponivel) {
        return { ok: false, motivo: 'cofre_indisponivel' };
      }
      sessaoAtual = lida.sessao;
      if (!sessaoAtual) {
        return { ok: false, motivo: 'sem_sessao' };
      }
      const agoraSeg = Math.floor(agora / 1000);
      if (!forcar && sessaoAtual.expires_at && sessaoAtual.expires_at > agoraSeg + margemSeg) {
        limparBackoff();
        return { ok: true, motivo: 'ainda_valida', sessao: sessaoAtual };
      }
    }

    if (!deps.renovarViaSupabaseJs) {
      return { ok: false, motivo: 'sem_sessao' };
    }

    const r = await deps.renovarViaSupabaseJs(sessaoAtual?.refresh_token || '');

    // Checagem rigorosa pós-rede: se houve logout ou troca de conta durante a requisição, descarta imediatamente!
    if (geracaoSessao !== genAntes || uidAtivo !== uidAntes) {
      return { ok: false, motivo: 'descartada_troca_ou_logout' };
    }

    if (!r.ok) {
      if (r.revogada) {
        limparBackoff();
        marcarGeracaoSessao(null);
        if (nativo) await limparSessaoNativaSegura(deps.bridge);
        if (deps.limparSessaoLocal) await deps.limparSessaoLocal();
        deps.onSessaoExpirada?.('revogada');
        return { ok: false, motivo: 'revogada' };
      }
      const prox = registrarBackoff(agora);
      return { ok: false, motivo: 'erro_rede', proximaTentativaMs: prox };
    }

    if (!r.sessao || !r.sessao.access_token || !r.sessao.refresh_token) {
      return { ok: false, motivo: 'sem_sessao' };
    }

    // Isolamento por conta: impede que resposta de outra conta sobrescreva a conta ativa.
    if (uidAntes && r.sessao.uid && r.sessao.uid !== uidAntes) {
      return { ok: false, motivo: 'descartada_troca_ou_logout' };
    }

    limparBackoff();

    if (nativo) {
      const salvo = await salvarSessaoNativaSegura(
        {
          uid: r.sessao.uid,
          access_token: r.sessao.access_token,
          refresh_token: r.sessao.refresh_token,
          expires_at: r.sessao.expires_at,
        },
        deps.bridge,
      );
      if (!salvo.ok && salvo.indisponivel) {
        return { ok: false, motivo: 'cofre_indisponivel' };
      }
    }

    const novaSessao: SessaoNativaSegura = {
      v: 2,
      uid: r.sessao.uid,
      access_token: r.sessao.access_token,
      refresh_token: r.sessao.refresh_token,
      expires_at: r.sessao.expires_at,
      saved_at: agora,
    };

    return { ok: true, motivo: 'renovada', sessao: novaSessao };
  })().finally(() => {
    renovacaoEmCurso = null;
  });

  renovacaoEmCurso = tarefa;
  return tarefa;
}

// Inicia listeners de ciclo de vida adaptados à plataforma (Desktop Tauri, iOS/Android Capacitor, Web).
export function iniciarCoordenacaoSessao(params: {
  deps: DependenciasRenovacao;
  ouvirEventoDesktop?: <P>(ev: string, cb: (p: P) => void) => () => void;
  onSessaoSincronizadaDoKeychain?: (s: SessaoNativaSegura) => Promise<void> | void;
  intervaloDesktopMs?: number;
}): () => void {
  if (typeof window === 'undefined') return () => {};
  const plataforma = params.deps.plataforma ?? detectarPlataformaSessao();
  const limpezas: (() => void)[] = [];

  const tentarRenovar = (forcar = false) => {
    if (!uidAtivo) return;
    renovarSessaoCoordenada({ forcar, deps: params.deps }).catch(() => {});
  };

  // Retomada de foco / visibilidade / reconexão de rede (crucial no iOS e Android ao sair da suspensão).
  const onVisible = () => {
    if (document.visibilityState === 'visible') tentarRenovar(false);
  };
  const onFocus = () => tentarRenovar(false);
  const onOnline = () => tentarRenovar(false);

  document.addEventListener('visibilitychange', onVisible);
  window.addEventListener('focus', onFocus);
  window.addEventListener('online', onOnline);
  limpezas.push(() => {
    document.removeEventListener('visibilitychange', onVisible);
    window.removeEventListener('focus', onFocus);
    window.removeEventListener('online', onOnline);
  });

  // No Desktop (Tauri), o processo Rust renova com a janela fechada e avisa o WebView sem trafegar tokens no evento.
  if (plataforma === 'macos-tauri' && params.ouvirEventoDesktop) {
    const offRefreshed = params.ouvirEventoDesktop<{ uid?: string; expires_at?: number }>('session-refreshed', async (ev) => {
      if (!uidAtivo || (ev?.uid && ev.uid !== uidAtivo)) return;
      const lida = await carregarSessaoNativaSegura({ bridge: params.deps.bridge, uidEsperado: uidAtivo });
      if (lida.sessao && params.onSessaoSincronizadaDoKeychain) {
        await params.onSessaoSincronizadaDoKeychain(lida.sessao);
      }
    });
    const offExpired = params.ouvirEventoDesktop<{ uid?: string; motivo?: string }>('session-expired', async (ev) => {
      if (uidAtivo && ev?.uid && ev.uid !== uidAtivo) return;
      marcarGeracaoSessao(null);
      if (params.deps.limparSessaoLocal) await params.deps.limparSessaoLocal();
      params.deps.onSessaoExpirada?.(ev?.motivo || 'expirada');
    });
    limpezas.push(offRefreshed, offExpired);

    // Pulso periódico leve no Desktop enquanto janela estiver aberta (serializado pelo mesmo mutex do Rust).
    const intervalo = setInterval(() => tentarRenovar(false), params.intervaloDesktopMs ?? 60_000);
    limpezas.push(() => clearInterval(intervalo));
  }

  // No iOS / Android (Capacitor), também ouve eventos de retomada caso o plugin App esteja disponível.
  if ((plataforma === 'ios-capacitor' || plataforma === 'android-capacitor') && ehAmbienteNativo()) {
    const onResume = () => tentarRenovar(false);
    document.addEventListener('resume', onResume);
    limpezas.push(() => document.removeEventListener('resume', onResume));
  }

  return () => {
    for (const off of limpezas) off();
  };
}
