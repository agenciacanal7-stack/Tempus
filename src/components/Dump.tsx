import { Ic } from './Ic';
import { useState } from 'react';
import { useTempus } from '../store';
import { Icon } from './Icon';
import { Mic, type Ditado, type StatusGravacao } from './Mic';
import { organizarNoFundo } from './Organizar';
import { toast } from './Toast';
import { parseTask } from '../parse';
import { shortDate } from '../dates';
import { quebrarLinhas } from '../linhas';
import { useAssistente } from '../ia';
import { RespostaCard, useChamada } from './RespostaIA';
import { estaOffline } from '../offline';

// Frases que pedem para mudar algo que já existe, em vez de criar.
const EDITAR = /^(remarca|remarcar|muda|mudar|troca|trocar|passa|passar|adia|adiar|move|mover|renomeia|renomear|desmarca|cancela)\b/i;

// Separa um texto em várias tarefas no modo simples/offline.
function split(text: string): string[] {
  return text.split(/\s*(?:;|\n|\be também\b|\be depois\b(?!\s+de\s+amanh)|\balém disso\b|\boutra coisa\b)\s*/i).map((x) => x.trim()).filter((x) => x.length > 1);
}

function fmtSeg(s: number): string {
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, '0')}`;
}

const GRAV_VAZIO: StatusGravacao = { gravando: false, segundos: 0, nivel: 0, temVoz: false };

// Barrinhas que reagem ao volume da voz em tempo real enquanto grava.
export function VozOnda({ nivel }: { nivel: number }) {
  const pesos = [0.45, 0.8, 1, 0.75, 0.5];
  return (
    <span className="voz-onda" aria-hidden="true">
      {pesos.map((p, i) => (
        <span key={i} style={{ height: `${Math.max(4, Math.min(16, Math.round(4 + (nivel / 100) * 12 * p)))}px` }} />
      ))}
    </span>
  );
}

// Despejo mental: escreve ou fala. Ao clicar em Salvar (ou encerrar o áudio),
// a IA lê tudo e organiza tarefas, subtarefas, datas e horários automaticamente.
export function Dump({ autoFocus = false, onDone, autoMic = false }: { autoFocus?: boolean; onDone?: () => void; autoMic?: boolean }) {
  const { addTask, tasks, events, settings } = useTempus();
  const [text, setText] = useState('');
  const [ouvindo, setOuvindo] = useState('');
  const [gravando, setGravando] = useState<StatusGravacao>(GRAV_VAZIO);
  const [modo, setModoState] = useState<'organizar' | 'anotar'>(() => (localStorage.getItem('tempus.ditado') === 'anotar' ? 'anotar' : 'organizar'));
  const setModo = (m: 'organizar' | 'anotar') => {
    setModoState(m);
    localStorage.setItem('tempus.ditado', m);
    toast(m === 'anotar' ? 'Modo rápido: só anotar, sem IA' : 'Modo inteligente: a IA organiza tudo ao salvar');
  };
  const pedir = useAssistente();
  const edicao = useChamada();
  const editar = (t: string) => {
    if (estaOffline()) { toast('Sem internet para editar com a IA agora. Você pode mudar direto na tarefa.'); return; }
    setText('');
    edicao.rodar('editar', () => pedir('editar', t));
  };

  const saveLocal = async (raw: string, many = false) => {
    if (!estaOffline() && EDITAR.test(raw.trim())) return editar(raw.trim());
    const parts = many ? split(raw) : [raw.trim()];
    if (!parts[0]) return;
    setText('');
    try {
      for (const p of parts) await addTask(p);
      const sufixo = estaOffline() ? ' (salvo offline)' : '';
      if (parts.length > 1) toast(`${parts.length} tarefas anotadas${sufixo}`);
      else {
        const p = parseTask(parts[0]);
        toast(p.due_date ? `Anotado para ${shortDate(p.due_date).toLowerCase()}${p.due_time ? ' às ' + p.due_time : ''}${sufixo}` : `Anotado na caixa de entrada${sufixo}`);
      }
      onDone?.();
    } catch (e) {
      setText(raw);
      toast(`Não consegui salvar: ${(e as Error).message}`);
    }
  };

  const enviarParaIA = (d: Ditado) => {
    organizarNoFundo(d, { tasks, events, settings }, (t) => saveLocal(t, true));
    onDone?.();
  };

  const salvarTexto = async (raw: string) => {
    const limpo = raw.trim();
    if (!limpo) return;
    if (!estaOffline() && EDITAR.test(limpo)) return editar(limpo);
    if (modo === 'organizar' && !estaOffline()) {
      setText('');
      enviarParaIA({ text: limpo, audio: null });
      return;
    }
    await saveLocal(limpo, limpo.includes('\n'));
  };

  return (
    <form className="dump" onSubmit={(e) => { e.preventDefault(); salvarTexto(text); }}>
      <div className="dump-linha">
        <Icon name="plus" size={22} color="var(--primary)" width={2.4} />
        <label style={{ position: 'absolute', left: -9999 }} htmlFor="dump">Despejo mental</label>
        <textarea
          id="dump"
          rows={2}
          autoFocus={autoFocus}
          value={text}
          placeholder="Escreva ou fale tarefas, prazos, horários e etapas…"
          autoComplete="off"
          onChange={(e) => {
            setText(e.target.value);
            e.target.style.height = 'auto';
            e.target.style.height = `${Math.min(e.target.scrollHeight, 220)}px`;
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              salvarTexto(text);
              (e.target as HTMLTextAreaElement).style.height = 'auto';
            }
          }}
        />
      </div>

      {(gravando.gravando || ouvindo) && (
        <div className="ouvindo" aria-live="polite">
          <div className="small muted">
            {gravando.gravando ? (
              <>
                <VozOnda nivel={gravando.nivel} />
                Gravando {fmtSeg(gravando.segundos)} · fale normalmente e toque no quadrado para finalizar.
              </>
            ) : (
              'Ouvindo · toque no quadrado para finalizar.'
            )}
          </div>
          {ouvindo && <ul>{quebrarLinhas(ouvindo).map((l, i) => <li key={i}>{l}</li>)}</ul>}
        </div>
      )}

      {(edicao.carregando || edicao.resposta) && (
        <div className="ouvindo">
          {edicao.carregando ? <div className="small muted"><Ic e="✦" /> Procurando o que mudar</div> : edicao.resposta && <RespostaCard r={edicao.resposta.r} onFeito={() => setTimeout(edicao.limpar, 1200)} />}
          {edicao.resposta && <button type="button" className="btn link" onClick={edicao.limpar}>Fechar</button>}
        </div>
      )}

      <div className="dump-acoes">
        <button
          type="button"
          className="modo-ditado"
          onClick={() => setModo(modo === 'organizar' ? 'anotar' : 'organizar')}
          title={modo === 'organizar' ? 'Ao salvar ou gravar, a IA lê tudo e organiza tarefas, subtarefas e horários.' : 'Anota direto sem passar pela IA.'}
          aria-label={modo === 'organizar' ? 'Modo: IA organiza' : 'Modo: só anotar'}
        >
          <Ic e={modo === 'organizar' ? '✦' : '✏️'} size={14} /> {modo === 'organizar' ? 'IA organiza' : 'Só anotar'}
        </button>
        <Mic
          autoStart={autoMic}
          somenteTexto={modo === 'anotar' || estaOffline()}
          onText={setOuvindo}
          onStatus={setGravando}
          onFinal={(d) => {
            setOuvindo('');
            setGravando(GRAV_VAZIO);
            const textoLimpo = d.text.trim();
            if (estaOffline()) {
              if (textoLimpo) { saveLocal(textoLimpo, true); return; }
              toast('Sem internet para transcrever o áudio pela IA. Digite e toque em Salvar para guardar offline.');
              return;
            }
            if (textoLimpo && EDITAR.test(textoLimpo)) return editar(textoLimpo);
            if (modo === 'anotar' && textoLimpo) { saveLocal(textoLimpo, true); return; }
            if (d.audio || textoLimpo) enviarParaIA(d);
          }}
        />
        <div className="grow" />
        <button type="submit" className="btn primary principal" disabled={!text.trim()}>
          Salvar
        </button>
      </div>
    </form>
  );
}
