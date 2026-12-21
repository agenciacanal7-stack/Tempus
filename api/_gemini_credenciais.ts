// Chaves alternativas para conteúdo público aprovado. Não alterna para burlar cotas,
// restrições de origem, políticas de segurança ou falhas de permissão genéricas.
export function chavesGeminiPublicas(): string[] {
  return [...new Set([process.env.GEMINI_API_KEY, process.env.GEMINI_API_KEY_2, process.env.GEMINI_API_KEY_3]
    .map(v => (v || '').trim()).filter(Boolean))];
}
export function credencialGeminiInvalida(status: number, resposta: unknown): boolean {
  if (![400, 401, 403].includes(status)) return false;
  const erro = (resposta as { error?: { details?: { '@type'?: string; reason?: string }[] } } | null)?.error;
  return Array.isArray(erro?.details) && erro.details.some(d =>
    d?.['@type'] === 'type.googleapis.com/google.rpc.ErrorInfo' &&
    ['API_KEY_INVALID', 'API_KEY_EXPIRED'].includes(d.reason || ''));
}

export async function solicitarGeminiComCredenciais(params: {
  chaves: string[];
  modelo: string;
  corpo: unknown;
  fetchImpl?: typeof fetch;
  checarPausa: () => Promise<boolean>;
  timeoutMs?: number;
  prazoMs?: number;
}) {
  const chaves = [...new Set(params.chaves.map(x => x.trim()).filter(Boolean))].slice(0, 3);
  const request = params.fetchImpl || fetch;
  let resposta: Response | undefined;
  let json: unknown;
  const prazo = Date.now() + (params.prazoMs || 36000);
  for (const chave of chaves) {
    if (await params.checarPausa()) return { pausada: true as const };
    const restante = prazo - Date.now();
    if (restante <= 0) break;
    resposta = await request(`https://generativelanguage.googleapis.com/v1beta/models/${params.modelo}:generateContent`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json', 'x-goog-api-key': chave},
      body: JSON.stringify(params.corpo),
      signal: AbortSignal.timeout(Math.min(restante, params.timeoutMs || 12000)),
    });
    json = await resposta.json().catch(() => ({}));
    if (!credencialGeminiInvalida(resposta.status, json)) break;
  }
  return { pausada: false as const, resposta, json };
}
