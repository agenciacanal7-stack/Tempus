// Rota autenticada para registro e revogação segura de dispositivos de notificação (M3 — Tarefa 1.4.5).
// - Deriva uid exclusivamente do JWT validado no servidor via verificarAcessoConta.
// - Opera sobre push_subscriptions e desktop_queue EXCLUSIVAMENTE com cliente JWT (RLS ativo), sem service_role.
// - Nunca força upsert de endpoint pertencente a outra conta (retorna 409 ENDPOINT_COLLISION para rotação no cliente).
// - Valida endpoint contra SSRF/URLs arbitrárias e nunca registra endpoints ou chaves em logs.
import type { SupabaseClient } from '@supabase/supabase-js';
import { criarClienteServico, criarClienteUsuarioJWT, verificarAcessoConta } from './_controle.js';
import { validarChavesPush, validarEndpointPushSeguro } from './_push_seguro.js';

export type DispositivoReq = {
  method?: string;
  headers?: Record<string, string | string[] | undefined>;
  body?: unknown;
};

export type DispositivoRes = {
  setHeader?: (name: string, value: string) => void;
  status: (n: number) => { json: (b: unknown) => void };
};

function lerHeader(headers: DispositivoReq['headers'], nome: string): string {
  if (!headers) return '';
  const alvo = nome.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === alvo) {
      return Array.isArray(v) ? String(v[0] || '').trim() : String(v || '').trim();
    }
  }
  return '';
}

function extrairBearer(headers: DispositivoReq['headers']): string {
  const auth = lerHeader(headers, 'authorization');
  const m = /^Bearer\s+([^\s]+)$/i.exec(auth);
  return m ? m[1].trim() : '';
}

function lerBody(req: DispositivoReq): Record<string, unknown> {
  if (!req.body) return {};
  if (typeof req.body === 'string') {
    try { return JSON.parse(req.body) as Record<string, unknown>; } catch { return {}; }
  }
  return req.body as Record<string, unknown>;
}

function sanitizarTz(tz: unknown): string {
  const limpo = typeof tz === 'string' ? tz.trim().slice(0, 64) : '';
  return /^[A-Za-z0-9_/+.-]{2,64}$/.test(limpo) ? limpo : 'America/Sao_Paulo';
}

function ehColisaoEndpoint(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  const code = String(err.code || '');
  const msg = String(err.message || '').toLowerCase();
  return code === '23505' || msg.includes('duplicate key') || msg.includes('unique constraint');
}

