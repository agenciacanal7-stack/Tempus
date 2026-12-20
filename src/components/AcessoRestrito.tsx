import { useState } from 'react';
import { useTempus } from '../store';
import { toast } from './Toast';
import { Ic } from './Ic';

type Props = {
  email: string;
  status: string;
  aoVerificar: () => void;
};

export function AcessoRestrito({ email, status, aoVerificar }: Props) {
  const { sairDaConta } = useTempus();
  const [nome, setNome] = useState('');
  const [plataforma, setPlataforma] = useState('android');
  const [enviado, setEnviado] = useState(status === 'pendente');
  const [erro, setErro] = useState('');
  const [enviando, setEnviando] = useState(false);

  const pedir = async (e: React.FormEvent) => {
    e.preventDefault();
    setErro('');
    setEnviando(true);
    try {
      const r = await fetch('/api/acesso', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ acao: 'pedir', nome, email, plataforma }),
      });
      const j = await r.json();
      if (!r.ok) {
        setErro(j.erro || 'Não foi possível enviar o pedido.');
        return;
      }
      setEnviado(true);
    } catch {
      setErro('Sem conexão para enviar o pedido.');
    } finally {
      setEnviando(false);
    }
  };

  return (
    <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', padding: 24 }}>
      <div className="card col" style={{ maxWidth: 440, width: '100%', gap: 16 }}>
        <div className="row" style={{ gap: 10 }}>
          <Ic e="🗝️" size={24} />
          <h1 className="h2">Acesso exclusivo para convidados</h1>
        </div>

        {status === 'bloqueado' ? (
          <p className="muted">
            O acesso da conta <strong>{email}</strong> está pausado no momento. Fale com quem te enviou o convite.
          </p>
        ) : status === 'offline_sem_autorizacao' ? (
          <p className="muted">
            Você está sem internet e ainda não há autorização local válida para <strong>{email}</strong>. Conecte-se para validar sua conta com segurança.
          </p>
        ) : status === 'erro_verificacao' ? (
          <p className="muted">
            Não foi possível confirmar as permissões de <strong>{email}</strong> agora. Por segurança, o acesso fica bloqueado até a verificação concluir.
          </p>
        ) : status === 'sessao_expirada' ? (
          <p className="muted">
            Sua sessão para <strong>{email}</strong> expirou. Saia e entre novamente para continuar.
          </p>
        ) : enviado ? (
          <p className="muted">
            Seu pedido para <strong>{email}</strong> já está na fila. Assim que for aprovado, toque em verificar abaixo.
          </p>
        ) : (
          <form className="col" style={{ gap: 12 }} onSubmit={pedir}>
            <p className="muted">
              O Dito está em fase fechada de testes. Preencha seu nome para pedir a liberação da conta <strong>{email}</strong>.
            </p>
            <input
              className="input"
              placeholder="Seu nome"
              value={nome}
              onChange={(e) => setNome(e.target.value)}
              required
            />
            <select className="input" value={plataforma} onChange={(e) => setPlataforma(e.target.value)}>
              <option value="android">Celular Android</option>
              <option value="iphone">iPhone</option>
              <option value="mac">Mac</option>
              <option value="web">Navegador</option>
            </select>
            {erro && <span className="small" style={{ color: '#C8664C' }}>{erro}</span>}
            <button type="submit" className="btn primary" disabled={enviando}>
              {enviando ? 'Enviando pedido' : 'Pedir convite'}
            </button>
          </form>
        )}

        <div className="row" style={{ justifyContent: 'space-between' }}>
          <button
            type="button"
            className={enviado || status === 'bloqueado' || status === 'offline_sem_autorizacao' || status === 'erro_verificacao' || status === 'sessao_expirada' ? 'btn primary' : 'btn ghost'}
            onClick={aoVerificar}
          >
            Verificar novamente
          </button>
          <button type="button" className="btn link" onClick={async () => { const r = await sairDaConta(); toast(r.mensagem); }}>
            Sair
          </button>
        </div>
      </div>
    </div>
  );
}
