import { Ic, comIcone } from '../components/Ic';
import { Titulo } from '../components/Titulo';
import { useState } from 'react';
import { useItens } from '../itens';
import { Vazio } from '../components/Vazio';
import { toast } from '../components/Toast';
import { useTempus } from '../store';
import { useAssistente, type RespostaIA } from '../ia';
import { trabalhar } from '../iaTrabalho';

export type CoisaGaveta = { categoria: string; texto: string; feito?: boolean; nota?: string };
export type Ideia = { texto: string; foto?: string };
const CATS = [{ id: 'filme', nome: '🎬 Filmes e séries' }, { id: 'livro', nome: '📚 Livros' }, { id: 'lugar', nome: '📍 Lugares' }, { id: 'outro', nome: '✨ Outras vontades' }];

// Reduz a foto para caber no banco (lado maior 900px, JPEG).
export async function fotoPequena(f: File): Promise<string> {
  const img = await createImageBitmap(f);
  const k = Math.min(1, 900 / Math.max(img.width, img.height));
  const c = document.createElement('canvas');
  c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  c.getContext('2d')?.drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.7);
}

// Minha Gaveta: coisas para curtir sem prazo nem cobrança. E o Baú de ideias.
export function Gaveta() {
  const gaveta = useItens<CoisaGaveta>('gaveta');
  const bau = useItens<Ideia>('ideia');
  const { addTask } = useTempus();
  const [aba, setAba] = useState<string>('filme');
  const [texto, setTexto] = useState('');
  const [ideia, setIdeia] = useState('');
  const [foto, setFoto] = useState('');
  const lista = gaveta.itens.filter((x) => x.dados.categoria === aba);

  return (
    <>
      <Titulo id="gaveta" />
      <section className="card col">
        <div className="pills">{CATS.map((c) => <button key={c.id} className={`btn ${aba === c.id ? 'primary' : 'ghost'}`} style={{ minHeight: 40, padding: '6px 14px', borderRadius: 999 }} onClick={() => setAba(c.id)}>{comIcone(c.nome)}</button>)}</div>
        <form className="row" style={{ gap: 8 }} onSubmit={async (e) => { e.preventDefault(); if (!texto.trim()) return; await gaveta.criar({ categoria: aba, texto: texto.trim() }); setTexto(''); }}>
          <input className="input grow" value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Guardar na gaveta…" />
          <button className="btn primary">Guardar</button>
        </form>
        {gaveta.pronto && !lista.length && <Vazio desenho="lua" titulo="Gaveta vazia aqui." texto="Quando alguém indicar algo bom, guarde aqui." />}
        <div>
          {lista.map(({ id, dados }) => (
            <div key={id} className="task">
              <button type="button" className={`check ${dados.feito ? 'done' : ''}`} aria-label={dados.feito ? 'Desmarcar' : 'Já curti'} onClick={() => gaveta.salvar(id, { ...dados, feito: !dados.feito })} />
              <div className="grow" style={{ textDecoration: dados.feito ? 'line-through' : 'none', opacity: dados.feito ? 0.6 : 1 }}>{dados.texto}</div>
              <button className="btn link" onClick={() => gaveta.apagar(id)} aria-label={`Tirar ${dados.texto}`}>Tirar</button>
            </div>
          ))}
        </div>
        {lista.length > 1 && <button className="btn ghost" style={{ alignSelf: 'flex-start' }} onClick={() => { const xs = lista.filter((x) => !x.dados.feito); if (xs.length) toast(`🎲 Que tal: ${xs[Math.floor(Math.random() * xs.length)].dados.texto}`); }}><Ic e="🎲" /> Sortear uma</button>}
      </section>

      <SugestoesIA gaveta={gaveta.itens.map((x) => x.dados)} guardar={async (c, t) => { await gaveta.criar({ categoria: c, texto: t }); setAba(c); }} />

      <section className="card col">
        <h2 className="h2"><Ic e="💡" /> Baú de ideias</h2>
        <div className="small muted">Jogue aqui ideias soltas. Num dia calmo, uma delas aparece no Hoje para você lembrar.</div>
        <form className="row" style={{ gap: 8 }} onSubmit={async (e) => { e.preventDefault(); if (!ideia.trim() && !foto) return; await bau.criar({ texto: ideia.trim(), foto: foto || undefined }); setIdeia(''); setFoto(''); toast('Guardada no baú'); }}>
          <input className="input grow" value={ideia} onChange={(e) => setIdeia(e.target.value)} placeholder="Uma ideia…" />
          <label className="btn ghost" title="Anexar foto"><Ic e="📷" /><input type="file" accept="image/*" style={{ display: 'none' }} onChange={async (e) => { const f = e.target.files?.[0]; if (f) setFoto(await fotoPequena(f)); }} /></label>
          <button className="btn primary">Guardar</button>
        </form>
        {foto && <img src={foto} alt="Foto anexada" style={{ maxWidth: 160, borderRadius: 12 }} />}
        <div className="grid3">
          {bau.itens.slice().reverse().map(({ id, dados }) => (
            <div key={id} className="ideia">
              {dados.foto && <img src={dados.foto} alt="" />}
              <div>{dados.texto}</div>
              <div className="row" style={{ gap: 4 }}>
                <button className="btn link" onClick={async () => { await addTask(dados.texto || 'Ideia do baú', { title: dados.texto || 'Ideia do baú', notes: 'Veio do Baú de ideias' }); await bau.apagar(id); toast('Virou tarefa'); }}>Virar tarefa</button>
                <button className="btn link" onClick={() => bau.apagar(id)}>Tirar</button>
              </div>
            </div>
          ))}
        </div>
      </section>
    </>
  );
}

