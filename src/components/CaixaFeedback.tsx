import { useState } from 'react';
import { Ic } from './Ic';
import { toast } from './Toast';

type Props = {
  token: string;
  aoFechar: () => void;
};

const TIPOS = [
  { id: 'ideia', label: 'Ideia nova' },
  { id: 'melhoria', label: 'Melhoria' },
  { id: 'falha', label: 'Falha ou erro' },
] as const;

export function CaixaFeedback({ token, aoFechar }: Props) {
  const [tipo, setTipo] = useState<'ideia' | 'melhoria' | 'falha'>('melhoria');
  const [nota, setNota] = useState<number>(5);
  const [mensagem, setMensagem] = useState('');
  const [enviando, setEnviando] = useState(false);

  const enviar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mensagem.trim()) return;
    setEnviando(true);
    try {
      const r = await fetch('/api/acesso', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ acao: 'feedback', tipo, nota, mensagem }),
      });
      if (!r.ok) {
        toast('Não foi possível enviar agora.');
        return;
      }
      toast('Obrigado! Seu feedback chegou para nós.');
      aoFechar();
    } catch {
      toast('Sem conexão para enviar agora.');
    } finally {
      setEnviando(false);
    }
  };

  return (
    <div className="overlay" onClick={aoFechar}>
      <form className="modal col" role="dialog" aria-modal="true" aria-label="Feedbacks" style={{ maxWidth: 460, width: '100%', gap: 14 }} onClick={(e) => e.stopPropagation()} onSubmit={enviar}>
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <div className="row" style={{ gap: 8 }}>
            <Ic e="💬" size={20} />
            <h2 className="h2">Feedbacks</h2>
          </div>
          <button type="button" className="btn link" onClick={aoFechar}>Fechar</button>
        </div>

        <p className="small muted">Envie ideias de novas funções, melhorias ou alguma falha que você encontrou.</p>

        <div className="col" style={{ gap: 6 }}>
          <span className="small muted">Assunto</span>
          <div className="row" style={{ gap: 8 }}>
            {TIPOS.map((t) => (
              <button
                key={t.id}
                type="button"
                className={`btn ${tipo === t.id ? 'soft' : 'ghost'}`}
                style={{ minHeight: 38, padding: '6px 12px' }}
                onClick={() => setTipo(t.id)}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        <div className="col" style={{ gap: 6 }}>
          <span className="small muted">Como está sendo sua experiência? (1 a 5)</span>
          <div className="row" style={{ gap: 6 }}>
            {[1, 2, 3, 4, 5].map((n) => (
              <button
                key={n}
                type="button"
                className={`btn ${nota === n ? 'soft' : 'ghost'}`}
                style={{ minWidth: 44, minHeight: 38, padding: '6px 10px' }}
                onClick={() => setNota(n)}
              >
                {n}
              </button>
            ))}
          </div>
        </div>

        <textarea
          className="input"
          rows={4}
          placeholder={
            tipo === 'ideia'
              ? 'Qual função nova você gostaria de ter no Dito?'
              : tipo === 'falha'
                ? 'O que aconteceu e em qual tela?'
                : 'O que podemos melhorar para ficar mais fácil para você?'
          }
          value={mensagem}
          onChange={(e) => setMensagem(e.target.value)}
          maxLength={800}
          required
        />

        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button type="button" className="btn ghost" onClick={aoFechar}>Cancelar</button>
          <button type="submit" className="btn primary" disabled={enviando}>
            {enviando ? 'Enviando' : 'Enviar feedback'}
          </button>
        </div>
      </form>
    </div>
  );
}
