import { Ic } from './Ic';
import { useItens } from '../itens';
import { today } from '../dates';
import type { Capsula } from '../screens/Rotinas';
import type { Ideia } from '../screens/Gaveta';

// No Hoje: cartas da cápsula que chegaram e, num dia calmo, uma ideia do baú.
export function Surpresas({ diaCalmo }: { diaCalmo: boolean }) {
  const cap = useItens<Capsula>('capsula');
  const bau = useItens<Ideia>('ideia');
  const d = today();
  const carta = cap.itens.find((c) => c.dados.abrir_em <= d && !c.dados.lida);
  const n = d.split('-').reduce((a, x) => a + Number(x), 0);
  const ideia = diaCalmo && bau.itens.length ? bau.itens[n % bau.itens.length] : null;
  if (!carta && !ideia) return null;
  return (
    <>
      {carta && (
        <section className="card col carta">
          <h2 className="h2"><Ic e="📬" /> Uma carta do passado chegou</h2>
          <div className="small muted">Você escreveu em {carta.dados.escrita_em.split('-').reverse().join('/')}:</div>
          <p style={{ fontSize: 18, lineHeight: 1.6, margin: 0, whiteSpace: 'pre-wrap' }}>{carta.dados.mensagem}</p>
          <button className="btn" style={{ alignSelf: 'flex-start' }} onClick={() => cap.salvar(carta.id, { ...carta.dados, lida: true })}>Guardar com carinho</button>
        </section>
      )}
      {ideia && (
        <section className="card row" style={{ gap: 10 }}>
          <span className="grow"><Ic e="💡" /> <b>Do seu baú de ideias:</b> {ideia.dados.texto || 'uma ideia com foto'}</span>
          <a className="btn link" href="#gaveta">Ver o baú</a>
        </section>
      )}
    </>
  );
}
