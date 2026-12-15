import { useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from '../supabase';
import { Ic } from '../components/Ic';

type Convite = {
  id: string;
  nome: string;
  email: string;
  plataforma: string;
  status: 'pendente' | 'aprovado' | 'bloqueado';
  observacao: string;
  flags: Record<string, boolean>;
  ultimo_acesso: string | null;
  ultimo_aparelho: string;
  versao_app: string;
  created_at: string;
};

type Aparelho = {
  id: string;
  user_id: string;
  email: string;
  tipo: string;
  tz: string;
  created_at: string;
};

type ErroAparelho = {
  id: string;
  email: string;
  aparelho: string;
  tela: string;
  mensagem: string;
  resolvido: boolean;
  created_at: string;
};

type AvisoGlobal = {
  id: string;
  titulo: string;
  mensagem: string;
  destino: string;
  aparelhos_enviados: number;
  created_at: string;
};

type UsuarioAuth = {
  id: string;
  email: string;
  created_at: string;
  last_sign_in_at: string | null;
};

type DadosAdmin = {
  convites: Convite[];
  aparelhos: Aparelho[];
  erros: ErroAparelho[];
  avisos: AvisoGlobal[];
  usuarios: UsuarioAuth[];
};

type Aba = 'convites' | 'notificacoes' | 'aparelhos' | 'erros';

function formatarData(iso: string | null) {
  if (!iso) return 'Nunca entrou';
  try {
    return new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
  } catch {
    return iso;
  }
}

export function Admin() {
  const [session, setSession] = useState<Session | null>(null);
  const [carregandoAuth, setCarregandoAuth] = useState(true);
  const [dados, setDados] = useState<DadosAdmin | null>(null);
  const [erroAcesso, setErroAcesso] = useState('');
  const [aba, setAba] = useState<Aba>('convites');
  const [avisoTela, setAvisoTela] = useState('');
  const [ocupado, setOcupado] = useState(false);

  // Novo convite manual
  const [novoNome, setNovoNome] = useState('');
  const [novoEmail, setNovoEmail] = useState('');
  const [novaPlat, setNovaPlat] = useState('android');

  // Edição de observação / flags
  const [editandoId, setEditandoId] = useState<string | null>(null);
  const [obsEdit, setObsEdit] = useState('');
  const [flagBeta, setFlagBeta] = useState(false);
  const [flagSemIA, setFlagSemIA] = useState(false);

  // Envio de notificação
  const [notifTitulo, setNotifTitulo] = useState('Dito');
  const [notifMsg, setNotifMsg] = useState('');
  const [notifDestino, setNotifDestino] = useState('todos');

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setCarregandoAuth(false);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => {
      setSession(s);
      setCarregandoAuth(false);
    });
    return () => sub.subscription.unsubscribe();
  }, []);

  const carregarDados = async (token: string) => {
    setErroAcesso('');
    try {
      const r = await fetch('/api/admin', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const j = await r.json();
      if (!r.ok) {
        setErroAcesso(j.erro || 'Acesso restrito.');
        setDados(null);
        return;
      }
      setDados(j);
    } catch {
      setErroAcesso('Não foi possível conectar ao servidor.');
    }
  };

  useEffect(() => {
    if (session?.access_token) carregarDados(session.access_token);
  }, [session?.access_token]);

  const postAdmin = async (body: Record<string, unknown>) => {
    if (!session?.access_token) return null;
    setOcupado(true);
    setAvisoTela('');
    try {
      const r = await fetch('/api/admin', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify(body),
      });
      const j = await r.json();
      if (!r.ok) {
        setAvisoTela(j.erro || 'Não foi possível concluir a ação.');
        return null;
      }
      await carregarDados(session.access_token);
      return j;
    } catch {
      setAvisoTela('Falha de rede ao enviar comando.');
      return null;
    } finally {
      setOcupado(false);
    }
  };

  const entrarGoogle = () => {
    supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: `${window.location.origin}/admin` },
    });
  };

  const sair = async () => {
    await supabase.auth.signOut();
    setDados(null);
    setErroAcesso('');
  };

  if (carregandoAuth) return null;

  if (!session) {
    return (
      <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', padding: 24 }}>
        <div className="card col" style={{ maxWidth: 420, width: '100%', gap: 16, textAlign: 'center' }}>
          <div className="row" style={{ justifyContent: 'center', gap: 10 }}>
            <Ic e="🔒" size={24} />
            <h1 className="h2">Painel Administrativo — Dito</h1>
          </div>
          <p className="muted">Área exclusiva de gestão de convidados, aparelhos e notificações.</p>
          <button type="button" className="btn primary" onClick={entrarGoogle}>
            Entrar com Google
          </button>
        </div>
      </div>
    );
  }

  if (erroAcesso) {
    return (
      <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', padding: 24 }}>
        <div className="card col" style={{ maxWidth: 420, width: '100%', gap: 16, textAlign: 'center' }}>
          <div className="row" style={{ justifyContent: 'center', gap: 10 }}>
            <Ic e="🔒" size={24} />
            <h1 className="h2">Acesso restrito</h1>
          </div>
          <p className="muted">{erroAcesso}</p>
          <p className="small muted">Conta atual: {session.user.email}</p>
          <button type="button" className="btn ghost" onClick={sair}>Sair desta conta</button>
        </div>
      </div>
    );
  }

  const pendentes = dados?.convites.filter((c) => c.status === 'pendente').length || 0;
  const aprovados = dados?.convites.filter((c) => c.status === 'aprovado').length || 0;
  const errosAbertos = dados?.erros.filter((e) => !e.resolvido).length || 0;

  return (
    <div style={{ minHeight: '100vh', padding: '28px 20px 80px', maxWidth: 980, margin: '0 auto' }} className="col">
      <header className="row" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
        <div className="col" style={{ gap: 4 }}>
          <span className="label">Administração do Dito</span>
          <h1 className="title" style={{ fontSize: 28 }}>Painel de Controle</h1>
        </div>
        <div className="row">
          <a href="/" className="btn ghost" style={{ textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 8 }}>
            <Ic e="🚀" size={16} /> Abrir o Dito
          </a>
          <button type="button" className="btn ghost" onClick={() => carregarDados(session.access_token)} disabled={ocupado}>
            Atualizar
          </button>
          <button type="button" className="btn link" onClick={sair}>Sair</button>
        </div>
      </header>

      <div className="grid3">
        <div className="card col" style={{ gap: 4, padding: 18 }}>
          <span className="small muted">Convidados aprovados</span>
          <strong style={{ fontSize: 26 }}>{aprovados}</strong>
          <span className="small muted">{pendentes} aguardando aprovação</span>
        </div>
        <div className="card col" style={{ gap: 4, padding: 18 }}>
          <span className="small muted">Aparelhos conectados</span>
          <strong style={{ fontSize: 26 }}>{dados?.aparelhos.length || 0}</strong>
          <span className="small muted">{dados?.usuarios.length || 0} contas registradas</span>
        </div>
        <div className="card col" style={{ gap: 4, padding: 18 }}>
          <span className="small muted">Erros em aberto</span>
          <strong style={{ fontSize: 26 }}>{errosAbertos}</strong>
          <span className="small muted">Registrados pelos aparelhos</span>
        </div>
      </div>

      <nav className="row" aria-label="Seções do painel">
        <button type="button" className={`btn ${aba === 'convites' ? 'soft' : 'ghost'}`} onClick={() => setAba('convites')}>
          <Ic e="🗝️" size={16} /> Convites ({dados?.convites.length || 0})
        </button>
        <button type="button" className={`btn ${aba === 'notificacoes' ? 'soft' : 'ghost'}`} onClick={() => setAba('notificacoes')}>
          <Ic e="🔔" size={16} /> Notificações
        </button>
        <button type="button" className={`btn ${aba === 'aparelhos' ? 'soft' : 'ghost'}`} onClick={() => setAba('aparelhos')}>
          <Ic e="⚙️" size={16} /> Aparelhos ({dados?.aparelhos.length || 0})
        </button>
        <button type="button" className={`btn ${aba === 'erros' ? 'soft' : 'ghost'}`} onClick={() => setAba('erros')}>
          <Ic e="🆘" size={16} /> Erros ({errosAbertos})
        </button>
      </nav>

      {avisoTela && (
        <div className="card soft" role="status" style={{ padding: 14 }}>
          {avisoTela}
        </div>
      )}

      {aba === 'convites' && (
        <div className="col" style={{ gap: 16 }}>
          <form
            className="card col"
            onSubmit={async (e) => {
              e.preventDefault();
              const ok = await postAdmin({
                acao: 'criar_convite',
                nome: novoNome,
                email: novoEmail,
                plataforma: novaPlat,
                status: 'aprovado',
              });
              if (ok) {
                setNovoNome('');
                setNovoEmail('');
                setAvisoTela('Convidado adicionado e já aprovado.');
              }
            }}
          >
            <h2 className="h2">Adicionar convidado direto</h2>
            <div className="row">
              <input
                className="input grow"
                placeholder="Nome da pessoa"
                value={novoNome}
                onChange={(e) => setNovoNome(e.target.value)}
                required
              />
              <input
                className="input grow"
                type="email"
                placeholder="E-mail Google da pessoa"
                value={novoEmail}
                onChange={(e) => setNovoEmail(e.target.value)}
                required
              />
              <select className="input" style={{ width: 'auto' }} value={novaPlat} onChange={(e) => setNovaPlat(e.target.value)}>
                <option value="android">Android</option>
                <option value="iphone">iPhone</option>
                <option value="mac">Mac</option>
                <option value="web">Navegador</option>
              </select>
              <button type="submit" className="btn primary" disabled={ocupado}>
                Adicionar convidado
              </button>
            </div>
          </form>

          <div className="col" style={{ gap: 10 }}>
            {(dados?.convites || []).map((c) => {
              const editando = editandoId === c.id;
              return (
                <div key={c.id} className="card col" style={{ gap: 10, padding: 18 }}>
                  <div className="row" style={{ justifyContent: 'space-between' }}>
                    <div className="col" style={{ gap: 2 }}>
                      <div className="row" style={{ gap: 8 }}>
                        <strong>{c.nome || c.email}</strong>
                        <span className="chip">{c.plataforma}</span>
                        <span className="chip" style={{
                          background: c.status === 'aprovado' ? '#E3ECE2' : c.status === 'bloqueado' ? '#F6E2DF' : '#F6EFD9',
                        }}>
                          {c.status === 'aprovado' ? 'Aprovado' : c.status === 'bloqueado' ? 'Bloqueado' : 'Pendente'}
                        </span>
                      </div>
                      <span className="small muted">{c.email}</span>
                      <span className="small muted">
                        Último acesso: {formatarData(c.ultimo_acesso)}
                        {c.ultimo_aparelho ? ` · ${c.ultimo_aparelho}` : ''}
                        {c.versao_app ? ` (${c.versao_app})` : ''}
                      </span>
                      {c.observacao && !editando && <span className="small">Nota: {c.observacao}</span>}
                    </div>

                    <div className="row">
                      {c.status !== 'aprovado' && (
                        <button
                          type="button"
                          className="btn"
                          disabled={ocupado}
                          onClick={() => postAdmin({ acao: 'status_convite', id: c.id, status: 'aprovado' })}
                        >
                          Aprovar
                        </button>
                      )}
                      {c.status !== 'bloqueado' && c.email !== 'agenciacanal7@gmail.com' && (
                        <button
                          type="button"
                          className="btn ghost"
                          disabled={ocupado}
                          onClick={() => postAdmin({ acao: 'status_convite', id: c.id, status: 'bloqueado' })}
                        >
                          Bloquear
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn ghost"
                        onClick={() => {
                          if (editando) {
                            setEditandoId(null);
                          } else {
                            setEditandoId(c.id);
                            setObsEdit(c.observacao || '');
                            setFlagBeta(Boolean(c.flags?.beta));
                            setFlagSemIA(Boolean(c.flags?.sem_ia));
                          }
                        }}
                      >
                        {editando ? 'Fechar ajustes' : 'Ajustar'}
                      </button>
                    </div>
                  </div>

                  {editando && (
                    <div className="col soft" style={{ padding: 14, borderRadius: 14, gap: 10 }}>
                      <input
                        className="input"
                        placeholder="Observação interna sobre este usuário ou aparelho"
                        value={obsEdit}
                        onChange={(e) => setObsEdit(e.target.value)}
                      />
                      <div className="row">
                        <label className="row small" style={{ gap: 6 }}>
                          <input type="checkbox" checked={flagBeta} onChange={(e) => setFlagBeta(e.target.checked)} />
                          Liberar funções em teste
                        </label>
                        <label className="row small" style={{ gap: 6 }}>
                          <input type="checkbox" checked={flagSemIA} onChange={(e) => setFlagSemIA(e.target.checked)} />
                          Pausar IA só para este usuário
                        </label>
                      </div>
                      <div className="row">
                        <button
                          type="button"
                          className="btn"
                          disabled={ocupado}
                          onClick={async () => {
                            const ok = await postAdmin({
                              acao: 'salvar_convite',
                              id: c.id,
                              observacao: obsEdit,
                              flags: { beta: flagBeta, sem_ia: flagSemIA },
                            });
                            if (ok) {
                              setEditandoId(null);
                              setAvisoTela('Ajustes do usuário salvos.');
                            }
                          }}
                        >
                          Salvar ajustes
                        </button>
                        {c.email !== 'agenciacanal7@gmail.com' && (
                          <button
                            type="button"
                            className="btn link"
                            disabled={ocupado}
                            onClick={() => postAdmin({ acao: 'apagar_convite', id: c.id })}
                          >
                            Remover da lista
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {aba === 'notificacoes' && (
        <div className="col" style={{ gap: 16 }}>
          <form
            className="card col"
            onSubmit={async (e) => {
              e.preventDefault();
              const res = await postAdmin({
                acao: 'notificar',
                titulo: notifTitulo,
                mensagem: notifMsg,
                destino: notifDestino,
              });
              if (res) {
                setNotifMsg('');
                setAvisoTela(`Notificação enviada para ${res.enviados} de ${res.aparelhos} aparelho(s) conectado(s).`);
              }
            }}
          >
            <h2 className="h2">Enviar notificação para o Dito</h2>
            <p className="small muted">
              Envia na hora para os aparelhos com notificações ativas (Android, navegador, iPhone via ntfy e Mac) e também mostra no aplicativo ao abrir.
            </p>
            <div className="row">
              <div className="col grow" style={{ gap: 6 }}>
                <label className="small muted" htmlFor="notif-titulo">Título</label>
                <input
                  id="notif-titulo"
                  className="input"
                  value={notifTitulo}
                  onChange={(e) => setNotifTitulo(e.target.value)}
                  maxLength={80}
                  required
                />
              </div>
              <div className="col grow" style={{ gap: 6 }}>
                <label className="small muted" htmlFor="notif-destino">Enviar para</label>
                <select
                  id="notif-destino"
                  className="input"
                  value={notifDestino}
                  onChange={(e) => setNotifDestino(e.target.value)}
                >
                  <option value="todos">Todos os aparelhos</option>
                  {(dados?.usuarios || []).map((u) => (
                    <option key={u.id} value={u.email}>{u.email}</option>
                  ))}
                </select>
              </div>
            </div>
            <div className="col" style={{ gap: 6 }}>
              <label className="small muted" htmlFor="notif-msg">Mensagem da notificação</label>
              <textarea
                id="notif-msg"
                className="input"
                rows={3}
                placeholder="Ex: Novidade no Dito! Atualizamos a tela de Foco, me conta o que achou."
                value={notifMsg}
                onChange={(e) => setNotifMsg(e.target.value)}
                maxLength={400}
                required
              />
            </div>
            <div className="row">
              <button type="submit" className="btn primary" disabled={ocupado}>
                Enviar notificação
              </button>
            </div>
          </form>

          <div className="card col" style={{ gap: 10 }}>
            <h3 className="h2">Últimas notificações enviadas</h3>
            {(dados?.avisos || []).length === 0 && <p className="small muted">Nenhuma notificação enviada ainda.</p>}
            {(dados?.avisos || []).map((a) => (
              <div key={a.id} className="col soft" style={{ padding: 12, borderRadius: 12, gap: 4 }}>
                <div className="row" style={{ justifyContent: 'space-between' }}>
                  <strong>{a.titulo}</strong>
                  <span className="small muted">{formatarData(a.created_at)}</span>
                </div>
                <span>{a.mensagem}</span>
                <span className="small muted">Destino: {a.destino} · Enviado para {a.aparelhos_enviados} aparelho(s)</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {aba === 'aparelhos' && (
        <div className="col" style={{ gap: 16 }}>
          <div className="card col" style={{ gap: 10 }}>
            <h2 className="h2">Aparelhos com notificação ligada</h2>
            {(dados?.aparelhos || []).length === 0 && <p className="small muted">Nenhum aparelho registrado ainda.</p>}
            {(dados?.aparelhos || []).map((a) => (
              <div key={a.id} className="row soft" style={{ padding: 12, borderRadius: 12, justifyContent: 'space-between' }}>
                <div className="col" style={{ gap: 2 }}>
                  <strong>{a.email}</strong>
                  <span className="small muted">{a.tipo} · fuso {a.tz}</span>
                </div>
                <span className="small muted">Desde {formatarData(a.created_at)}</span>
              </div>
            ))}
          </div>

          <div className="card col" style={{ gap: 10 }}>
            <h2 className="h2">Contas Google que já entraram</h2>
            {(dados?.usuarios || []).map((u) => (
              <div key={u.id} className="row soft" style={{ padding: 12, borderRadius: 12, justifyContent: 'space-between' }}>
                <strong>{u.email}</strong>
                <span className="small muted">Último login: {formatarData(u.last_sign_in_at)}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {aba === 'erros' && (
        <div className="card col" style={{ gap: 10 }}>
          <h2 className="h2">Erros registrados pelos aparelhos</h2>
          {(dados?.erros || []).length === 0 && <p className="small muted">Nenhum erro registrado até agora.</p>}
          {(dados?.erros || []).map((er) => (
            <div key={er.id} className="row soft" style={{ padding: 12, borderRadius: 12, justifyContent: 'space-between' }}>
              <div className="col" style={{ gap: 4 }}>
                <div className="row" style={{ gap: 8 }}>
                  <strong>{er.email || 'Sem e-mail'}</strong>
                  {er.tela && <span className="chip">{er.tela}</span>}
                  {er.aparelho && <span className="chip">{er.aparelho}</span>}
                </div>
                <span>{er.mensagem}</span>
                <span className="small muted">{formatarData(er.created_at)}</span>
              </div>
              <button
                type="button"
                className="btn ghost"
                disabled={ocupado}
                onClick={() => postAdmin({ acao: 'resolver_erro', id: er.id, resolvido: !er.resolvido })}
              >
                {er.resolvido ? 'Reabrir' : 'Marcar como resolvido'}
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
