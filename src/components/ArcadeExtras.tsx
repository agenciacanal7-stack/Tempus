import { Ic } from './Ic';
import { useTempus, type Task } from '../store';
import { useItens } from '../itens';
import { PALETTES, THEME_NAMES, TEMAS_LOJA } from '../themes';
import { addDays, ymd } from '../dates';
import { toast } from './Toast';
import type { SessaoFoco } from '../screens/Foco';
import type { Habito } from '../screens/Habitos';

// Recomeços: cada vez que você volta depois de 2 ou mais dias parado conta como uma vitória.
export function recomecos(tasks: Task[]): number {
  const dias = Array.from(new Set(tasks.filter((t) => t.done_at).map((t) => ymd(new Date(t.done_at as string))))).sort();
  let n = 0;
  for (let i = 1; i < dias.length; i++) {
    const gap = (new Date(dias[i] + 'T12:00').getTime() - new Date(dias[i - 1] + 'T12:00').getTime()) / 864e5;
    if (gap >= 3) n++;
  }
  return n;
}

function inicioSemana() { const d = new Date(); return ymd(addDays(d, -((d.getDay() + 6) % 7))); }

export function Missoes() {
  const { tasks, xpEvents, addXp } = useTempus();
  const foco = useItens<SessaoFoco>('foco');
  const hab = useItens<Habito>('habito');
  const resgates = useItens<{ semana: string; id: string }>('missao');
  const sem = inicioSemana();
  const naSemana = (iso: string) => ymd(new Date(iso)) >= sem;
  const feitas = tasks.filter((t) => t.done_at && naSemana(t.done_at)).length;
  const chatas = xpEvents.filter((e) => e.reason.startsWith('Tesouro') && naSemana(e.created_at)).length;
  const pausas = xpEvents.filter((e) => e.reason === 'Pausa boa' && naSemana(e.created_at)).length;
  const sessoes = foco.itens.filter((x) => naSemana(x.dados.inicio)).length;
  const marcas = hab.itens.reduce((a, h) => a + h.dados.feitos.filter((d) => d >= sem).length, 0);
  const MISSOES = [
    { id: 'tarefas10', nome: 'Concluir 10 tarefas', atual: feitas, meta: 10, xp: 30 },
    { id: 'foco3', nome: '3 sessões de foco', atual: sessoes, meta: 3, xp: 20 },
    { id: 'chata1', nome: 'Vencer 1 tarefa chata', atual: chatas, meta: 1, xp: 20 },
    { id: 'habito5', nome: 'Marcar hábitos 5 vezes', atual: marcas, meta: 5, xp: 20 },
    { id: 'pausa3', nome: 'Fazer 3 pausas boas', atual: pausas, meta: 3, xp: 15 },
  ];
  const pego = (id: string) => resgates.itens.some((r) => r.dados.semana === sem && r.dados.id === id);
  return (
    <section className="card col">
      <h2 className="h2"><Ic e="🎯" /> Missões da semana</h2>
      <div className="small muted">Renovam toda segunda. Nada de punição se não der.</div>
      {MISSOES.map((m) => {
        const ok = m.atual >= m.meta;
        return (
          <div key={m.id} className="row missao" style={{ gap: 10 }}>
            <div className="grow">
              <b>{m.nome}</b> <span className="small muted">· +{m.xp} XP</span>
              <div className="bar" style={{ marginTop: 4 }}><div style={{ width: `${Math.min(100, (m.atual / m.meta) * 100)}%`, background: 'var(--primary)' }} /></div>
            </div>
            {pego(m.id) ? <span className="small ok">✓ Resgatada</span> : <button className="btn" disabled={!ok} onClick={async () => { await resgates.criar({ semana: sem, id: m.id }); await addXp(m.xp, `Missão: ${m.nome}`); toast(`🎯 Missão cumprida! +${m.xp} XP`); }}>{ok ? 'Resgatar' : `${Math.min(m.atual, m.meta)}/${m.meta}`}</button>}
          </div>
        );
      })}
    </section>
  );
}

export function Loja() {
  const { xp, saveSettings, settings } = useTempus();
  const compras = useItens<{ item: string; preco: number }>('compra');
  const gastas = compras.itens.reduce((a, c) => a + (c.dados.preco || 0), 0);
  const moedas = Math.floor(xp / 10) - gastas;
  return (
    <section className="card col">
      <div className="row"><h2 className="h2 grow"><Ic e="🛍️" /> Loja de temas</h2><b><Ic e="🪙" /> {moedas}</b></div>
      <div className="small muted">Cada 10 XP vira 1 moeda. Gastar moedas não tira o seu nível.</div>
      <div className="grid3">
        {TEMAS_LOJA.map(({ id, preco }) => {
          const p = PALETTES[id][settings.mode === 'escuro' ? 'escuro' : 'claro'];
          const tem = compras.itens.some((c) => c.dados.item === id);
          return (
            <div key={id} className="col" style={{ background: p.bg, color: p.text, border: `2px solid ${p.line}`, borderRadius: 18, padding: 14, gap: 8 }}>
              <b>{THEME_NAMES[id]}</b>
              <span style={{ display: 'flex', gap: 6 }}>{[p.primary, p.accent, p.soft, p.card].map((c) => <i key={c} style={{ width: 22, height: 22, borderRadius: 99, background: c, border: `1px solid ${p.line}` }} />)}</span>
              {tem
                ? <button className="btn" style={{ background: p.primary, color: p.onP }} onClick={() => { saveSettings({ theme: id, auto_mode: settings.auto_mode }); toast('Tema aplicado'); }}>{settings.theme === id ? 'Em uso' : 'Usar'}</button>
                : <button className="btn" disabled={moedas < preco} style={{ background: p.card, color: p.text }} onClick={async () => { await compras.criar({ item: id, preco }); toast('Tema liberado! 🎉'); }}><Ic e="🪙" /> {preco} moedas</button>}
            </div>
          );
        })}
      </div>
    </section>
  );
}
