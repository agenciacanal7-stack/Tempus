import { createPortal } from 'react-dom';
import { Ic } from './Ic';
import { toast } from './Toast';
import { today } from '../dates';
import { useItens, type Item } from '../itens';
import { MODELOS, type Rotina } from '../rotinasBase';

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
