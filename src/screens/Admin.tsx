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
  plano?: string;
  limite_voz_dia?: number | null;
  limite_ia_dia?: number | null;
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

type ConfigAdmin = {
  ia_pausada: boolean;
  limite_vagas: number;
  limite_voz_dia: number;
  limite_ia_dia: number;
  feedback_ativo: boolean;
  link_convite: string;
};

type Feedback = {
  id: string;
  email: string;
  nota: number | null;
  mensagem: string;
  lido: boolean;
  created_at: string;
};

type DadosAdmin = {
  convites: Convite[];
  aparelhos: Aparelho[];
  erros: ErroAparelho[];
  avisos: AvisoGlobal[];
  usuarios: UsuarioAuth[];
  config: ConfigAdmin;
  uso: {
    vozHojeTotal: number;
    iaHojeTotal: number;
    usoPorEmail: Record<string, { aberturas: number; minutos: number; vozHoje: number; iaHoje: number; vozTotal: number; iaTotal: number }>;
    tarefasPorEmail: Record<string, { criadas: number; concluidas: number }>;
    telas: Array<{ tela: string; acessos: number }>;
  };
  feedbacks: Feedback[];
};

type Aba = 'convites' | 'uso' | 'notificacoes' | 'aparelhos' | 'erros';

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

  // Edição por usuário
  const [editandoId, setEditandoId] = useState<string | null>(null);
  const [obsEdit, setObsEdit] = useState('');
  const [planoEdit, setPlanoEdit] = useState('teste');
  const [limVozEdit, setLimVozEdit] = useState('');
  const [limIAEdit, setLimIAEdit] = useState('');
  const [flagBeta, setFlagBeta] = useState(false);
  const [flagSemIA, setFlagSemIA] = useState(false);

  // Configuração geral
  const [cfgVagas, setCfgVagas] = useState('5');
  const [cfgVoz, setCfgVoz] = useState('5');
  const [cfgIA, setCfgIA] = useState('40');
  const [cfgLink, setCfgLink] = useState('https://tempus-mu-three.vercel.app');
  const [cfgFeedback, setCfgFeedback] = useState(true);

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
      if (j.config) {
        setCfgVagas(String(j.config.limite_vagas ?? 5));
        setCfgVoz(String(j.config.limite_voz_dia ?? 5));
        setCfgIA(String(j.config.limite_ia_dia ?? 40));
        setCfgLink(String(j.config.link_convite || 'https://tempus-mu-three.vercel.app'));
        setCfgFeedback(Boolean(j.config.feedback_ativo));
      }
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

  const copiarLink = async () => {
    const link = dados?.config?.link_convite || cfgLink;
    try {
      await navigator.clipboard.writeText(link);
      setAvisoTela(`Link copiado: ${link}`);
    } catch {
      setAvisoTela(`Copie o link: ${link}`);
    }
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
          <p className="muted">Área exclusiva de gestão de convidados, uso, limites e notificações.</p>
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
  const aprovadosConvidados = dados?.convites.filter((c) => c.status === 'aprovado' && c.email !== 'agenciacanal7@gmail.com').length || 0;
  const errosAbertos = dados?.erros.filter((e) => !e.resolvido).length || 0;
  const fbNovos = dados?.feedbacks.filter((f) => !f.lido).length || 0;
  const iaPausada = Boolean(dados?.config?.ia_pausada);

  return (
    <div style={{ minHeight: '100vh', padding: '28px 20px 80px', maxWidth: 1040, margin: '0 auto' }} className="col">
      <header className="row" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
        <div className="col" style={{ gap: 4 }}>
          <span className="label">Administração do Dito</span>
          <h1 className="title" style={{ fontSize: 28 }}>Painel de Controle</h1>
        </div>
        <div className="row">
          <button type="button" className="btn soft" onClick={copiarLink}>
            <Ic e="📎" size={16} /> Copiar link de convite
          </button>
          <button
            type="button"
            className="btn ghost"
            style={iaPausada ? { borderColor: '#C8664C', color: '#C8664C' } : undefined}
            disabled={ocupado}
            onClick={async () => {
              const ok = await postAdmin({ acao: 'salvar_config', ia_pausada: !iaPausada });
              if (ok) setAvisoTela(!iaPausada ? 'IA pausada para todos os convidados.' : 'IA liberada novamente para os convidados.');
            }}
          >
            <Ic e={iaPausada ? '🔒' : '⚡'} size={16} /> {iaPausada ? 'IA pausada (religar)' : 'Pausar IA (emergência)'}
          </button>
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
          <span className="small muted">Vagas de convidados</span>
          <strong style={{ fontSize: 26 }}>{aprovadosConvidados} / {dados?.config?.limite_vagas ?? 5}</strong>
          <span className="small muted">{pendentes} aguardando aprovação</span>
        </div>
        <div className="card col" style={{ gap: 4, padding: 18 }}>
          <span className="small muted">Uso das chaves grátis hoje</span>
          <strong style={{ fontSize: 26 }}>{dados?.uso?.vozHojeTotal || 0} voz · {dados?.uso?.iaHojeTotal || 0} IA</strong>
          <span className="small muted">Padrão: {dados?.config?.limite_voz_dia ?? 5} voz e {dados?.config?.limite_ia_dia ?? 40} IA por dia</span>
        </div>
        <div className="card col" style={{ gap: 4, padding: 18 }}>
          <span className="small muted">Aparelhos e opiniões</span>
          <strong style={{ fontSize: 26 }}>{dados?.aparelhos.length || 0} aparelhos</strong>
          <span className="small muted">{fbNovos} feedback(s) novo(s) · {errosAbertos} erro(s)</span>
        </div>
      </div>

      <nav className="row" aria-label="Seções do painel">
        <button type="button" className={`btn ${aba === 'convites' ? 'soft' : 'ghost'}`} onClick={() => setAba('convites')}>
          <Ic e="🗝️" size={16} /> Convites ({dados?.convites.length || 0})
        </button>
        <button type="button" className={`btn ${aba === 'uso' ? 'soft' : 'ghost'}`} onClick={() => setAba('uso')}>
          <Ic e="📊" size={16} /> Uso e Regras ({fbNovos})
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
              const em = c.email.toLowerCase();
              const uUso = dados?.uso?.usoPorEmail?.[em];
              const uTar = dados?.uso?.tarefasPorEmail?.[em];
              const limVoz = c.limite_voz_dia ?? dados?.config?.limite_voz_dia ?? 5;
              const limIA = c.limite_ia_dia ?? dados?.config?.limite_ia_dia ?? 40;

              return (
                <div key={c.id} className="card col" style={{ gap: 10, padding: 18 }}>
                  <div className="row" style={{ justifyContent: 'space-between' }}>
                    <div className="col" style={{ gap: 3 }}>
                      <div className="row" style={{ gap: 8 }}>
                        <strong>{c.nome || c.email}</strong>
                        <span className="chip">{c.plataforma}</span>
                        <span className="chip">{c.plano || 'teste'}</span>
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
                      </span>
                      <span className="small">
                        Termômetro: {uTar?.criadas || 0} tarefas criadas ({uTar?.concluidas || 0} feitas) · {uUso?.aberturas || 0} aberturas · {uUso?.minutos || 0} min no app · Voz hoje: {uUso?.vozHoje || 0}/{limVoz} · IA hoje: {uUso?.iaHoje || 0}/{limIA}
                      </span>
                      {c.observacao && !editando && <span className="small muted">Nota: {c.observacao}</span>}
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
                            setPlanoEdit(c.plano || 'teste');
                            setLimVozEdit(c.limite_voz_dia !== null && c.limite_voz_dia !== undefined ? String(c.limite_voz_dia) : '');
                            setLimIAEdit(c.limite_ia_dia !== null && c.limite_ia_dia !== undefined ? String(c.limite_ia_dia) : '');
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
                      <div className="row">
                        <div className="col grow" style={{ gap: 4 }}>
                          <label className="small muted">Plano do usuário</label>
                          <select className="input" value={planoEdit} onChange={(e) => setPlanoEdit(e.target.value)}>
                            <option value="teste">Teste (convidado)</option>
                            <option value="basico">Básico</option>
                            <option value="completo">Completo</option>
                          </select>
                        </div>
                        <div className="col grow" style={{ gap: 4 }}>
                          <label className="small muted">Limite de voz/dia (vazio = padrão)</label>
                          <input className="input" type="number" min={0} max={200} placeholder={String(dados?.config?.limite_voz_dia ?? 5)} value={limVozEdit} onChange={(e) => setLimVozEdit(e.target.value)} />
                        </div>
                        <div className="col grow" style={{ gap: 4 }}>
                          <label className="small muted">Limite de IA/dia (vazio = padrão)</label>
                          <input className="input" type="number" min={0} max={500} placeholder={String(dados?.config?.limite_ia_dia ?? 40)} value={limIAEdit} onChange={(e) => setLimIAEdit(e.target.value)} />
                        </div>
                      </div>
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
                              plano: planoEdit,
                              limite_voz_dia: limVozEdit === '' ? null : Number(limVozEdit),
                              limite_ia_dia: limIAEdit === '' ? null : Number(limIAEdit),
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

      {aba === 'uso' && (
        <div className="col" style={{ gap: 16 }}>
          <form
            className="card col"
            onSubmit={async (e) => {
              e.preventDefault();
              const ok = await postAdmin({
                acao: 'salvar_config',
                limite_vagas: Number(cfgVagas) || 5,
                limite_voz_dia: Number(cfgVoz) || 5,
                limite_ia_dia: Number(cfgIA) || 40,
                link_convite: cfgLink,
                feedback_ativo: cfgFeedback,
              });
              if (ok) setAvisoTela('Regras gerais e limites atualizados.');
            }}
          >
            <h2 className="h2">Regras gerais, vagas e limites padrão</h2>
            <div className="row">
              <div className="col grow" style={{ gap: 4 }}>
                <label className="small muted">Máximo de vagas</label>
                <input className="input" type="number" min={1} max={500} value={cfgVagas} onChange={(e) => setCfgVagas(e.target.value)} />
              </div>
              <div className="col grow" style={{ gap: 4 }}>
                <label className="small muted">Voz de IA por dia (padrão)</label>
                <input className="input" type="number" min={0} max={200} value={cfgVoz} onChange={(e) => setCfgVoz(e.target.value)} />
              </div>
              <div className="col grow" style={{ gap: 4 }}>
                <label className="small muted">Pedidos de IA por dia (padrão)</label>
                <input className="input" type="number" min={0} max={500} value={cfgIA} onChange={(e) => setCfgIA(e.target.value)} />
              </div>
            </div>
            <div className="col" style={{ gap: 4 }}>
              <label className="small muted">Link de convite (usado no botão Copiar link)</label>
              <input className="input" value={cfgLink} onChange={(e) => setCfgLink(e.target.value)} />
            </div>
            <label className="row small" style={{ gap: 8 }}>
              <input type="checkbox" checked={cfgFeedback} onChange={(e) => setCfgFeedback(e.target.checked)} />
              Mostrar botão de enviar opinião dentro do Dito para os testadores
            </label>
            <div className="row">
              <button type="submit" className="btn primary" disabled={ocupado}>
                Salvar regras gerais
              </button>
            </div>
          </form>

          <div className="card col" style={{ gap: 10 }}>
            <h2 className="h2">Ranking das ferramentas mais usadas</h2>
            {(dados?.uso?.telas || []).length === 0 && <p className="small muted">Ainda não há acessos registrados por tela.</p>}
            {(dados?.uso?.telas || []).map((t) => (
              <div key={t.tela} className="row soft" style={{ padding: 10, borderRadius: 12, justifyContent: 'space-between' }}>
                <strong style={{ textTransform: 'capitalize' }}>{t.tela}</strong>
                <span className="chip">{t.acessos} abertura(s)</span>
              </div>
            ))}
          </div>

          <div className="card col" style={{ gap: 10 }}>
            <h2 className="h2">Opiniões enviadas pelos testadores</h2>
            {(dados?.feedbacks || []).length === 0 && <p className="small muted">Nenhum feedback enviado ainda.</p>}
            {(dados?.feedbacks || []).map((fb) => (
              <div key={fb.id} className="row soft" style={{ padding: 12, borderRadius: 12, justifyContent: 'space-between' }}>
                <div className="col" style={{ gap: 4 }}>
                  <div className="row" style={{ gap: 8 }}>
                    <strong>{fb.email}</strong>
                    {fb.nota && <span className="chip">Nota {fb.nota}/5</span>}
                    {!fb.lido && <span className="chip">Novo</span>}
                  </div>
                  <span>{fb.mensagem}</span>
                  <span className="small muted">{formatarData(fb.created_at)}</span>
                </div>
                <button
                  type="button"
                  className="btn ghost"
                  disabled={ocupado}
                  onClick={() => postAdmin({ acao: 'ler_feedback', id: fb.id, lido: !fb.lido })}
                >
                  {fb.lido ? 'Marcar não lido' : 'Marcar como lido'}
                </button>
              </div>
            ))}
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
