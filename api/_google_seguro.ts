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
const PREFIXO_CIFRADO_V1 = 'enc:v1:';
const PREFIXO_CIFRADO_V2 = 'enc:v2:';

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
    const host = u.hostname.toLowerCase();
    const ehLocal = host === 'localhost' || host === '127.0.0.1';
    if (origensExtrasEnv().includes(canonico)) {
      if (!ehLocal && u.protocol !== 'https:') return null;
      return canonico;
    }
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

export function compararSeguro(a: string, b: string): boolean {
  const ba = Buffer.from(String(a), 'utf8');
  const bb = Buffer.from(String(b), 'utf8');
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

/**
 * Gera identificador de evento compatível com a Google Calendar API (base32hex [a-v0-9], 26 chars).
 */
export function gerarEventIdGoogle(): string {
  const alfabeto = '0123456789abcdefghijklmnopqrstuv';
  const bytes = crypto.randomBytes(26);
  let out = '';
  for (let i = 0; i < 26; i++) {
    out += alfabeto[bytes[i] & 31];
  }
  return out;
}

/**
 * Identificador opaco (sem PII) que vincula eventos criados pelo Dito à conta autenticada.
 */
export function hashProprietarioDito(userId: string): string {
  return hashSha256Hex(`dito:owner:v1:${String(userId || '').trim()}`).slice(0, 32);
}

/**
 * Chave determinística para evitar duplicidade ao criar aniversários na agenda dedicada do Dito.
 */
export function hashAniversarioDito(userId: string, nome: string, data: string): string {
  const normNome = String(nome || '').trim().toLowerCase().replace(/\s+/g, ' ');
  return hashSha256Hex(`dito:bday:v1:${String(userId || '').trim()}:${normNome}:${String(data || '').trim()}`).slice(0, 24);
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
 * Valida se os escopos efetivamente concedidos pelo Google cobrem exatamente os 3 escopos mínimos necessários.
 * Detecta concessões parciais (inclusive string vazia) e escopos amplos legados.
 */
export function validarEscoposConcedidos(scopeRaw?: string | null): {
  verificado: boolean;
  completo: boolean;
  faltantes: string[];
  possuiEscopoAmploLegado: boolean;
} {
  if (scopeRaw === undefined || scopeRaw === null) {
    return { verificado: false, completo: true, faltantes: [], possuiEscopoAmploLegado: false };
  }
  const texto = String(scopeRaw).trim();
  if (!texto) {
    return {
      verificado: true,
      completo: false,
      faltantes: [...ESCOPOS_MINIMOS_GOOGLE_AGENDA_LISTA],
      possuiEscopoAmploLegado: false,
    };
  }
  const concedidos = new Set(texto.split(/\s+/).filter(Boolean));
  const temLista = concedidos.has(`${SCOPE_CALENDAR_BASE}.calendarlist.readonly`);
  const temLeituraEventos = concedidos.has(`${SCOPE_CALENDAR_BASE}.events.readonly`);
  const temAgendaApp = concedidos.has(`${SCOPE_CALENDAR_BASE}.app.created`);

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
 * Confirma que uma agenda secundária pertence legitimamente ao Dito pelo marcador estrutural e papel de proprietário,
 * sem confiar apenas no título "Dito" ou "Tempus". A escrita ainda depende do escopo calendar.app.created no Google.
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
 * Valida titularidade estrutural de um evento antes de editar ou excluir:
 * - Nunca confia em título, descrição ou marcadores textuais públicos.
 * - Exige metadados privados estruturados (extendedProperties.private) vinculados à tarefa e, quando presente, ao hash da conta.
 * - Em operações de escrita no servidor (AG-03.5), exige-se TAMBÉM o vínculo em public.google_event_links.
 */
export function eventoPertenceAoDito(
  ev: { description?: string | null; extendedProperties?: { private?: Record<string, string | undefined> } } | null | undefined,
  taskIdEsperado?: string | null,
  userIdEsperado?: string | null
): boolean {
  if (!ev || typeof ev !== 'object') return false;
  const priv = ev.extendedProperties?.private;
  if (!priv || typeof priv !== 'object') return false;

  if (priv.ditoApp && String(priv.ditoApp).trim() !== 'dito') return false;
  if (priv.ditoManaged && String(priv.ditoManaged).trim() !== 'true') return false;

  const ownerHashEvento = priv.ditoOwnerHash ? String(priv.ditoOwnerHash).trim() : '';
  if (ownerHashEvento && userIdEsperado) {
    const ownerEsperado = hashProprietarioDito(userIdEsperado);
    if (!compararSeguro(ownerHashEvento, ownerEsperado)) return false;
  }

  const taskIdEvento = priv.ditoTaskId ? String(priv.ditoTaskId).trim() : '';
  if (taskIdEsperado) {
    if (!taskIdEvento) return false;
    return compararSeguro(taskIdEvento, String(taskIdEsperado).trim());
  }

  if (taskIdEvento) return true;
  return priv.ditoOrigem === 'aniversario' && String(priv.ditoManaged || '').trim() === 'true';
}

function decodificarChave32Bytes(keyMaterial?: string): Buffer | null {
  const raw = (keyMaterial ?? process.env.GOOGLE_TOKENS_ENCRYPTION_KEY ?? '').trim();
  if (!raw) return null;
  if (/^[0-9a-fA-F]{64}$/.test(raw)) {
    const buf = Buffer.from(raw, 'hex');
    return buf.length === 32 ? buf : null;
  }
  const b64 = raw.replace(/-/g, '+').replace(/_/g, '/');
  if (!/^[A-Za-z0-9+/]+=*$/.test(b64)) return null;
  const padded = b64 + '='.repeat((4 - (b64.length % 4)) % 4);
  try {
    const buf = Buffer.from(padded, 'base64');
    return buf.length === 32 ? buf : null;
  } catch {
    return null;
  }
}

function derivarChaveLegadaV1(keyMaterial?: string): Buffer | null {
  const raw = (keyMaterial ?? process.env.GOOGLE_TOKENS_ENCRYPTION_KEY ?? '').trim();
  if (raw.length < 16) return null;
  return crypto.createHash('sha256').update(raw, 'utf8').digest();
}

export function chaveCifragemValida(keyMaterial?: string): boolean {
  return decodificarChave32Bytes(keyMaterial) !== null;
}

export function criptografiaAtiva(keyMaterial?: string): boolean {
  return chaveCifragemValida(keyMaterial);
}

/**
 * Cifra texto sensível (refresh_token ou code_verifier) com AES-256-GCM (formato enc:v2:).
 * AG-03.5: obrigatória — lança erro se a chave estiver ausente ou inválida. Nunca grava texto simples.
 */
export function cifrarSegredoServidor(
  plaintext: string,
  keyMaterial?: string
): { valor: string; cifrado: true; versaoChave: 2 } {
  const chave = decodificarChave32Bytes(keyMaterial);
  if (!chave) {
    const err = new Error('GOOGLE_ENCRYPTION_KEY_MISSING');
    (err as { code?: string }).code = 'GOOGLE_ENCRYPTION_KEY_MISSING';
    throw err;
  }
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', chave, iv);
  const enc = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    valor: `${PREFIXO_CIFRADO_V2}${iv.toString('base64url')}:${tag.toString('base64url')}:${enc.toString('base64url')}`,
    cifrado: true,
    versaoChave: 2,
  };
}

/**
 * Decifra segredo armazenado.
 * - enc:v2: usa chave direta de 32 bytes (base64/hex).
 * - enc:v1: mantém leitura retrocompatível (SHA-256 da chave).
 * - Texto simples legado: retorna para permitir recifragem na leitura (se houver chave válida).
 */
export function decifrarSegredoServidor(stored: string, keyMaterial?: string): string | null {
  if (!stored) return null;
  if (stored.startsWith(PREFIXO_CIFRADO_V2)) {
    const chave = decodificarChave32Bytes(keyMaterial);
    if (!chave) return null;
    try {
      const partes = stored.slice(PREFIXO_CIFRADO_V2.length).split(':');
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
  if (stored.startsWith(PREFIXO_CIFRADO_V1)) {
    const chave = derivarChaveLegadaV1(keyMaterial);
    if (!chave) return null;
    try {
      const partes = stored.slice(PREFIXO_CIFRADO_V1.length).split(':');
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
  return stored;
}

/**
 * Indica se o segredo armazenado precisa ser regravado no formato enc:v2:.
 */
export function precisaRecifrarSegredo(stored: string): boolean {
  return Boolean(stored) && !stored.startsWith(PREFIXO_CIFRADO_V2);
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