type Sugestao = NonNullable<RespostaIA['sugestoes']>[number];
const CAT_NOME: Record<string, string> = { filme: '🎬', livro: '📚', lugar: '📍', outro: '✨' };
const lerSug = (): { data: string; texto: string; lista: Sugestao[]; recusadas: string[] } => { try { return { data: '', texto: '', lista: [], recusadas: [], ...JSON.parse(localStorage.getItem('tempus.gaveta.ia') || '{}') }; } catch { return { data: '', texto: '', lista: [], recusadas: [] }; } };

// A IA olha o que você guarda e sugere lançamentos e lugares. Você decide o que entra.
function SugestoesIA({ gaveta, guardar }: { gaveta: CoisaGaveta[]; guardar: (cat: string, texto: string) => Promise<void> }) {
  const pedir = useAssistente();
  const [st, setSt] = useState(lerSug);
  const [buscando, setBuscando] = useState(false);
  const mudar = (n: typeof st) => { localStorage.setItem('tempus.gaveta.ia', JSON.stringify(n)); setSt(n); };
  const buscar = () => {
    setBuscando(true);
    trabalhar('IA procurando coisas boas', ['Olhando a sua gaveta…', 'Entendendo o seu gosto…', 'Procurando lançamentos e lugares…'],
      () => pedir('gaveta', JSON.stringify({ tenho: gaveta.map((x) => `${x.categoria}: ${x.texto}`), nao_quero: st.recusadas.slice(-30) })),
      (r) => { const lista = (r.sugestoes || []).filter((x) => !gaveta.some((g) => g.texto.toLowerCase() === x.titulo.toLowerCase())); mudar({ ...lerSug(), data: new Date().toISOString(), texto: r.texto, lista }); setBuscando(false); return { resumo: `${lista.length} sugestões esperando na sua gaveta.` }; },
      { sumirEm: 4000, aoErrar: () => { setBuscando(false); return {}; } }).catch(() => setBuscando(false));
  };
  const tirar = (t: string, recusou: boolean) => { const c = lerSug(); mudar({ ...c, lista: c.lista.filter((x) => x.titulo !== t), recusadas: recusou ? [...c.recusadas, t] : c.recusadas }); };
  return (
    <section className="card col" aria-label="Sugestões da IA">
      <div className="row" style={{ gap: 8 }}>
        <h2 className="h2 grow"><Ic e="✨" /> A IA sugere para você</h2>
        <button type="button" className="btn" disabled={buscando} onClick={buscar}>{st.lista.length ? '↻ Novas sugestões' : 'Buscar sugestões'}</button>
      </div>
      {st.texto && <div className="small muted">{st.texto}</div>}
      {!st.lista.length && <div className="small muted">A IA olha os filmes, livros e lugares que você guarda e sugere lançamentos (Marvel, DC, livros, estreias) e lugares com o seu jeito. Nada entra sem você tocar em Guardar.</div>}
      <div className="sugestoes-gaveta">
        {st.lista.map((x) => (
          <div key={x.titulo} className="sugestao-gaveta">
            <div className="row" style={{ gap: 8, alignItems: 'flex-start' }}>
              <Ic e={CAT_NOME[x.categoria] || '✨'} size={24} />
              <div className="grow" style={{ minWidth: 0 }}>
                <b>{x.titulo}</b>
                {x.quando && <div className="small" style={{ color: 'var(--primary)', fontWeight: 700 }}>{x.quando}</div>}
                <div className="small muted">{x.porque}</div>
              </div>
            </div>
            <div className="row" style={{ gap: 6 }}>
              <button type="button" className="btn pequeno" onClick={async () => { await guardar(x.categoria, x.titulo); tirar(x.titulo, false); toast('Guardado na gaveta'); }}>Guardar</button>
              <button type="button" className="btn ghost pequeno" onClick={() => tirar(x.titulo, true)}>Não curto</button>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
