import { Ic, comIcone } from '../components/Ic';
import { Titulo } from '../components/Titulo';
import { useState } from 'react';
import { createPortal } from 'react-dom';
import { useItens, type Item } from '../itens';
import { addDays, shortDate, today, ymd } from '../dates';
import { toast } from '../components/Toast';
import { Opcoes } from '../components/Help';
import { useTempus } from '../store';

export type Rotina = { nome: string; icone: string; passos: string[]; feitos: Record<string, number[]>; especial?: 'saida' };
export type Viagem = { destino: string; ida: string; volta: string; fuso: string; mala: { t: string; done: boolean }[]; roteiro: string };
export type Capsula = { mensagem: string; abrir_em: string; escrita_em: string; lida?: boolean };

export const MODELOS: Omit<Rotina, 'feitos'>[] = [
  { nome: 'Saída de casa', icone: '🚪', especial: 'saida', passos: ['Chave', 'Carteira', 'Celular', 'Remédio', 'Carregador', 'Garrafa de água', 'Fone'] },
  { nome: 'Rotina da manhã', icone: '🌅', passos: ['Beber um copo de água', 'Tomar o remédio', 'Abrir a janela', 'Café da manhã', 'Olhar o Hoje no Tempus'] },
  { nome: 'Rotina de domingo', icone: '🧺', passos: ['Fazer a revisão da semana (Assistente)', 'Planejar a semana (Assistente)', 'Separar roupas', 'Lista de compras', 'Descansar sem culpa'] },
  { nome: 'Fechamento do dia', icone: '🌙', passos: ['Ver o que foi feito hoje', 'Escolher a primeira tarefa de amanhã', 'Celular longe da cama'] },
];

export function viagemAtiva(vs: Item<Viagem>[], dia = today()) {
  return vs.find((v) => v.dados.ida <= dia && dia <= v.dados.volta) || null;
}

// Checklist de uma rotina; zera sozinho a cada dia.
export function RotinaChecklist({ item, salvar }: { item: Item<Rotina>; salvar: (id: string, d: Rotina) => Promise<void> }) {
  const r = item.dados;
  const d = today();
  const feitos = r.feitos[d] || [];
  const marcar = (i: number) => {
    const n = feitos.includes(i) ? feitos.filter((x) => x !== i) : [...feitos, i];
    salvar(item.id, { ...r, feitos: { [d]: n } });
    if (n.length === r.passos.length) toast(r.especial === 'saida' ? 'Tudo certo, pode sair tranquilo! 🚪' : `${r.icone} Rotina completa!`);
  };
  return (
    <ul className="task-subs rotina-passos">
      {r.passos.map((p, i) => (
        <li key={i} className={feitos.includes(i) ? 'feito' : ''}>
          <button type="button" onClick={() => marcar(i)} aria-pressed={feitos.includes(i)}><span className={`caixinha ${feitos.includes(i) ? 'ok' : ''}`} /><span>{p}</span></button>
        </li>
      ))}
    </ul>
  );
}

// Botão "Vou sair" com a checklist de saída, usado no Agora.
export function SaidaDeCasa({ onClose }: { onClose: () => void }) {
  const { itens, criar, salvar, pronto } = useItens<Rotina>('rotina');
  const saida = itens.find((x) => x.dados.especial === 'saida');
  return createPortal(
    <div className="overlay" onClick={onClose}>
      <div className="modal" role="dialog" aria-label="Saída de casa" onClick={(e) => e.stopPropagation()}>
        <div className="row"><h2 className="h2 grow"><Ic e="🚪" /> Antes de sair</h2><button className="btn ghost" onClick={onClose}>✕</button></div>
        {saida ? <RotinaChecklist item={saida} salvar={salvar} /> : pronto && <button className="btn primary" onClick={() => criar({ ...MODELOS[0], feitos: {} })}>Criar minha lista de saída</button>}
        <div className="small muted">Edite os itens em Rotinas.</div>
      </div>
    </div>,
    document.body,
  );
}

