// Utilitários criptográficos e de segurança OAuth para integração com Google Agenda.
// Roda exclusivamente no servidor (Node.js crypto nativo, custo R$ 0).
import crypto from 'node:crypto';

const SCOPE_CALENDAR_BASE = 'https://www.googleapis.com/auth/calendar';
const ORIGEM_PADRAO = 'https://tempus-mu-three.vercel.app';

export const MARCADOR_AGENDA_DITO = 'dito:managed:v1';
export const DESCRICAO_AGENDA_DITO = 'Agenda gerenciada pelo Dito (dito:managed:v1) para suas tarefas e compromissos.';

export const ESCOPOS_MINIMOS_GOOGLE_AGENDA_LISTA = [
  `${SCOPE_CALENDAR_BASE}.calendarlist.readonly`,
  `${SCOPE_CALENDAR_BASE}.events.readonly`,
  `${SCOPE_CALENDAR_BASE}.app.created`,
] as const;

export const ESCOPOS_MINIMOS_GOOGLE_AGENDA = ESCOPOS_MINIMOS_GOOGLE_AGENDA_LISTA.join(' ');

export const OAUTH_STATE_TTL_MS = 10 * 60 * 1000; // 10 minutos
const PREFIXO_CIFRADO = 'enc:v1:';

const HOSTS_ORIGEM_AUTORIZADOS = new Set([
  'tempus-mu-three.vercel.app',
  'localhost',
  '127.0.0.1',
  'tauri.localhost',
]);

const PROTOCOLOS_AUTORIZADOS = new Set(['https:', 'http:', 'tauri:', 'capacitor:']);

function origensExtrasEnv(): string[] {
  const raw = process.env.DITO_ALLOWED_ORIGINS || '';
  return raw
    .split(',')
    .map((s) => s.trim().replace(/\/+$/, '').toLowerCase())
    .filter(Boolean);
}

/**
 * Valida se a origem de retorno do OAuth pertence exclusivamente às origens autorizadas do Dito.
 */
export function validarOrigemRetorno(origin?: string | null): string | null {
  if (!origin) return null;
  const limpo = String(origin).trim().replace(/\/+$/, '');
  try {
    const u = new URL(limpo);
    if (!PROTOCOLOS_AUTORIZADOS.has(u.protocol)) return null;
    const canonico = `${u.protocol}//${u.host}`.toLowerCase();
    if (origensExtrasEnv().includes(canonico)) return canonico;
    const host = u.hostname.toLowerCase();
    if (!HOSTS_ORIGEM_AUTORIZADOS.has(host)) return null;
    if (host === 'tempus-mu-three.vercel.app' && u.protocol !== 'https:') return null;
    return canonico;
  } catch {
    return null;
  }
}

/**
 * Monta o redirect_uri de callback do servidor (sempre rota própria do backend).
 */
export function resolverCallbackUri(originAutorizada: string): string {
  const envCallback = (process.env.GOOGLE_OAUTH_REDIRECT_URI || '').trim();
  if (envCallback) {
    try {
      const u = new URL(envCallback);
      const base = `${u.protocol}//${u.host}`.toLowerCase();
      if (validarOrigemRetorno(base) && u.pathname === '/api/google-token') {
        return `${u.origin}${u.pathname}`;
      }
    } catch {
      // ignora env malformada
    }
  }
  if (originAutorizada.startsWith('http:') || originAutorizada.startsWith('https:')) {
    return `${originAutorizada}/api/google-token`;
  }
  return `${ORIGEM_PADRAO}/api/google-token`;
}

export function hashSha256Hex(valor: string): string {
  return crypto.createHash('sha256').update(valor, 'utf8').digest('hex');
}

export function gerarStateOAuth(): { state: string; stateHash: string } {
  const state = crypto.randomBytes(32).toString('base64url');
  return { state, stateHash: hashSha256Hex(state) };
}

export function gerarPkce(): { codeVerifier: string; codeChallenge: string } {
  const codeVerifier = crypto.randomBytes(32).toString('base64url');
  const codeChallenge = crypto.createHash('sha256').update(codeVerifier, 'ascii').digest('base64url');
  return { codeVerifier, codeChallenge };
}

/**
 * Valida se os escopos efetivamente concedidos pelo Google cobrem os 3 escopos mínimos necessários.
 * Também detecta concessões parciais (quando o usuário desmarca permissões na tela de consentimento).
 */
export function validarEscoposConcedidos(scopeRaw?: string | null): {
  verificado: boolean;
  completo: boolean;
  faltantes: string[];
  possuiEscopoAmploLegado: boolean;
} {
  if (typeof scopeRaw !== 'string' || !scopeRaw.trim()) {
    return { verificado: false, completo: true, faltantes: [], possuiEscopoAmploLegado: false };
  }
  const concedidos = new Set(scopeRaw.trim().split(/\s+/).filter(Boolean));
  const temLista = concedidos.has(`${SCOPE_CALENDAR_BASE}.calendarlist.readonly`)
    || concedidos.has(`${SCOPE_CALENDAR_BASE}.readonly`)
    || concedidos.has(SCOPE_CALENDAR_BASE);
  const temLeituraEventos = concedidos.has(`${SCOPE_CALENDAR_BASE}.events.readonly`)
    || concedidos.has(`${SCOPE_CALENDAR_BASE}.events`)
    || concedidos.has(`${SCOPE_CALENDAR_BASE}.readonly`)
    || concedidos.has(SCOPE_CALENDAR_BASE);
  const temAgendaApp = concedidos.has(`${SCOPE_CALENDAR_BASE}.app.created`)
    || concedidos.has(SCOPE_CALENDAR_BASE);

  const faltantes: string[] = [];
  if (!temLista) faltantes.push(`${SCOPE_CALENDAR_BASE}.calendarlist.readonly`);
  if (!temLeituraEventos) faltantes.push(`${SCOPE_CALENDAR_BASE}.events.readonly`);
  if (!temAgendaApp) faltantes.push(`${SCOPE_CALENDAR_BASE}.app.created`);

  const possuiEscopoAmploLegado = concedidos.has(`${SCOPE_CALENDAR_BASE}.events`) || concedidos.has(SCOPE_CALENDAR_BASE);
  return {
    verificado: true,
    completo: faltantes.length === 0,
    faltantes,
    possuiEscopoAmploLegado,
  };
}

