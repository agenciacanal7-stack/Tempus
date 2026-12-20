// O app de Mac busca aqui os avisos que o servidor preparou para ele.
// Menor privilégio: push_subscriptions e desktop_queue são consultados e removidos exclusivamente
// com cliente Supabase vinculado ao JWT do usuário (RLS ativo), sem fallback para service_role.
import type { SupabaseClient } from '@supabase/supabase-js';
import { criarClienteServico, criarClienteUsuarioJWT, verificarAcessoConta } from './_controle.js';

export type AvisosReq = {
  method?: string;
  url?: string;
  headers?: Record<string, string | string[] | undefined>;
};
export type AvisosRes = {
  status: (n: number) => { json: (b: unknown) => void };
};

const DEVICE_RE = /^[a-f0-9-]{30,80}$/i;

function lerHeader(headers: AvisosReq['headers'], nome: string): string {
  if (!headers) return '';
  const alvo = nome.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === alvo) {
      return Array.isArray(v) ? String(v[0] || '').trim() : String(v || '').trim();
    }
  }
  return '';
}

function extrairBearer(headers: AvisosReq['headers']): string {
  const auth = lerHeader(headers, 'authorization');
  const m = /^Bearer\s+([^\s]+)$/i.exec(auth);
  return m ? m[1].trim() : '';
}

function extrairDeviceId(req: AvisosReq): string {
  const viaHeader = lerHeader(req.headers, 'x-dito-device');
  if (viaHeader) return viaHeader;
  try {
    return new URL(req.url || '/', 'https://x').searchParams.get('d') || '';
  } catch {
    return '';
  }
}

export async function processarAvisosDesktop(
  req: AvisosReq,
  res: AvisosRes,
  deps: {
    userDb?: SupabaseClient | null;
    serviceDb?: SupabaseClient | null;
    // Compatibilidade com testes antigos
    authDb?: SupabaseClient;
    queueDb?: SupabaseClient;
    agoraMs?: () => number;
  },
) {
  if (req.method && req.method !== 'GET') {
    return res.status(405).json({ erro: 'Método não permitido.', avisos: [] });
  }

  // Rejeita qualquer tentativa de enviar token na URL.
  try {
    const sp = new URL(req.url || '/', 'https://x').searchParams;
    if (sp.has('token') || sp.has('access_token') || sp.has('jwt') || sp.has('k')) {
      return res.status(400).json({ erro: 'Envie a autenticação apenas no cabeçalho Authorization.', avisos: [] });
    }
  } catch { /* segue */ }

  const jwt = extrairBearer(req.headers);
  if (!jwt) {
    return res.status(401).json({ erro: 'Autenticação obrigatória.', avisos: [] });
  }

  const d = extrairDeviceId(req);
  if (!DEVICE_RE.test(d)) {
    return res.status(400).json({ erro: 'Dispositivo inválido.', avisos: [] });
  }

  const serviceDb = deps.serviceDb ?? deps.queueDb ?? null;
  const userDb = deps.userDb ?? deps.authDb ?? null;
  // Nunca faz fallback privilegiado: exige cliente JWT (RLS) explícito.
  if (!serviceDb || !userDb) {
    return res.status(500).json({ erro: 'Configuração de segurança do servidor incompleta.', avisos: [] });
  }

  const acesso = await verificarAcessoConta(serviceDb, jwt);
  if (!acesso.ok) {
    return res.status(acesso.httpStatus).json({ erro: acesso.erro, avisos: [] });
  }
  const userId = acesso.user.id;
  const endpoint = `desktop:${d}`;

  try {
    // Menor privilégio (RLS ativo): confirma que o dispositivo pertence ao usuário autenticado.
    const { data: sub, error: subErr } = await userDb
      .from('push_subscriptions')
      .select('id, user_id')
      .eq('endpoint', endpoint)
      .eq('user_id', userId)
      .maybeSingle();

    if (subErr) {
      return res.status(503).json({ erro: 'Falha temporária ao verificar dispositivo.', avisos: [] });
    }
    if (!sub) {
      return res.status(403).json({ erro: 'Dispositivo não autorizado para esta conta.', avisos: [] });
    }

    // Lê e remove apenas avisos da própria conta e dispositivo via cliente JWT (RLS ativo).
    const { data, error: qErr } = await userDb
      .from('desktop_queue')
      .select('id, title, body, created_at')
      .eq('user_id', userId)
      .eq('endpoint', endpoint)
      .order('id')
      .limit(20);

    if (qErr) {
      return res.status(503).json({ erro: 'Falha temporária ao consultar avisos.', avisos: [] });
    }

    const rows = (data || []) as { id: number; title: string; body: string; created_at: string }[];
    if (rows.length) {
      const { error: delErr } = await userDb
        .from('desktop_queue')
        .delete()
        .eq('user_id', userId)
        .eq('endpoint', endpoint)
        .in('id', rows.map((r) => r.id));
      if (delErr) {
        return res.status(503).json({ erro: 'Falha temporária ao atualizar fila de avisos.', avisos: [] });
      }
    }

    const agora = deps.agoraMs ? deps.agoraMs() : Date.now();
    // Avisos com mais de 15 min de atraso (Mac dormindo) não fazem mais sentido.
    const fresh = rows.filter((r) => agora - new Date(r.created_at).getTime() < 15 * 60000);
    return res.status(200).json({
      avisos: fresh.map((r) => ({ uid: userId, escopo: 'individual', title: r.title, body: r.body })),
    });
  } catch {
    return res.status(503).json({ erro: 'Falha temporária de conexão.', avisos: [] });
  }
}

export default async function handler(req: AvisosReq, res: AvisosRes) {
  const jwt = extrairBearer(req.headers);
  if (!jwt) {
    return res.status(401).json({ erro: 'Autenticação obrigatória.', avisos: [] });
  }
  const serviceDb = criarClienteServico();
  const userDb = criarClienteUsuarioJWT(jwt);
  // Sem fallback para service_role: se faltar SUPABASE_ANON_KEY ou SUPABASE_SERVICE_ROLE_KEY, bloqueia.
  if (!serviceDb || !userDb) {
    return res.status(500).json({ erro: 'Configuração do servidor incompleta.', avisos: [] });
  }

  return processarAvisosDesktop(req, res, { userDb, serviceDb });
}