export function Rotinas() {
  const rot = useItens<Rotina>('rotina');
  const via = useItens<Viagem>('viagem');
  const cap = useItens<Capsula>('capsula');
  const { addTask } = useTempus();
  const [editando, setEditando] = useState<string | null>(null);
  const [passosTxt, setPassosTxt] = useState('');
  const [nv, setNv] = useState({ destino: '', ida: '', volta: '', fuso: '' });
  const [carta, setCarta] = useState('');
  const [meses, setMeses] = useState(3);
  const faltam = MODELOS.filter((m) => !rot.itens.some((x) => x.dados.nome === m.nome));
  const ativa = viagemAtiva(via.itens);

  return (
    <>
      <Titulo id="rotinas" />

      <section className="card col">
        <h2 className="h2"><Ic e="🔁" /> Minhas rotinas</h2>
        {rot.itens.map((it) => (
          <div key={it.id} className="col rotina">
            <div className="row" style={{ gap: 8 }}>
              <b className="grow" style={{ fontSize: 18 }}><Ic e={it.dados.icone} /> {it.dados.nome}</b>
              <Opcoes label={`Opções de ${it.dados.nome}`}>
                <span className="col" style={{ gap: 8 }}>
                  <button className="btn" onClick={() => { setEditando(it.id); setPassosTxt(it.dados.passos.join('\n')); }}>Editar passos</button>
                  <button className="btn" onClick={async () => { for (const p of it.dados.passos) await addTask(p, { title: p, repeat: 'diario', due_date: today(), list: it.dados.nome }); toast('Passos viraram tarefas diárias'); }}>Virar tarefas diárias</button>
                  <button className="btn link" onClick={() => rot.apagar(it.id)}>Apagar rotina</button>
                </span>
              </Opcoes>
            </div>
            {editando === it.id ? (
              <div className="col" style={{ gap: 6 }}>
                <textarea className="input" rows={6} value={passosTxt} onChange={(e) => setPassosTxt(e.target.value)} aria-label="Um passo por linha" />
                <div className="row" style={{ gap: 6 }}><button className="btn primary" onClick={async () => { await rot.salvar(it.id, { ...it.dados, passos: passosTxt.split('\n').map((x) => x.trim()).filter(Boolean) }); setEditando(null); }}>Salvar</button><button className="btn ghost" onClick={() => setEditando(null)}>Cancelar</button></div>
              </div>
            ) : <RotinaChecklist item={it} salvar={rot.salvar} />}
          </div>
        ))}
        {faltam.length > 0 && (
          <div className="col" style={{ gap: 6 }}>
            <span className="small muted">Modelos prontos para começar:</span>
            <div className="row" style={{ gap: 8 }}>{faltam.map((m) => <button key={m.nome} className="btn ghost" onClick={() => rot.criar({ ...m, feitos: {} })}>+ <Ic e={m.icone} /> {m.nome}</button>)}</div>
          </div>
        )}
      </section>

      <section className="card col">
        <h2 className="h2"><Ic e="🧳" /> Modo Viagem</h2>
        {ativa && <div className="revisar"><Ic e="✈️" /> Você está em <b>{ativa.dados.destino}</b> até {shortDate(ativa.dados.volta)}. Os hábitos estão em pausa e não quebram a sequência.</div>}
        {via.itens.map(({ id, dados: v }) => (
          <div key={id} className="col viagem">
            <div className="row" style={{ gap: 8 }}><b className="grow">{v.destino}</b><span className="small muted">{shortDate(v.ida)} → {shortDate(v.volta)}{v.fuso ? ` · fuso ${v.fuso}` : ''}</span><button className="btn link" onClick={() => via.apagar(id)}>Tirar</button></div>
            <b className="small">Mala</b>
            <ul className="task-subs">{v.mala.map((m, i) => <li key={i} className={m.done ? 'feito' : ''}><button type="button" onClick={() => via.salvar(id, { ...v, mala: v.mala.map((x, k) => (k === i ? { ...x, done: !x.done } : x)) })}><span className={`caixinha ${m.done ? 'ok' : ''}`} /><span>{m.t}</span></button></li>)}</ul>
            <form className="row" style={{ gap: 6 }} onSubmit={(e) => { e.preventDefault(); const inp = (e.currentTarget.elements.namedItem('item') as HTMLInputElement); if (inp.value.trim()) { via.salvar(id, { ...v, mala: [...v.mala, { t: inp.value.trim(), done: false }] }); inp.value = ''; } }}><input name="item" className="input grow" placeholder="+ item da mala" /></form>
            <b className="small">Roteiro</b>
            <textarea className="input" rows={3} defaultValue={v.roteiro} onBlur={(e) => via.salvar(id, { ...v, roteiro: e.target.value })} placeholder="Dia 1: …" />
          </div>
        ))}
        <form className="row" style={{ gap: 8 }} onSubmit={async (e) => { e.preventDefault(); if (!nv.destino || !nv.ida || !nv.volta) return toast('Preencha destino, ida e volta'); await via.criar({ ...nv, mala: ['Documentos', 'Carregador', 'Remédios', 'Roupas', 'Itens de higiene'].map((t) => ({ t, done: false })), roteiro: '' }); setNv({ destino: '', ida: '', volta: '', fuso: '' }); }}>
          <input className="input grow" placeholder="Destino" value={nv.destino} onChange={(e) => setNv({ ...nv, destino: e.target.value })} />
          <input className="input" type="date" aria-label="Ida" value={nv.ida} onChange={(e) => setNv({ ...nv, ida: e.target.value })} style={{ maxWidth: 160 }} />
          <input className="input" type="date" aria-label="Volta" value={nv.volta} onChange={(e) => setNv({ ...nv, volta: e.target.value })} style={{ maxWidth: 160 }} />
          <input className="input" placeholder="Fuso (ex.: -3h)" value={nv.fuso} onChange={(e) => setNv({ ...nv, fuso: e.target.value })} style={{ maxWidth: 130 }} />
          <button className="btn primary">Planejar viagem</button>
        </form>
      </section>

      <section className="card col">
        <h2 className="h2"><Ic e="💌" /> Cápsula do tempo</h2>
        <div className="small muted">Escreva para o você do futuro. A carta fica trancada e aparece no Hoje no dia certo.</div>
        <textarea className="input" rows={3} value={carta} onChange={(e) => setCarta(e.target.value)} placeholder="Querido eu do futuro…" />
        <div className="row" style={{ gap: 8 }}>
          <div className="segmentos">{[[3, '3 meses'], [6, '6 meses'], [12, '1 ano']].map(([m, n]) => <button key={m} type="button" className={meses === m ? 'on' : ''} onClick={() => setMeses(m as number)}>{n}</button>)}</div>
          <button className="btn primary" onClick={async () => { if (!carta.trim()) return; const d = new Date(); d.setMonth(d.getMonth() + meses); await cap.criar({ mensagem: carta.trim(), abrir_em: ymd(d), escrita_em: today() }); setCarta(''); toast(`Carta guardada até ${shortDate(ymd(d))} 💌`); }}>Guardar carta</button>
        </div>
        {cap.itens.map(({ id, dados: c }) => (
          <div key={id} className="row capsula" style={{ gap: 8 }}>
            {c.abrir_em <= today() ? <span className="grow"><Ic e="📬" /> <b>Escrita em {shortDate(c.escrita_em)}:</b> {c.mensagem}</span> : <span className="grow muted"><Ic e="🔒" /> Carta trancada até {shortDate(c.abrir_em)}</span>}
            <button className="btn link" onClick={() => cap.apagar(id)}>Tirar</button>
          </div>
        ))}
      </section>
    </>
  );
}

export const proximosDias = (n: number) => Array.from({ length: n }, (_, i) => ymd(addDays(new Date(), i)));
