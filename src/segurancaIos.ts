// Validação de segurança para iOS/Capacitor, navegação externa, deep links e guarda de geração de sessão (Tarefa 1.7.2).
// Espelha no cliente as regras aplicadas nativamente em Swift (`SegurancaPonteNativa.swift`),
// como defesa em profundidade sem substituir a validação nativa no WKWebView.

export const ORIGEM_APP_AUTORIZADA = 'https://tempus-mu-three.vercel.app';
export const HOST_APP_AUTORIZADO = 'tempus-mu-three.vercel.app';
export const JANELA_OFFLINE_SESSAO_MS = 72 * 60 * 60 * 1000;

const CAMINHOS_OAUTH_GOOGLE = [
  '/o/oauth2/',
  '/v3/signin',
  '/signin/',
  '/servicelogin',
  '/accountchooser',
  '/checkcookie',
  '/interactivelogin',
];

const HOSTS_DEEP_LINK_PERMITIDOS = new Set([
  '',
  'auth-callback',
  'oauth',
  'redefinir-senha',
  'abrir',
  'agora',
  'hoje',
  'foco',
  'agenda',
  'tarefas',
  'ajustes',
]);

const PREFIXO_PATH_RELEASE_IPA = '/agenciacanal7-stack/Tempus/releases/download/';

function temCaracteresControle(s: string): boolean {
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 32 || c === 127) return true;
  }
  return false;
}

function ehHostPrivadoOuLocal(host: string): boolean {
  const h = host.toLowerCase().replace(/^\[|\]$/g, '');
  if (!h || h === 'localhost' || h === '::1' || h.endsWith('.local') || h.endsWith('.internal')) return true;
  if (/^(127\.|10\.|169\.254\.|192\.168\.|0\.)/.test(h)) return true;
  const m172 = /^172\.(\d+)\./.exec(h);
  if (m172) {
    const oct = Number(m172[1]);
    if (oct >= 16 && oct <= 31) return true;
  }
  return false;
}

function ehHostSupabaseValido(host: string): boolean {
  const h = host.toLowerCase();
  if (!h.endsWith('.supabase.co')) return false;
  const sub = h.slice(0, -'.supabase.co'.length);
  return /^[a-z0-9-]+$/.test(sub);
}

export function ehOrigemAppAutorizada(origemOuUrl: string): boolean {
  const limpo = String(origemOuUrl || '').trim();
  if (!limpo || limpo.length > 2048 || temCaracteresControle(limpo)) return false;
  try {
    const u = new URL(limpo);
    if (u.protocol !== 'https:') return false;
    if (u.username || u.password) return false;
    if (u.hostname.toLowerCase() !== HOST_APP_AUTORIZADO) return false;
    if (u.port && u.port !== '443') return false;
    return true;
  } catch {
    return false;
  }
}

export function ehUrlOAuthPermitida(urlBruta: string): boolean {
  const limpo = String(urlBruta || '').trim();
  if (!limpo || limpo.length > 2048 || temCaracteresControle(limpo)) return false;
  try {
    const u = new URL(limpo);
    if (u.protocol !== 'https:' || u.username || u.password) return false;
    if (u.port && u.port !== '443') return false;
    const host = u.hostname.toLowerCase();
    const pathLower = u.pathname.toLowerCase();
    if (host === 'accounts.google.com') {
      return CAMINHOS_OAUTH_GOOGLE.some((p) => pathLower.startsWith(p));
    }
    if (ehHostSupabaseValido(host)) {
      return pathLower.startsWith('/auth/v1/');
    }
    return false;
  } catch {
    return false;
  }
}

export function validarUrlExternaSegura(urlBruta: string): string | null {
  const limpo = String(urlBruta || '').trim();
  if (!limpo || limpo.length > 2048 || temCaracteresControle(limpo)) return null;
  try {
    const u = new URL(limpo);
    const proto = u.protocol.toLowerCase();

    if (proto === 'altstore:') {
      if (u.hostname.toLowerCase() !== 'install') return null;
      const ipaParam = u.searchParams.get('url');
      if (!ipaParam || temCaracteresControle(ipaParam)) return null;
      const ipa = new URL(ipaParam);
      if (
        ipa.protocol !== 'https:'
        || ipa.hostname.toLowerCase() !== 'github.com'
        || ipa.username
        || ipa.password
        || (ipa.port && ipa.port !== '443')
        || !ipa.pathname.startsWith(PREFIXO_PATH_RELEASE_IPA)
        || !ipa.pathname.toLowerCase().endsWith('.ipa')
        || ipa.pathname.includes('..')
      ) {
        return null;
      }
      return u.toString();
    }

    if (proto !== 'https:') return null;
    if (u.username || u.password) return null;
    if (u.port && u.port !== '443') return null;
    const host = u.hostname.toLowerCase();
    if (!host || !host.includes('.') || ehHostPrivadoOuLocal(host)) return null;
    return u.toString();
  } catch {
    return null;
  }
}

