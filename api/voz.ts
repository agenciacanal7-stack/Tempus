// Voz natural: transforma um texto curto em áudio com a voz do Gemini (sem som robótico).
// Devolve um WAV em base64. Se nenhum modelo de voz responder, o app usa a voz do aparelho.
import { type SupabaseClient } from '@supabase/supabase-js';
import { chavesGemini, criarClienteServico, verificarAcessoConta, verificarEstadoIAPausada, verificarUsoIA } from './_controle.js';
import { avaliarConformidadePrivacidade, registrarMetricaIA } from './_provedor_ia.js';

export const config = { maxDuration: 60 };

type Req = { method?: string; headers: Record<string, string | string[] | undefined>; body?: unknown };
type Res = { setHeader?: (k: string, v: string) => void; status: (n: number) => { json: (b: unknown) => void } };

export type DepsVoz = {
  db?: SupabaseClient;
  chaves?: string[];
  fetchImpl?: typeof fetch;
  exigirAssinaturaAtiva?: boolean;
  agora?: Date;
};

const MODELOS = ['gemini-3.8-flash-lite-tts', 'gemini-3.8-flash-tts', 'gemini-3.1-flash-tts-preview', 'gemini-2.5-flash-preview-tts'];
export const VOZES = ['Sulafat', 'Achird', 'Vindemiatrix', 'Aoede', 'Puck', 'Charon'];

