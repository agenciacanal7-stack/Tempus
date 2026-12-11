import { useEffect, useRef, type ReactNode } from 'react';
import { useTempus, type Task } from '../store';
import { registrarLista } from '../arrastar';
import { useOrdem } from '../ordem';
import { TaskRow } from './TaskRow';

// Lista de tarefas que dá para reorganizar arrastando pela alça ⠿.
// Se vier uma tarefa de outra lista, `entrar` decide o que muda nela (dia, prioridade...).
export function ListaArrastavel({ chave, tarefas, entrar, showDate, vazio, ordenada = false, chaveOrdem, antes = [], depois = [] }: {
  chave: string; tarefas: Task[]; entrar?: (t: Task) => Promise<void> | void; showDate?: boolean; vazio?: ReactNode; ordenada?: boolean;
  chaveOrdem?: string; antes?: string[]; depois?: string[];
}) {
  const { tasks } = useTempus();
  const { ordenar, salvar } = useOrdem();
  const lista = ordenada ? tarefas : ordenar(chaveOrdem || chave, tarefas);
  const estado = useRef({ lista, tasks, entrar, antes, depois });
  estado.current = { lista, tasks, entrar, antes, depois };
  useEffect(() => registrarLista(chave, async (id, antesDe) => {
    const { lista: atual, tasks: todas, entrar: ent, antes: a, depois: d } = estado.current;
    const t = todas.find((x) => x.id === id); if (!t) return;
    const veioDeFora = !atual.some((x) => x.id === id);
    if (veioDeFora && ent) await ent(t);
    const ids = atual.map((x) => x.id).filter((x) => x !== id);
    const i = antesDe ? ids.indexOf(antesDe) : -1;
    ids.splice(i < 0 ? ids.length : i, 0, id);
    await salvar(chaveOrdem || chave, [...a.filter((x) => x !== id), ...ids, ...d.filter((x) => x !== id)]);
  }), [chave]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div data-lista={chave} className="lista-arrastavel">
      {lista.length ? lista.map((t) => <TaskRow key={t.id} task={t} showDate={showDate} arrastavel />) : (vazio ?? <div className="small muted lista-vazia">Solte uma tarefa aqui.</div>)}
    </div>
  );
}