export function validarDeepLinkSeguro(urlBruta: string): boolean {
  const limpo = String(urlBruta || '').trim();
  if (!limpo || limpo.length > 2048 || temCaracteresControle(limpo)) return false;
  try {
    const u = new URL(limpo);
    if (u.username || u.password) return false;
    const proto = u.protocol.toLowerCase();
    if (proto === 'dito:' || proto === 'tempus:') {
      if (u.pathname.includes('..') || limpo.toLowerCase().includes('javascript:')) return false;
      return HOSTS_DEEP_LINK_PERMITIDOS.has(u.hostname.toLowerCase());
    }
    if (proto === 'https:') {
      return ehOrigemAppAutorizada(limpo) && !u.pathname.includes('..');
    }
    return false;
  } catch {
    return false;
  }
}

export type DecisaoNavegacaoWebView =
  | { acao: 'permitir' }
  | { acao: 'abrir_externo'; url: string }
  | { acao: 'bloquear'; motivo: string };

export function classificarNavegacaoWebView(urlBruta: string, isMainFrame: boolean): DecisaoNavegacaoWebView {
  const limpo = String(urlBruta || '').trim();
  if (!limpo || limpo.length > 2048 || temCaracteresControle(limpo)) {
    return { acao: 'bloquear', motivo: 'url_malformada' };
  }
  try {
    const u = new URL(limpo);
    const proto = u.protocol.toLowerCase();

    if (proto === 'capacitor:') {
      return isMainFrame && u.hostname.toLowerCase() === 'localhost'
        ? { acao: 'permitir' }
        : { acao: 'bloquear', motivo: 'capacitor_url_invalida' };
    }
    if (proto === 'about:') {
      return limpo.toLowerCase() === 'about:blank'
        ? { acao: 'permitir' }
        : { acao: 'bloquear', motivo: 'about_invalido' };
    }
    if (proto !== 'https:') {
      if ((proto === 'dito:' || proto === 'tempus:') && validarDeepLinkSeguro(limpo)) {
        return { acao: 'abrir_externo', url: limpo };
      }
      return { acao: 'bloquear', motivo: `esquema_nao_autorizado_${proto.replace(':', '')}` };
    }
    if (ehOrigemAppAutorizada(limpo)) {
      return { acao: 'permitir' };
    }
    if (!isMainFrame) {
      return { acao: 'bloquear', motivo: 'subframe_origem_externa' };
    }
    if (ehUrlOAuthPermitida(limpo)) {
      return { acao: 'permitir' };
    }
    const externa = validarUrlExternaSegura(limpo);
    if (externa) {
      return { acao: 'abrir_externo', url: externa };
    }
    return { acao: 'bloquear', motivo: 'url_externa_invalida' };
  } catch {
    return { acao: 'bloquear', motivo: 'url_malformada' };
  }
}

export function validarSessaoNativaNaoExpirada(
  sessao: { uid?: string | null; expires_at?: number | null; saved_at?: number | null } | null,
  opts?: { exigirOnlineAtiva?: boolean; agoraMs?: number },
): { valida: boolean; motivo?: string } {
  if (!sessao || !String(sessao.uid || '').trim()) {
    return { valida: false, motivo: 'sem_sessao_ativa' };
  }
  const agoraMs = opts?.agoraMs ?? Date.now();
  const agoraSec = agoraMs / 1000;
  const janelaSec = JANELA_OFFLINE_SESSAO_MS / 1000;

  if (typeof sessao.expires_at === 'number' && Number.isFinite(sessao.expires_at)) {
    if (opts?.exigirOnlineAtiva && agoraSec >= sessao.expires_at) {
      return { valida: false, motivo: 'sessao_expirada' };
    }
    if (agoraSec > sessao.expires_at + janelaSec) {
      return { valida: false, motivo: 'janela_offline_expirada' };
    }
  }
  if (typeof sessao.saved_at === 'number' && Number.isFinite(sessao.saved_at)) {
    if (agoraMs > sessao.saved_at + JANELA_OFFLINE_SESSAO_MS) {
      return { valida: false, motivo: 'janela_offline_expirada' };
    }
  }
  return { valida: true };
}

export async function executarComGuardaGeracao<T>(
  uidEsperado: string,
  geracaoEsperada: number,
  obterContextoAtual: () => { uid: string | null; geracao: number },
  operacao: () => Promise<T>,
): Promise<{ ok: true; valor: T } | { ok: false; motivo: 'sessao_desatualizada' }> {
  const ctxAntes = obterContextoAtual();
  if (!ctxAntes.uid || ctxAntes.uid !== uidEsperado || ctxAntes.geracao !== geracaoEsperada) {
    return { ok: false, motivo: 'sessao_desatualizada' };
  }
  const valor = await operacao();
  const ctxDepois = obterContextoAtual();
  if (!ctxDepois.uid || ctxDepois.uid !== uidEsperado || ctxDepois.geracao !== geracaoEsperada) {
    return { ok: false, motivo: 'sessao_desatualizada' };
  }
  return { ok: true, valor };
}
