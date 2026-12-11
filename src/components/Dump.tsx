import { useState } from 'react';
import { useTempus } from '../store';
import { Icon } from './Icon';
import { Mic, type Ditado } from './Mic';
import { Organizar } from './Organizar';
import { toast } from './Toast';
import { parseTask } from '../parse';
import { shortDate } from '../dates';

// Separa um ditado em várias tarefas: "ligar pro banco e também comprar pão amanhã".
function split(text: string): string[] {
  return text.split(/\s*(?:;|\n|\be também\b|\be depois\b(?!\s+de\s+amanh)|\balém disso\b|\boutra coisa\b)\s*/i).map((x) => x.trim()).filter((x) => x.length > 1);
}

// Despejo mental: escreve ou fala, e vira tarefa. Entende "amanhã às 15h", "sexta", "30 min".
export function Dump({ autoFocus = false, onDone }: { autoFocus?: boolean; onDone?: () => void }) {
  const { addTask } = useTempus();
  const [text, setText] = useState('');
  const [ditado, setDitado] = useState<Ditado | null>(null);
  const [ouvindo, setOuvindo] = useState('');
  const save = async (raw: string, many = false) => {
    const parts = many ? split(raw) : [raw.trim()];
    if (!parts[0]) return;
    setText('');
    try {
      for (const p of parts) await addTask(p);
      if (parts.length > 1) toast(`${parts.length} tarefas anotadas`);
      else {
        const p = parseTask(parts[0]);
        toast(p.due_date ? `Anotado para ${shortDate(p.due_date).toLowerCase()}${p.due_time ? ' às ' + p.due_time : ''}` : 'Anotado na caixa de entrada');
      }
      onDone?.();
    } catch (e) {
      setText(raw);
      toast(`Não consegui salvar: ${(e as Error).message}`);
    }
  };
  return (
    <form className="dump" onSubmit={(e) => { e.preventDefault(); save(text); }}>
      <Icon name="plus" size={22} color="var(--primary)" width={2.4} />
      <label style={{ position: 'absolute', left: -9999 }} htmlFor="dump">Despejo mental</label>
      <input id="dump" autoFocus={autoFocus} value={text} onChange={(e) => setText(e.target.value)} placeholder="O que está na sua cabeça? Escreva ou fale." autoComplete="off" />
      <Mic onText={setOuvindo} onFinal={(d) => { setOuvindo(''); setDitado(d); }} />
      {ouvindo && (
        <div className="helpbox" style={{ position: 'absolute', top: 'calc(100% + 8px)', left: 0, right: 0, maxWidth: 'none', whiteSpace: 'pre-line', maxHeight: 240, overflow: 'auto', zIndex: 40, boxShadow: '0 10px 30px rgba(0,0,0,.18)' }}>
          <div className="small muted" style={{ marginBottom: 6 }}>Ouvindo… toque no quadrado para terminar.</div>
          {ouvindo}
        </div>
      )}
      {ditado && <Organizar ditado={ditado} onClose={() => setDitado(null)} fallback={(t) => save(t, true)} />}
    </form>
  );
}
