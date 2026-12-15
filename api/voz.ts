// Voz natural: transforma um texto curto em áudio com a voz do Gemini (sem som robótico).
// Devolve um WAV em base64. Se nenhum modelo de voz responder, o app usa a voz do aparelho.
import { createClient } from '@supabase/supabase-js';
import { chavesGemini, verificarUsoIA } from './_controle.js';

export const config = { maxDuration: 60 };

type Req = { method?: string; headers: Record<string, string | string[] | undefined>; body?: unknown };
type Res = { status: (n: number) => { json: (b: unknown) => void } };

const MODELOS = ['gemini-3.8-flash-lite-tts', 'gemini-3.8-flash-tts', 'gemini-3.1-flash-tts-preview', 'gemini-2.5-flash-preview-tts'];
export const VOZES = ['Sulafat', 'Achird', 'Vindemiatrix', 'Aoede', 'Puck', 'Charon'];

function wav(pcm: Buffer, rate = 24000) {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVE', 8); h.write('fmt ', 12);
  h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(rate, 24);
  h.writeUInt32LE(rate * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}

export default async function handler(req: Req, res: Res) {
  if (req.method !== 'POST') return res.status(405).json({ erro: 'Use POST.' });
  const chaves = chavesGemini();
  if (!chaves.length) return res.status(501).json({ erro: 'Falta GEMINI_API_KEY.' });
  const db = createClient(process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '', process.env.SUPABASE_SERVICE_ROLE_KEY || '', { auth: { persistSession: false } });
  const { data: u } = await db.auth.getUser(String(req.headers.authorization || '').replace('Bearer ', ''));
  if (!u.user) return res.status(401).json({ erro: 'Entre de novo no Dito.' });

  const b = (typeof req.body === 'string' ? JSON.parse(req.body) : req.body) as { texto?: string; voz?: string; estilo?: string };
  const texto = String(b?.texto || '').slice(0, 2500);
  if (!texto) return res.status(400).json({ erro: 'Sem texto.' });

  const perm = await verificarUsoIA(db, u.user, 'voz');
  if (!perm.permitido) return res.status(429).json({ erro: perm.erro });
  const voz = VOZES.includes(String(b.voz)) ? String(b.voz) : 'Sulafat';
  const estilo = String(b.estilo || 'calorosa, calma e natural, como uma amiga brasileira conversando, com emoção e pausas naturais');
  const erros: string[] = [];
  let limite = false;
  for (const gkey of chaves) {
    for (const m of MODELOS) {
      // Formato novo (voice + speech_metadata); se recusar, o antigo com o tom na instrução de sistema; por fim, só o texto.
      const corpos = [
        { contents: [{ role: 'user', parts: [{ text: texto, speech_metadata: { style: estilo } }] }], generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { voice: voz } } } },
        // O jeito de falar vai como instrução de sistema: nunca no texto, para a voz não ler o comando em voz alta.
        { systemInstruction: { parts: [{ text: `Leia em voz alta, em português do Brasil, SOMENTE o texto da mensagem, palavra por palavra. Não diga nenhuma instrução. Tom: ${estilo}.` }] }, contents: [{ role: 'user', parts: [{ text: texto }] }], generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voz } } } } },
        { contents: [{ role: 'user', parts: [{ text: texto }] }], generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voz } } } } },
      ];
      for (const corpo of corpos) {
        try {
          const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': gkey }, body: JSON.stringify(corpo), signal: AbortSignal.timeout(12000) });
          const j = await r.json().catch(() => ({}));
          if (!r.ok) {
            if (r.status === 429) limite = true;
            erros.push(`${m} (${r.status}): ${j?.error?.message?.slice(0, 90) || r.status}`);
            if (r.status === 404 || r.status === 429) break;
            continue;
          }
          const parte = j?.candidates?.[0]?.content?.parts?.find((p: { inlineData?: { data: string } }) => p.inlineData);
          const d = parte?.inlineData as { data: string; mimeType?: string } | undefined;
          if (!d?.data) { erros.push(`${m}: sem áudio`); continue; }
          let buf = Buffer.from(d.data, 'base64');
          const mime = (d.mimeType || '').toLowerCase();
          if (!mime.includes('wav') && buf.subarray(0, 4).toString() !== 'RIFF') {
            const rate = Number(/rate=(\d+)/.exec(mime)?.[1]) || 24000;
            buf = wav(buf, rate);
          }
          return res.status(200).json({ audio: buf.toString('base64'), mime: 'audio/wav', modelo: m });
        } catch (e) {
          erros.push(`${m}: ${e instanceof Error ? e.message.slice(0, 60) : 'timeout'}`);
        }
      }
    }
  }
  console.error('[voz] falhou:', erros);
  if (limite) return res.status(429).json({ erro: 'Nosso guia de voz está descansando agora. Depois ele volta.', detalhes: erros.slice(0, 4) });
  return res.status(502).json({ erro: 'Nosso guia de voz precisou de uma pausa agora. Tente de novo em instantes.', detalhes: erros.slice(0, 4) });
}
