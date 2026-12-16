import { Ic } from './Ic';
import { useState } from 'react';
import { useTempus } from '../store';
import { Icon } from './Icon';
import { Mic, type Ditado } from './Mic';
import { organizarNoFundo } from './Organizar';
import { toast } from './Toast';
import { parseTask } from '../parse';
import { shortDate } from '../dates';
import { quebrarLinhas } from '../linhas';
import { useAssistente } from '../ia';
import { RespostaCard, useChamada } from './RespostaIA';
import { estaOnline } from '../offline';

// Frases que pedem para mudar algo que já existe, em vez de criar.
const EDITAR = /^(remarca|remarcar|muda|mudar|troca|trocar|passa|passar|adia|adiar|move|mover|renomeia|renomear|desmarca|cancela)\b/i;

// Separa um ditado em várias tarefas: "ligar pro banco e também comprar pão amanhã".
function split(text: string): string[] {
  return text.split(/\s*(?:;|\n|\be também\b|\be depois\b(?!\s+de\s+amanh)|\balém disso\b|\boutra coisa\b)\s*/i).map((x) => x.trim()).filter((x) => x.length > 1);
}

function fmtSeg(s: number): string {
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, '0')}`;
}

// Despejo mental: escreve ou fala, e vira tarefa. Entende "amanhã às 15h", "sexta", "30 min".
export function Dump({ autoFocus = false, onDone, autoMic = false }: { autoFocus?: boolean; onDone?: () => void; autoMic?: boolean }) {
  const { addTask, tasks, events, settings } = useTempus();
  const [text, setText] = useState('');
  const setDitado = (d: Ditado) => { organizarNoFundo(d, { tasks, events, settings }, (t) => save(t, true)); onDone?.(); };
  const [ouvindo, setOuvindo] = useState('');
  const [gravando, setGravando] = useState<{ gravando: boolean; segundos: number }>({ gravando: false, segundos: 0 });
  const [modo, setModoState] = useState<'organizar' | 'anotar'>(() => (localStorage.getItem('tempus.ditado') === 'anotar' ? 'anotar' : 'organizar'));
  const setModo = (m: 'organizar' | 'anotar') => { setModoState(m); localStorage.setItem('tempus.ditado', m); toast(m === 'anotar' ? 'Ditado: só anotar, sem IA' : 'Ditado: a IA organiza na agenda'); };
  const pedir = useAssistente();
  const edicao = useChamada();
  const editar = (t: string) => { setText(''); edicao.rodar('editar', () => pedir('editar', t)); };
  const save = async (raw: string, many = false) => {
    if (EDITAR.test(raw.trim()) && estaOnline()) return editar(raw.trim());
    const parts = many ? split(raw) : [raw.trim()];
    if (!parts[0]) return;
    setText('');
    try {
      for (const p of parts) await addTask(p);
      const sufixoOff = estaOnline() ? '' : ' (salvo offline)';
      if (parts.length > 1) toast(`${parts.length} tarefas anotadas${sufixoOff}`);
      else {
        const p = parseTask(parts[0]);
        toast(p.due_date ? `Anotado para ${shortDate(p.due_date).toLowerCase()}${p.due_time ? ' às ' + p.due_time : ''}${sufixoOff}` : `Anotado na caixa de entrada${sufixoOff}`);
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
      <textarea id="dump" rows={1} autoFocus={autoFocus} value={text} placeholder="Anote ou fale o que vier à cabeça…" autoComplete="off"
        onChange={(e) => { setText(e.target.value); e.target.style.height = 'auto'; e.target.style.height = `${Math.min(e.target.scrollHeight, 200)}px`; }}
        onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); const t = text; save(t, t.includes('\n')); (e.target as HTMLTextAreaElement).style.height = 'auto'; } }} />
      <button type="button" className="modo-ditado" onClick={() => setModo(modo === 'organizar' ? 'anotar' : 'organizar')} title={modo === 'organizar' ? 'O ditado passa pela IA, que organiza na agenda. Toque para só anotar.' : 'O ditado é só anotado, sem IA. Toque para a IA organizar.'} aria-label={modo === 'organizar' ? 'Modo: IA organiza' : 'Modo: só anotar'}>{modo === 'organizar' ? '✦ IA' : '✎ Só anotar'}</button>
      <Mic
        autoStart={autoMic}
        somenteTexto={modo === 'anotar' || !estaOnline()}
        onText={setOuvindo}
        onStatus={setGravando}
        onFinal={(d) => {
          setOuvindo('');
          setGravando({ gravando: false, segundos: 0 });
          if (!estaOnline()) {
            if (d.text.trim()) { save(d.text, true); return; }
            toast('Sem internet para transcrever áudio agora. Digite que eu salvo offline!');
            return;
          }
          if (d.text.trim() && EDITAR.test(d.text.trim())) return editar(d.text.trim());
          if (modo === 'anotar') {
            if (d.text.trim()) { save(d.text, true); return; }
            if (d.audio) { setDitado(d); return; }
            return;
          }
          setDitado(d);
        }}
      />
      {(gravando.gravando || ouvindo) && (
        <div className="ouvindo" aria-live="polite">
          <div className="small muted">
            {gravando.gravando
              ? `Gravando ${fmtSeg(gravando.segundos)} · fale normalmente e toque no quadrado para terminar.`
              : 'Ouvindo · toque no quadrado para terminar.'}
          </div>
          {ouvindo && <ul>{quebrarLinhas(ouvindo).map((l, i) => <li key={i}>{l}</li>)}</ul>}
        </div>
      )}
      {(edicao.carregando || edicao.resposta) && (
        <div className="ouvindo">
          {edicao.carregando ? <div className="small muted"><Ic e="✦" /> Procurando o que mudar…</div> : edicao.resposta && <RespostaCard r={edicao.resposta.r} onFeito={() => setTimeout(edicao.limpar, 1200)} />}
          {edicao.resposta && <button type="button" className="btn link" onClick={edicao.limpar}>Fechar</button>}
        </div>
      )}
    </form>
  );
}
