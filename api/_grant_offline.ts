// Emissão e verificação criptográfica (ECDSA P-256 / ES256) de autorização offline limitada a 72h.
// A assinatura é gerada exclusivamente no servidor; o cliente só possui a chave pública fixada no build,
// impedindo qualquer adulteração ou renovação indevida no dispositivo.
import crypto from 'node:crypto';

export const JANELA_OFFLINE_MAX_MS = 72 * 60 * 60 * 1000; // 72h

export type PayloadGrantOfflineV3 = {
  v: 3;
  uid: string;
  email: string;
  status: 'aprovado';
  plano: string;
  feedbackAtivo: boolean;
  flags: Record<string, boolean>;
  iat: number; // epoch ms da última validação online no servidor
  exp: number; // epoch ms limite (iat + <= 72h)
  jti: string;
};

function b64urlEncode(buf: Buffer | string): string {
  return Buffer.from(buf).toString('base64url');
}

function carregarChavePrivadaServidor(pemOuJwkOverride?: string): crypto.KeyObject | null {
  const raw = (pemOuJwkOverride ?? process.env.OFFLINE_GRANT_PRIVATE_KEY_JWK ?? process.env.OFFLINE_GRANT_PRIVATE_KEY_PEM ?? '').trim();
  if (!raw) return null;
  try {
    if (raw.startsWith('{')) {
      const jwk = JSON.parse(raw) as crypto.webcrypto.JsonWebKey;
      return crypto.createPrivateKey({ key: jwk, format: 'jwk' });
    }
    return crypto.createPrivateKey(raw.replace(/\\n/g, '\n'));
  } catch {
    return null;
  }
}

export function emitirGrantOfflineAssinado(
  dados: {
    uid: string;
    email: string;
    plano: string;
    feedbackAtivo: boolean;
    flags: Record<string, boolean>;
    agoraMs?: number;
    validadeMs?: number;
  },
  privateKeyOverride?: string,
): { token: string; payload: PayloadGrantOfflineV3 } | null {
  const chavePrivada = carregarChavePrivadaServidor(privateKeyOverride);
  if (!chavePrivada) return null;

  const uid = String(dados.uid || '').trim();
  const email = String(dados.email || '').trim().toLowerCase();
  if (!uid || !email) return null;

  const agora = typeof dados.agoraMs === 'number' && Number.isFinite(dados.agoraMs) ? Math.floor(dados.agoraMs) : Date.now();
  const duracao = typeof dados.validadeMs === 'number' && dados.validadeMs > 0
    ? Math.min(Math.floor(dados.validadeMs), JANELA_OFFLINE_MAX_MS)
    : JANELA_OFFLINE_MAX_MS;

  const flagsLimpas: Record<string, boolean> = {};
  for (const [k, v] of Object.entries(dados.flags || {})) {
    if (typeof v === 'boolean') flagsLimpas[k] = v;
  }

  const payload: PayloadGrantOfflineV3 = {
    v: 3,
    uid,
    email,
    status: 'aprovado',
    plano: String(dados.plano || 'teste'),
    feedbackAtivo: Boolean(dados.feedbackAtivo),
    flags: flagsLimpas,
    iat: agora,
    exp: agora + duracao,
    jti: crypto.randomUUID(),
  };

  const header = { alg: 'ES256', typ: 'DITO-OFFLINE+JWT' };
  const input = `${b64urlEncode(JSON.stringify(header))}.${b64urlEncode(JSON.stringify(payload))}`;
  // dsaEncoding: 'ieee-p1363' gera assinatura r||s de 64 bytes compatível diretamente com Web Crypto SubtleCrypto.verify.
  const sig = crypto.sign('sha256', Buffer.from(input, 'utf8'), {
    key: chavePrivada,
    dsaEncoding: 'ieee-p1363',
  });
  return { token: `${input}.${b64urlEncode(sig)}`, payload };
}
