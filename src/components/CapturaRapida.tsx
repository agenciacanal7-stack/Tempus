import { useRef, useState } from 'react';
import { useTempus } from '../store';
import { useHojeLocal } from '../useHojeLocal';
import { toast } from './Toast';

type CapturaRapidaProps = {
  placeholder?: string;
  ariaLabel?: string;
  compacta?: boolean;
};

// Entrada rápida para criar uma tarefa para hoje sem sair da tela (preserva fila offline e sync).
export function CapturaRapida({
  placeholder = 'Adicionar tarefa rápida para hoje…',
  ariaLabel = 'Adicionar tarefa rápida para hoje',
  compacta = false,
}: CapturaRapidaProps) {
  const { addTask } = useTempus();
  const hojeStr = useHojeLocal();
  const [texto, setTexto] = useState('');
  const [enviando, setEnviando] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const enviar = async (e: React.FormEvent) => {
    e.preventDefault();
    const limpo = texto.trim();
    if (!limpo || enviando) return;
    setEnviando(true);
    try {
      await addTask(limpo, { due_date: hojeStr });
      setTexto('');
      toast('Tarefa adicionada para hoje');
      inputRef.current?.focus();
    } finally {
      setEnviando(false);
    }
  };

  return (
    <form className={`captura-rapida${compacta ? ' compacta' : ''}`} onSubmit={enviar} aria-label={ariaLabel}>
      <input
        ref={inputRef}
        type="text"
        className="input captura-rapida-input"
        value={texto}
        onChange={(e) => setTexto(e.target.value)}
        placeholder={placeholder}
        aria-label={ariaLabel}
        disabled={enviando}
        autoComplete="off"
      />
      <button
        type="submit"
        className="btn primary captura-rapida-btn"
        disabled={enviando || !texto.trim()}
      >
        {enviando ? '…' : '+ Adicionar'}
      </button>
    </form>
  );
}