/**
 * Impede qualquer gravação na agenda principal ("primary") ou no e-mail pessoal do usuário.
 */
export function ehCalendarioProibidoEscrita(calendarId?: string | null, emailUsuario?: string | null): boolean {
  const id = String(calendarId || '').trim().toLowerCase();
  if (!id) return true;
  if (id === 'primary') return true;
  const email = String(emailUsuario || '').trim().toLowerCase();
  if (email && id === email) return true;
  return false;
}

/**
 * Confirma que uma agenda secundária pertence legitimamente ao Dito pelo marcador explícito,
 * sem confiar apenas no título "Dito" ou "Tempus".
 */
export function agendaGerenciadaConfirmada(
  cal: { id?: string; primary?: boolean; accessRole?: string; description?: string | null },
  emailUsuario?: string | null
): boolean {
  if (!cal?.id || cal.primary) return false;
  if (cal.accessRole && cal.accessRole !== 'owner') return false;
  if (ehCalendarioProibidoEscrita(cal.id, emailUsuario)) return false;
  return String(cal.description || '').includes(MARCADOR_AGENDA_DITO);
}

/**
 * Valida titularidade de um evento antes de editar ou excluir:
 * - Se houver ditoTaskId, deve corresponder exatamente à tarefa esperada.
 * - Para eventos legados sem ditoTaskId, exige assinatura textual do Dito e rejeita eventos manuais pessoais.
 */
export function eventoPertenceAoDito(
  ev: { description?: string | null; extendedProperties?: { private?: Record<string, string | undefined> } } | null | undefined,
  taskIdEsperado?: string | null
): boolean {
  if (!ev || typeof ev !== 'object') return false;
  const priv = ev.extendedProperties?.private || {};
  const taskIdEvento = priv.ditoTaskId ? String(priv.ditoTaskId).trim() : '';
  if (taskIdEvento) {
    if (!taskIdEsperado) return true;
    return taskIdEvento === String(taskIdEsperado).trim();
  }
  if (!taskIdEsperado && priv.ditoOrigem === 'aniversario') return true;
  const desc = String(ev.description || '').trim();
  return desc === 'Criado pelo Dito' || desc.startsWith('Primeiro passo:');
}

function derivarChaveAes256(keyMaterial?: string): Buffer | null {
  const raw = (keyMaterial ?? process.env.GOOGLE_TOKENS_ENCRYPTION_KEY ?? '').trim();
  if (raw.length < 16) return null;
  return crypto.createHash('sha256').update(raw, 'utf8').digest();
}

export function criptografiaAtiva(keyMaterial?: string): boolean {
  return derivarChaveAes256(keyMaterial) !== null;
}

/**
 * Cifra texto sensível (refresh_token ou code_verifier) com AES-256-GCM usando chave exclusiva do servidor.
 * Se a chave ainda não estiver configurada no ambiente, mantém compatibilidade segura na transição.
 */
export function cifrarSegredoServidor(
  plaintext: string,
  keyMaterial?: string
): { valor: string; cifrado: boolean; versaoChave: number } {
  const chave = derivarChaveAes256(keyMaterial);
  if (!chave) {
    return { valor: plaintext, cifrado: false, versaoChave: 0 };
  }
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', chave, iv);
  const enc = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    valor: `${PREFIXO_CIFRADO}${iv.toString('base64url')}:${tag.toString('base64url')}:${enc.toString('base64url')}`,
    cifrado: true,
    versaoChave: 1,
  };
}

/**
 * Decifra segredo armazenado. Suporta transição suave entre tokens legados (texto puro) e cifrados (enc:v1:).
 */
export function decifrarSegredoServidor(stored: string, keyMaterial?: string): string | null {
  if (!stored) return null;
  if (!stored.startsWith(PREFIXO_CIFRADO)) {
    return stored;
  }
  const chave = derivarChaveAes256(keyMaterial);
  if (!chave) return null;
  try {
    const partes = stored.slice(PREFIXO_CIFRADO.length).split(':');
    if (partes.length !== 3) return null;
    const iv = Buffer.from(partes[0], 'base64url');
    const tag = Buffer.from(partes[1], 'base64url');
    const data = Buffer.from(partes[2], 'base64url');
    const decipher = crypto.createDecipheriv('aes-256-gcm', chave, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
  } catch {
    return null;
  }
}

/**
 * Garante que mensagens de erro nunca vazem tokens, códigos OAuth ou segredos.
 */
export function erroGoogleSeguro(detalhe?: string): { erro: string; needsReconnect: boolean; code: string } {
  const d = String(detalhe || '').toLowerCase();
  if (/invalid_grant|revoked|expired|unauthorized|invalid_token|401|403|insufficient/.test(d)) {
    return {
      erro: 'A autorização do Google Agenda expirou ou foi revogada. Conecte novamente.',
      needsReconnect: true,
      code: 'GOOGLE_REAUTH_REQUIRED',
    };
  }
  return {
    erro: 'Não foi possível comunicar com o Google Agenda agora. Sua agenda interna do Dito continua disponível.',
    needsReconnect: false,
    code: 'GOOGLE_UNAVAILABLE',
  };
}
