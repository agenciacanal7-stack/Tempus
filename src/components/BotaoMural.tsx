import { Ic } from './Ic';
import { abrirOficina } from '../mural';

// Botão que leva uma tarefa ou compromisso de sonho direto para a Oficina dos sonhos.
export function BotaoMural({ taskId, titulo, className = 'tag add chip-mural' }: { taskId?: string; titulo?: string; className?: string }) {
  return <button type="button" className={className} onClick={(e) => { e.stopPropagation(); abrirOficina(taskId ? { taskId } : { titulo }); }}><Ic e="✨" /> Responder no Mural ›</button>;
}