function wav(pcm: Buffer, rate = 24000) {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVE', 8); h.write('fmt ', 12);
  h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(rate, 24);
  h.writeUInt32LE(rate * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}

export async function processarVoz(req: Req, res: Res, deps?: DepsVoz) {
  res.setHeader?.('Cache-Control', 'no-store');
  res.setHeader?.('Pragma', 'no-cache');
  res.setHeader?.('X-Content-Type-Options', 'nosniff');

  if (req.method !== 'POST') return res.status(405).json({ erro: 'Use POST.' });

  const db = deps?.db ?? criarClienteServico();
  if (!db) {
    return res.status(503).json({ erro: 'Serviço indisponível no momento. Acesso bloqueado por segurança.' });
  }

  // Autorização centralizada no servidor ANTES de ler conteúdo, contar cota ou acionar provedor externo.
  const acesso = await verificarAcessoConta(db, req.headers.authorization, {
    recurso: 'voz',
    agoraMs: deps?.agora?.getTime(),
    exigirAssinaturaAtiva: deps?.exigirAssinaturaAtiva,
  });
  if (!acesso.ok) {
    return res.status(acesso.httpStatus).json({ erro: acesso.erro });
  }

  let b: { texto?: string; voz?: string; estilo?: string };
  try {
    b = (typeof req.body === 'string' ? JSON.parse(req.body) : req.body) as { texto?: string; voz?: string; estilo?: string };
  } catch {
    return res.status(400).json({ erro: 'Corpo da requisição inválido.' });
  }
  const texto = String(b?.texto || '').slice(0, 2500);
  if (!texto) return res.status(400).json({ erro: 'Sem texto.' });

  // Bloqueios globais de pausa e conformidade de privacidade antes de verificar chave ou consumir cota.
  const estadoPausaInicial = await verificarEstadoIAPausada(db);
  if (estadoPausaInicial.pausada) {
    registrarMetricaIA({ modalidade: 'voz', bloqueioPausa: true });
    return res.status(503).json({ erro: estadoPausaInicial.erro });
  }
  const confPriv = avaliarConformidadePrivacidade();
  if (!confPriv.autorizado) {
    registrarMetricaIA({ modalidade: 'voz', bloqueioPrivacidade: true });
    return res.status(403).json({ erro: confPriv.motivo });
  }

  const chaves = deps?.chaves ?? chavesGemini();
  if (!chaves.length) return res.status(501).json({ erro: 'Serviço de voz ainda não configurado.' });

  const requestIdRaw = Array.isArray(req.headers['x-request-id']) ? req.headers['x-request-id'][0] : req.headers['x-request-id'];
  const plataformaRaw = Array.isArray(req.headers['x-dito-plataforma']) ? req.headers['x-dito-plataforma'][0] : req.headers['x-dito-plataforma'];

  const perm = await verificarUsoIA(db, acesso.user, 'voz', {
    contemDadosPessoais: true,
    requestId: requestIdRaw ? String(requestIdRaw).slice(0, 120) : null,
    plataforma: plataformaRaw ? String(plataformaRaw).slice(0, 40) : null,
    agora: deps?.agora,
    exigirAssinaturaAtiva: deps?.exigirAssinaturaAtiva,
  });
  if (!perm.permitido) return res.status(perm.status || 429).json({ erro: perm.erro });

  const voz = VOZES.includes(String(b.voz)) ? String(b.voz) : 'Sulafat';
  const estilo = String(b.estilo || 'calorosa, calma e natural, como uma amiga brasileira conversando, com emoção e pausas naturais');
  const gkey = chaves[0];
  const fetchFn = deps?.fetchImpl ?? fetch;
  const t0 = Date.now();
  let limite = false;

  for (const m of MODELOS) {
    const corpos = [
      { contents: [{ role: 'user', parts: [{ text: texto, speech_metadata: { style: estilo } }] }], generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { voice: voz } } } },
      { systemInstruction: { parts: [{ text: `Leia em voz alta, em português do Brasil, SOMENTE o texto da mensagem, palavra por palavra. Não diga nenhuma instrução. Tom: ${estilo}.` }] }, contents: [{ role: 'user', parts: [{ text: texto }] }], generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voz } } } } },
      { contents: [{ role: 'user', parts: [{ text: texto }] }], generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voz } } } } },
    ];
    for (const corpo of corpos) {
      const estadoPausa = await verificarEstadoIAPausada(db);
      if (estadoPausa.pausada) {
        registrarMetricaIA({ modalidade: 'voz', bloqueioPausa: true });
        return res.status(503).json({ erro: estadoPausa.erro });
      }
      try {
        const r = await fetchFn(`https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': gkey }, body: JSON.stringify(corpo), signal: AbortSignal.timeout(12000) });
        const j = (await r.json().catch(() => ({}))) as {
          candidates?: Array<{ content?: { parts?: Array<{ inlineData?: { data: string; mimeType?: string } }> } }>;
        };
        if (!r.ok) {
          if (r.status === 429) limite = true;
          if (r.status === 404 || r.status === 429) break;
          continue;
        }
        if ((await verificarEstadoIAPausada(db)).pausada) {
          registrarMetricaIA({ modalidade: 'voz', bloqueioPausa: true });
          return res.status(503).json({ erro: 'A IA está pausada temporariamente pelo administrador.' });
        }
        const parte = j?.candidates?.[0]?.content?.parts?.find((p: { inlineData?: { data: string } }) => p.inlineData);
        const d = parte?.inlineData as { data: string; mimeType?: string } | undefined;
        if (!d?.data) { continue; }
        let buf = Buffer.from(d.data, 'base64');
        const mime = (d.mimeType || '').toLowerCase();
        if (!mime.includes('wav') && buf.subarray(0, 4).toString() !== 'RIFF') {
          const rate = Number(/rate=(\d+)/.exec(mime)?.[1]) || 24000;
          buf = wav(buf, rate);
        }
        registrarMetricaIA({ modalidade: 'voz', sucesso: true, latenciaMs: Date.now() - t0, tokensEntrada: Math.ceil(texto.length / 4) });
        return res.status(200).json({ audio: buf.toString('base64'), mime: 'audio/wav', modelo: m });
      } catch {
        // Segue para a próxima variação/modelo sem expor detalhes técnicos externos.
      }
    }
    if (limite) break;
  }
  registrarMetricaIA({ modalidade: 'voz', erro: true, latenciaMs: Date.now() - t0 });
  if (limite) return res.status(429).json({ erro: 'Nosso guia de voz está descansando agora. Depois ele volta.' });
  return res.status(502).json({ erro: 'Nosso guia de voz precisou de uma pausa agora. Tente de novo em instantes.' });
}

export default async function handler(req: Req, res: Res) {
  return processarVoz(req, res);
}
