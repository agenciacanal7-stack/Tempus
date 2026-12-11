import { useState } from 'react';
import { useTempus } from '../store';
import { Icon } from './Icon';
import { toast } from './Toast';
import { parseTask } from '../parse';
import { shortDate } from '../dates';

// Despejo mental: escreve e aperta Enter. Entende "amanhã às 15h", "sexta", "30 min".
export function Dump({ autoFocus = false, onDone }: { autoFocus?: boolean; onDone?: () => void }) {
  const { addTask } = useTempus();
  const [text, setText] = useState('');
  const submit = async () => {
    const v = text.trim();
    if (!v) return;
    const p = parseTask(v);
    setText('');
    await addTask(v);
    toast(p.due_date ? `Anotado para ${shortDate(p.due_date).toLowerCase()}${p.due_time ? ' às ' + p.due_time : ''}` : 'Anotado na caixa de entrada');
    onDone?.();
  };
  return (
    <form className="dump" onSubmit={(e) => { e.preventDefault(); submit(); }}>
      <Icon name="plus" size={22} color="var(--primary)" width={2.4} />
      <label style={{ position: 'absolute', left: -9999 }} htmlFor="dump">Despejo mental</label>
      <input id="dump" autoFocus={autoFocus} value={text} onChange={(e) => setText(e.target.value)} placeholder="O que está na sua cabeça? Escreva e aperte Enter." autoComplete="off" />
    </form>
  );
}
