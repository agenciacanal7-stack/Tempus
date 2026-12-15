import { useState } from 'react';
import { Ic } from './Ic';
import { toast } from './Toast';

type Props = {
  token: string;
  aoFechar: () => void;
};

export function CaixaFeedback({ token, aoFechar }: Props) {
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
        body: JSON.stringify({ acao: 'feedback', nota, mensagem }),
      });
      if (!r.ok) {
        toast('Não foi possível enviar agora.');
        return;
      }
      toast('Obrigado! Sua opinião foi enviada.');
      aoFechar();
    } catch {
      toast('Sem conexão para enviar agora.');
    } finally {
      setEnviando(false);
    }
  };

  return (
    <div className="overlay" onClick={aoFechar}>
      <form className="modal col" role="dialog" aria-modal="true" aria-label="Enviar opinião" style={{ maxWidth: 440, width: '100%', gap: 14 }} onClick={(e) => e.stopPropagation()} onSubmit={enviar}>
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <div className="row" style={{ gap: 8 }}>
            <Ic e="💬" size={20} />
            <h2 className="h2">Enviar opinião</h2>
          </div>
          <button type="button" className="btn link" onClick={aoFechar}>Fechar</button>
        </div>
        <p className="small muted">Conte o que está funcionando bem ou o que pode melhorar no Dito.</p>
        <div className="row" style={{ gap: 6 }}>
          {[1, 2, 3, 4, 5].map((n) => (
            <button
              key={n}
              type="button"
              className={`btn ${nota === n ? 'soft' : 'ghost'}`}
              style={{ minWidth: 44 }}
              onClick={() => setNota(n)}
            >
              {n}
            </button>
          ))}
        </div>
        <textarea
          className="input"
          rows={4}
          placeholder="Escreva aqui sua sugestão, dúvida ou elogio..."
          value={mensagem}
          onChange={(e) => setMensagem(e.target.value)}
          maxLength={800}
          required
        />
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button type="button" className="btn ghost" onClick={aoFechar}>Cancelar</button>
          <button type="submit" className="btn primary" disabled={enviando}>
            {enviando ? 'Enviando' : 'Enviar opinião'}
          </button>
        </div>
      </form>
    </div>
  );
}