export async function processarDispositivo(
  req: DispositivoReq,
  res: DispositivoRes,
  deps: { serviceDb?: SupabaseClient | null; userDb?: SupabaseClient | null } = {},
) {
  if (typeof res.setHeader === 'function') {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('X-Content-Type-Options', 'nosniff');
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ erro: 'Método não permitido.' });
  }

  const jwt = extrairBearer(req.headers);
  if (!jwt) {
    return res.status(401).json({ erro: 'Autenticação obrigatória.' });
  }

  const serviceDb = deps.serviceDb !== undefined ? deps.serviceDb : criarClienteServico();
  const userDb = deps.userDb !== undefined ? deps.userDb : criarClienteUsuarioJWT(jwt);
  if (!serviceDb || !userDb) {
    return res.status(500).json({ erro: 'Configuração de segurança do servidor incompleta.' });
  }

  const acesso = await verificarAcessoConta(serviceDb, jwt);
  if (!acesso.ok) {
    return res.status(acesso.httpStatus).json({ erro: acesso.erro });
  }
  const uid = acesso.user.id;
  const body = lerBody(req);
  const acao = String(body.acao || '').trim();

  if (acao === 'registrar') {
    const endpoint = typeof body.endpoint === 'string' ? body.endpoint.trim() : '';
    const vEp = validarEndpointPushSeguro(endpoint);
    if (!vEp.valido) {
      return res.status(400).json({ erro: 'Endereço de notificação inválido ou não autorizado.', code: 'INVALID_ENDPOINT' });
    }
    const p256dh = vEp.tipo === 'webpush' ? String(body.p256dh || '').trim() : '-';
    const auth = vEp.tipo === 'webpush' ? String(body.auth || '').trim() : '-';
    if (!validarChavesPush(vEp.tipo, p256dh, auth)) {
      return res.status(400).json({ erro: 'Chaves de inscrição inválidas.', code: 'INVALID_KEYS' });
    }
    const tz = sanitizarTz(body.tz);

    // Verifica se o endpoint já pertence à própria conta (idempotência segura com RLS ativo).
    const { data: existente, error: errBusca } = await userDb
      .from('push_subscriptions')
      .select('id, user_id')
      .eq('endpoint', endpoint)
      .eq('user_id', uid)
      .maybeSingle();

    if (errBusca) {
      return res.status(503).json({ erro: 'Não foi possível validar o dispositivo agora.' });
    }

    if (existente && existente.user_id === uid) {
      const { error: errUpd } = await userDb
        .from('push_subscriptions')
        .update({ p256dh, auth, tz })
        .eq('id', existente.id)
        .eq('user_id', uid);
      if (errUpd) {
        return res.status(503).json({ erro: 'Não foi possível atualizar a inscrição do dispositivo.' });
      }
      return res.status(200).json({ ok: true, status: 'atualizado' });
    }

    // Insere exclusivamente para uid autenticado (nunca upsert sobrescrevendo outra conta).
    const { error: errIns } = await userDb
      .from('push_subscriptions')
      .insert({ user_id: uid, endpoint, p256dh, auth, tz });

    if (errIns) {
      if (ehColisaoEndpoint(errIns)) {
        // Endpoint já pertence a outra conta: jamais transfere titularidade; exige rotação no cliente.
        return res.status(409).json({
          erro: 'Este identificador de dispositivo ainda está vinculado a outra conta. Gere uma nova inscrição.',
          code: 'ENDPOINT_COLLISION',
        });
      }
      return res.status(503).json({ erro: 'Não foi possível registrar o dispositivo agora.' });
    }

    return res.status(200).json({ ok: true, status: 'registrado' });
  }

  if (acao === 'revogar') {
    const listaBruta = Array.isArray(body.endpoints)
      ? body.endpoints
      : typeof body.endpoint === 'string'
        ? [body.endpoint]
        : [];
    const validos = Array.from(
      new Set(
        listaBruta
          .filter((x): x is string => typeof x === 'string')
          .map((x) => x.trim())
          .filter((x) => validarEndpointPushSeguro(x).valido),
      ),
    ).slice(0, 10);

    if (!validos.length) {
      return res.status(200).json({ ok: true, revogados: 0 });
    }

    // Ordem obrigatória sob RLS (migration 020):
    // desktop_queue exige EXISTS em push_subscriptions para DELETE sob JWT;
    // portanto a fila Desktop DEVE ser limpa ANTES de remover o dispositivo em push_subscriptions.
    const desktopEps = validos.filter((ep) => ep.startsWith('desktop:'));
    if (desktopEps.length) {
      const { error: errDelQueue } = await userDb
        .from('desktop_queue')
        .delete()
        .eq('user_id', uid)
        .in('endpoint', desktopEps);
      if (errDelQueue) {
        return res.status(503).json({ erro: 'Não foi possível limpar a fila do dispositivo agora.' });
      }
    }

    // Revogação estritamente vinculada ao uid do JWT (RLS ativo): fila tardia de A jamais apaga vínculo de B.
    const { error: errDelSub } = await userDb
      .from('push_subscriptions')
      .delete()
      .eq('user_id', uid)
      .in('endpoint', validos);

    if (errDelSub) {
      return res.status(503).json({ erro: 'Não foi possível desvincular o dispositivo agora.' });
    }

    return res.status(200).json({ ok: true, revogados: validos.length });
  }

  return res.status(400).json({ erro: 'Ação inválida.' });
}

export default async function handler(req: DispositivoReq, res: DispositivoRes) {
  return processarDispositivo(req, res);
}
