// Biblioteca de música: recebe links do YouTube/YouTube Music, busca título e capa (oEmbed)
// e pede ao Gemini um nome curto, o estilo e para que serve (trabalhar, relaxar...).
import { createClient } from '@supabase/supabase-js';
import { chavesGemini } from './_controle.js';

export const config = { maxDuration: 30 };
type Req = { method?: string; headers: Record<string, string | string[] | undefined>; body?: unknown };
type Res = { status: (n: number) => { json: (b: unknown) => void } };

const GENEROS = ['Jazz', 'Lo-fi', 'Clássica', 'Ambiente', 'Natureza', 'Piano', 'Pop', 'Rock', 'Eletrônica', 'MPB', 'Sertanejo', 'Funk', 'Gospel', 'Hip-hop', 'Trilha sonora', 'Podcast', 'Outro'];
const USOS = ['Trabalhar', 'Focar', 'Estudar', 'Relaxar', 'Dormir', 'Treinar', 'Animar', 'Criar'];
const SCHEMA = {
  type: 'ARRAY',
  items: {
    type: 'OBJECT',
    properties: {
      i: { type: 'INTEGER' },
      nome: { type: 'STRING', description: 'Nome curto e claro, até 4 palavras, em português se fizer sentido' },
      genero: { type: 'STRING', enum: GENEROS },
      usos: { type: 'ARRAY', items: { type: 'STRING', enum: USOS } },
      emoji: { type: 'STRING' },
      descricao: { type: 'STRING', description: 'Uma frase curta: como é essa música' },
    },
    required: ['i', 'nome', 'genero', 'usos', 'emoji', 'descricao'],
  },
};

function ids(link: string) {
  try {
    const u = new URL(link.trim());
    const list = u.searchParams.get('list');
    const v = u.hostname.endsWith('youtu.be') ? u.pathname.slice(1) : u.searchParams.get('v');
    return { list, v };
  } catch { return { list: null, v: null }; }
}

export default async function handler(req: Req, res: Res) {
  if (req.method !== 'POST') return res.status(405).json({ erro: 'Use POST.' });
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '';
  const db = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY || '', { auth: { persistSession: false } });
  const { data: u } = await db.auth.getUser(String(req.headers.authorization || '').replace('Bearer ', ''));
  if (!u.user) return res.status(401).json({ erro: 'Entre de novo no Dito.' });
  const b = (typeof req.body === 'string' ? JSON.parse(req.body) : req.body) as { links?: string[] };
  const links = (b?.links || []).map(String).filter(Boolean).slice(0, 15);

  const base = await Promise.all(links.map(async (link) => {
    const { list, v } = ids(link);
    if (!list && !v) return null;
    const canon = list ? `https://www.youtube.com/playlist?list=${list}` : `https://www.youtube.com/watch?v=${v}`;
    let titulo = '', autor = '', capa = v ? `https://i.ytimg.com/vi/${v}/hqdefault.jpg` : '';
    try {
      const r = await fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(canon)}`);
      if (r.ok) { const j = await r.json(); titulo = j.title || ''; autor = j.author_name || ''; capa = j.thumbnail_url || capa; }
    } catch { /* segue sem título */ }
    if (!titulo && list && v) {
      try { const r = await fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${v}`)}`); if (r.ok) { const j = await r.json(); titulo = j.title || ''; autor = j.author_name || ''; capa = j.thumbnail_url || capa; } } catch { /* nada */ }
    }
    // Playlists automáticas do YouTube Music (RDCLAK…) não têm oEmbed: lê o título e a capa da página.
    if (!titulo) {
      try {
        const r = await fetch(canon, { headers: { 'Accept-Language': 'pt-BR,pt;q=0.9', 'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36' } });
        const html = await r.text();
        const meta = (p: string) => html.match(new RegExp(`<meta[^>]+(?:property|name)="${p}"[^>]+content="([^"]*)"`))?.[1] || '';
        const dec = (x: string) => x.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');
        titulo = dec(meta('og:title') || (html.match(/<title>([^<]*)<\/title>/)?.[1] || '').replace(/ - YouTube$/, ''));
        if (titulo === 'YouTube') titulo = '';
        capa = dec(meta('og:image')) || capa;
        autor = autor || dec(html.match(/"ownerText":\{"runs":\[\{"text":"([^"]+)"/)?.[1] || '');
      } catch { /* segue sem título */ }
    }
    return { link, list, v, titulo, autor, capa };
  }));
  const validos = base.filter(Boolean) as NonNullable<(typeof base)[number]>[];
  if (!validos.length) return res.status(400).json({ erro: 'Nenhum link do YouTube ou YouTube Music.' });

  let ia: { i: number; nome: string; genero: string; usos: string[]; emoji: string; descricao: string }[] = [];
  const chaves = chavesGemini();
  if (chaves.length) {
    const prompt = `Classifique estas músicas/playlists do YouTube para uma biblioteca pessoal de um app de foco (pessoa com TDAH). Para cada uma, dê um nome curto, o gênero, para que serve (1 a 3 usos) e um emoji. Use o título e o canal; se não houver título, deduza pelo que der e use genero "Outro".
${validos.map((x, i) => `${i}. título: "${x.titulo || '(sem título)'}" · canal: "${x.autor || '?'}" · tipo: ${x.list ? 'playlist' : 'vídeo'}`).join('\n')}`;
    const model = process.env.GEMINI_MODEL || 'gemini-flash-lite-latest';
    const chamar = (key: string, extra: Record<string, unknown>) => fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig: { temperature: 0.3, responseMimeType: 'application/json', responseSchema: SCHEMA, ...extra } }),
    });
    for (const key of chaves) {
      try {
        let r = await chamar(key, { thinkingConfig: { thinkingLevel: 'minimal' } });
        if (r.status === 400) r = await chamar(key, {});
        if (!r.ok) continue;
        const j = await r.json();
        ia = JSON.parse(j?.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text || '').join('') || '[]');
        if (Array.isArray(ia) && ia.length) break;
      } catch { /* tenta próxima chave */ }
    }
  }
  const itens = validos.map((x, i) => {
    const c = ia.find((y) => y.i === i);
    return { ...x, nome: c?.nome || x.titulo || 'Música', genero: c?.genero || 'Outro', usos: c?.usos || [], emoji: c?.emoji || '🎵', descricao: c?.descricao || '' };
  });
  return res.status(200).json({ itens });
}
