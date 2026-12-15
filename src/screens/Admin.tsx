import { useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from '../supabase';
import { Ic } from '../components/Ic';
import './admin.css';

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

type Aparelho = { id: string; user_id: string; email: string; tipo: string; tz: string; created_at: string };
type ErroAparelho = { id: string; email: string; aparelho: string; tela: string; mensagem: string; resolvido: boolean; created_at: string };
type AvisoGlobal = { id: string; titulo: string; mensagem: string; destino: string; aparelhos_enviados: number; created_at: string };
type UsuarioAuth = { id: string; email: string; created_at: string; last_sign_in_at: string | null };
type Feedback = { id: string; email: string; tipo?: string; nota: number | null; mensagem: string; lido: boolean; created_at: string };

type ConfigAdmin = {
  ia_pausada: boolean;
  limite_vagas: number;
  limite_voz_dia: number;
  limite_ia_dia: number;
  feedback_ativo: boolean;
  link_convite: string;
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
    chavesAtivas?: number;
    usoPorEmail: Record<string, { aberturas: number; minutos: number; vozHoje: number; iaHoje: number; vozTotal: number; iaTotal: number }>;
    tarefasPorEmail: Record<string, { criadas: number; concluidas: number }>;
    telas: Array<{ tela: string; acessos: number }>;
  };
  feedbacks: Feedback[];
};

type Aba = 'visao' | 'convites' | 'notificacoes' | 'regras' | 'aparelhos' | 'feedbacks';

const PERMISSOES_RECURSOS = [
  { key: 'ia', nome: 'IA Coach e Assistente' },
  { key: 'voz', nome: 'Voz da IA e Áudio' },
  { key: 'ditado', nome: 'Ditado por Voz' },
  { key: 'sonhos', nome: 'Mural de Sonhos' },
  { key: 'cuidados', nome: 'Cuidados e Remédios' },
  { key: 'foco', nome: 'Foco e Música' },
  { key: 'arcade', nome: 'Arcade e XP' },
  { key: 'integracoes', nome: 'Agenda e IAs Externas' },
] as const;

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
  const [aba, setAba] = useState<Aba>('visao');
  const [avisoTela, setAvisoTela] = useState('');
  const [ocupado, setOcupado] = useState(false);

  const [novoNome, setNovoNome] = useState('');
  const [novoEmail, setNovoEmail] = useState('');
  const [novaPlat, setNovaPlat] = useState('android');

  const [editandoId, setEditandoId] = useState<string | null>(null);
  const [obsEdit, setObsEdit] = useState('');
  const [planoEdit, setPlanoEdit] = useState('teste');
  const [limVozEdit, setLimVozEdit] = useState('');
  const [limIAEdit, setLimIAEdit] = useState('');
  const [permsEdit, setPermsEdit] = useState<Record<string, boolean>>({});

  const [cfgVagas, setCfgVagas] = useState('5');
  const [cfgVoz, setCfgVoz] = useState('5');
  const [cfgIA, setCfgIA] = useState('40');
  const [cfgLink, setCfgLink] = useState('https://tempus-mu-three.vercel.app');
  const [cfgFeedback, setCfgFeedback] = useState(true);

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
      const r = await fetch('/api/admin', { headers: { Authorization: `Bearer ${token}` } });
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
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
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

  const abrirEdicao = (c: Convite) => {
    if (editandoId === c.id) {
      setEditandoId(null);
      return;
    }
    setEditandoId(c.id);
    setObsEdit(c.observacao || '');
    setPlanoEdit(c.plano || 'teste');
    setLimVozEdit(c.limite_voz_dia !== null && c.limite_voz_dia !== undefined ? String(c.limite_voz_dia) : '');
    setLimIAEdit(c.limite_ia_dia !== null && c.limite_ia_dia !== undefined ? String(c.limite_ia_dia) : '');
    const mapa: Record<string, boolean> = {
      beta: Boolean(c.flags?.beta),
      sem_ia: Boolean(c.flags?.sem_ia),
    };
    for (const p of PERMISSOES_RECURSOS) {
      mapa[p.key] = c.flags?.[p.key] !== false;
    }
    setPermsEdit(mapa);
  };

  if (carregandoAuth) return null;

  if (!session) {
    return (
      <div className="adm-root adm-login-wrap">
        <div className="adm-login-card">
          <img src="/logo-escuro.png" alt="Dito" style={{ height: 38 }} />
          <span className="adm-badge"><span className="adm-dot" /> Central de Controle</span>
          <h1 className="adm-title" style={{ fontSize: 22 }}>Painel Administrativo</h1>
          <p className="adm-sub">Área exclusiva do dono para gerenciar acessos, métricas, limites e notificações do Dito.</p>
          <button type="button" className="adm-btn primary" style={{ width: '100%' }} onClick={entrarGoogle}>
            Entrar com Google
          </button>
        </div>
      </div>
    );
  }

  if (erroAcesso) {
    return (
      <div className="adm-root adm-login-wrap">
        <div className="adm-login-card">
          <img src="/logo-escuro.png" alt="Dito" style={{ height: 34 }} />
          <div className="row" style={{ gap: 8 }}><Ic e="🔒" size={20} /><strong>Acesso restrito</strong></div>
          <p className="adm-sub">{erroAcesso}</p>
          <p className="adm-sub">Conta atual: {session.user.email}</p>
          <button type="button" className="adm-btn ghost" onClick={sair}>Sair desta conta</button>
        </div>
      </div>
    );
  }

  const pendentes = dados?.convites.filter((c) => c.status === 'pendente').length || 0;
  const aprovadosConvidados = dados?.convites.filter((c) => c.status === 'aprovado' && c.email !== 'agenciacanal7@gmail.com').length || 0;
  const limiteVagas = dados?.config?.limite_vagas ?? 5;
  const errosAbertos = dados?.erros.filter((e) => !e.resolvido).length || 0;
  const fbNovos = dados?.feedbacks.filter((f) => !f.lido).length || 0;
  const iaPausada = Boolean(dados?.config?.ia_pausada);
  const maxTela = Math.max(1, ...(dados?.uso?.telas || []).map((t) => t.acessos));
  const totalTarefasCriadas = Object.values(dados?.uso?.tarefasPorEmail || {}).reduce((acc, x) => acc + x.criadas, 0);
  const totalTarefasFeitas = Object.values(dados?.uso?.tarefasPorEmail || {}).reduce((acc, x) => acc + x.concluidas, 0);
  const totalMinutos = Object.values(dados?.uso?.usoPorEmail || {}).reduce((acc, x) => acc + x.minutos, 0);

  return (
    <div className="adm-root">
      <div className="adm-shell">
        <aside className="adm-side" aria-label="Menu do painel">
          <div className="adm-brand">
            <img src="/logo-escuro.png" alt="Dito" />
            <span className="adm-badge">
              <span className={`adm-dot ${iaPausada ? 'alerta' : ''}`} />
              {iaPausada ? 'IA em pausa' : 'Central de Controle'}
            </span>
          </div>

          <nav className="adm-nav">
            <button type="button" className={`adm-nav-btn ${aba === 'visao' ? 'on' : ''}`} onClick={() => setAba('visao')}>
              <Ic e="📊" size={16} /> Visão Geral
            </button>
            <button type="button" className={`adm-nav-btn ${aba === 'convites' ? 'on' : ''}`} onClick={() => setAba('convites')}>
              <Ic e="🗝️" size={16} /> Usuários e Acessos
              <span className="adm-nav-count">{dados?.convites.length || 0}</span>
            </button>
            <button type="button" className={`adm-nav-btn ${aba === 'notificacoes' ? 'on' : ''}`} onClick={() => setAba('notificacoes')}>
              <Ic e="🔔" size={16} /> Notificações
            </button>
            <button type="button" className={`adm-nav-btn ${aba === 'regras' ? 'on' : ''}`} onClick={() => setAba('regras')}>
              <Ic e="⚙️" size={16} /> Regras e Limites
            </button>
            <button type="button" className={`adm-nav-btn ${aba === 'aparelhos' ? 'on' : ''}`} onClick={() => setAba('aparelhos')}>
              <Ic e="🧭" size={16} /> Aparelhos
              <span className="adm-nav-count">{dados?.aparelhos.length || 0}</span>
            </button>
            <button type="button" className={`adm-nav-btn ${aba === 'feedbacks' ? 'on' : ''}`} onClick={() => setAba('feedbacks')}>
              <Ic e="💬" size={16} /> Opiniões e Erros
              {(fbNovos + errosAbertos) > 0 && <span className="adm-nav-count">{fbNovos + errosAbertos}</span>}
            </button>
          </nav>

          <div className="col" style={{ gap: 8 }}>
            <a href="/" className="adm-btn ghost" style={{ justifyContent: 'flex-start' }}>
              <Ic e="🚀" size={16} /> Voltar ao Dito
            </a>
            <button type="button" className="adm-btn ghost" style={{ justifyContent: 'flex-start' }} onClick={sair}>
              <Ic e="🚪" size={16} /> Sair do painel
            </button>
          </div>
        </aside>

        <main className="adm-main">
          <header className="adm-topbar">
            <div>
              <h1 className="adm-title">
                {aba === 'visao' && 'Visão Geral do Dito'}
                {aba === 'convites' && 'Usuários e Controle de Acessos'}
                {aba === 'notificacoes' && 'Central de Notificações'}
                {aba === 'regras' && 'Regras Gerais e Limites'}
                {aba === 'aparelhos' && 'Aparelhos e Contas Conectadas'}
                {aba === 'feedbacks' && 'Opiniões dos Testadores e Erros'}
              </h1>
              <span className="adm-sub">Logado como {session.user.email} · {dados?.uso?.chavesAtivas || 3} chave(s) Gemini ativa(s)</span>
            </div>

            <div className="adm-actions">
              <button type="button" className="adm-btn" onClick={copiarLink}>
                <Ic e="📎" size={15} /> Copiar link de convite
              </button>
              <button
                type="button"
                className={`adm-btn ${iaPausada ? 'danger' : ''}`}
                disabled={ocupado}
                onClick={async () => {
                  const ok = await postAdmin({ acao: 'salvar_config', ia_pausada: !iaPausada });
                  if (ok) setAvisoTela(!iaPausada ? 'IA pausada para todos os convidados.' : 'IA liberada novamente.');
                }}
              >
                <Ic e={iaPausada ? '🔒' : '⚡'} size={15} /> {iaPausada ? 'IA pausada (religar)' : 'Pausar IA'}
              </button>
              <button type="button" className="adm-btn ghost" onClick={() => carregarDados(session.access_token)} disabled={ocupado}>
                Atualizar
              </button>
            </div>
          </header>

          {avisoTela && <div className="adm-toast" role="status">{avisoTela}</div>}

          {aba === 'visao' && (
            <div className="col" style={{ gap: 18 }}>
              <section className="adm-hero" aria-label="Resumo geral do sistema">
                <div className="col" style={{ gap: 8 }}>
                  <span className="adm-badge">
                    <span className={`adm-dot ${iaPausada ? 'alerta' : ''}`} />
                    {iaPausada ? 'Modo de contenção: IA pausada' : 'Sistema operando normalmente'}
                  </span>
                  <h2 style={{ fontSize: 22, fontWeight: 800 }}>Saúde do Dito em tempo real</h2>
                  <p className="adm-sub">
                    {pendentes > 0 ? `${pendentes} pessoa(s) aguardando sua aprovação na fila.` : 'Nenhum convite pendente na fila agora.'}
                  </p>
                </div>

                <div className="adm-stat">
                  <span className="adm-stat-label">Convidados</span>
                  <strong className="adm-stat-val">{aprovadosConvidados} / {limiteVagas}</strong>
                  <div className="adm-bar-track"><div className="adm-bar-fill" style={{ width: `${Math.min(100, (aprovadosConvidados / Math.max(1, limiteVagas)) * 100)}%` }} /></div>
                </div>

                <div className="adm-stat">
                  <span className="adm-stat-label">Voz e IA hoje</span>
                  <strong className="adm-stat-val">{dados?.uso?.vozHojeTotal || 0} · {dados?.uso?.iaHojeTotal || 0}</strong>
                  <span className="adm-sub">voz / texto usados hoje</span>
                </div>

                <div className="adm-stat">
                  <span className="adm-stat-label">Tempo e tarefas</span>
                  <strong className="adm-stat-val">{totalMinutos} min</strong>
                  <span className="adm-sub">{totalTarefasCriadas} criadas · {totalTarefasFeitas} feitas</span>
                </div>
              </section>

              <div className="adm-grid-2">
                <section className="adm-card">
                  <div className="row" style={{ justifyContent: 'space-between' }}>
                    <h2 className="h2"><Ic e="📊" size={18} /> Ferramentas mais usadas</h2>
                    <span className="adm-sub">Sem ver dados privados</span>
                  </div>
                  {(dados?.uso?.telas || []).length === 0 && <p className="adm-sub">Ainda sem acessos registrados por tela.</p>}
                  {(dados?.uso?.telas || []).slice(0, 8).map((t) => (
                    <div key={t.tela} className="col" style={{ gap: 5 }}>
                      <div className="row" style={{ justifyContent: 'space-between', fontSize: 13 }}>
                        <strong style={{ textTransform: 'capitalize' }}>{t.tela}</strong>
                        <span className="adm-sub">{t.acessos} abertura(s)</span>
                      </div>
                      <div className="adm-bar-track">
                        <div className="adm-bar-fill" style={{ width: `${Math.round((t.acessos / maxTela) * 100)}%`, background: 'var(--adm-blue)' }} />
                      </div>
                    </div>
                  ))}
                </section>

                <section className="adm-card">
                  <h2 className="h2"><Ic e="🧭" size={18} /> Resumo rápido por área</h2>
                  <div className="adm-grid-2">
                    <div className="adm-box">
                      <span className="adm-sub">Aparelhos com aviso</span>
                      <strong style={{ fontSize: 22 }}>{dados?.aparelhos.length || 0}</strong>
                      <button type="button" className="adm-btn ghost" style={{ justifyContent: 'flex-start', padding: '4px 0', border: 0 }} onClick={() => setAba('aparelhos')}>Ver aparelhos ›</button>
                    </div>
                    <div className="adm-box">
                      <span className="adm-sub">Opiniões novas</span>
                      <strong style={{ fontSize: 22 }}>{fbNovos}</strong>
                      <button type="button" className="adm-btn ghost" style={{ justifyContent: 'flex-start', padding: '4px 0', border: 0 }} onClick={() => setAba('feedbacks')}>Ler opiniões ›</button>
                    </div>
                    <div className="adm-box">
                      <span className="adm-sub">Erros em aberto</span>
                      <strong style={{ fontSize: 22, color: errosAbertos > 0 ? '#F2A895' : undefined }}>{errosAbertos}</strong>
                      <button type="button" className="adm-btn ghost" style={{ justifyContent: 'flex-start', padding: '4px 0', border: 0 }} onClick={() => setAba('feedbacks')}>Ver erros ›</button>
                    </div>
                    <div className="adm-box">
                      <span className="adm-sub">Avisos enviados</span>
                      <strong style={{ fontSize: 22 }}>{dados?.avisos.length || 0}</strong>
                      <button type="button" className="adm-btn ghost" style={{ justifyContent: 'flex-start', padding: '4px 0', border: 0 }} onClick={() => setAba('notificacoes')}>Enviar aviso ›</button>
                    </div>
                  </div>
                </section>
              </div>
            </div>
          )}

          {aba === 'convites' && (
            <div className="col" style={{ gap: 16 }}>
              <form
                className="adm-card"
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
                    setAvisoTela('Convidado adicionado e aprovado.');
                  }
                }}
              >
                <h2 className="h2">Adicionar convidado direto</h2>
                <div className="adm-grid-4">
                  <input className="adm-input" placeholder="Nome da pessoa" value={novoNome} onChange={(e) => setNovoNome(e.target.value)} required />
                  <input className="adm-input" type="email" placeholder="E-mail Google" value={novoEmail} onChange={(e) => setNovoEmail(e.target.value)} required />
                  <select className="adm-input" value={novaPlat} onChange={(e) => setNovaPlat(e.target.value)}>
                    <option value="android">Android</option>
                    <option value="iphone">iPhone</option>
                    <option value="mac">Mac</option>
                    <option value="web">Navegador</option>
                  </select>
                  <button type="submit" className="adm-btn primary" disabled={ocupado}>Adicionar convidado</button>
                </div>
              </form>

              <div className="adm-grid-2">
                {(dados?.convites || []).map((c) => {
                  const editando = editandoId === c.id;
                  const em = c.email.toLowerCase();
                  const uUso = dados?.uso?.usoPorEmail?.[em];
                  const uTar = dados?.uso?.tarefasPorEmail?.[em];
                  const limVoz = c.limite_voz_dia ?? dados?.config?.limite_voz_dia ?? 5;
                  const limIA = c.limite_ia_dia ?? dados?.config?.limite_ia_dia ?? 40;
                  const bloqueados = PERMISSOES_RECURSOS.filter((p) => c.flags?.[p.key] === false).length;

                  return (
                    <div key={c.id} className="adm-card" style={editando ? { gridColumn: '1 / -1' } : undefined}>
                      <div className="row" style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
                        <div className="col" style={{ gap: 4 }}>
                          <div className="row" style={{ gap: 8 }}>
                            <strong style={{ fontSize: 16 }}>{c.nome || c.email}</strong>
                            <span className="adm-chip">{c.plataforma}</span>
                            <span className={`adm-chip ${c.status === 'aprovado' ? 'ok' : c.status === 'bloqueado' ? 'bad' : 'warn'}`}>
                              {c.status === 'aprovado' ? 'Aprovado' : c.status === 'bloqueado' ? 'Bloqueado' : 'Pendente'}
                            </span>
                            {bloqueados > 0 && <span className="adm-chip warn">{bloqueados} recurso(s) travado(s)</span>}
                          </div>
                          <span className="adm-sub">{c.email} · Plano {c.plano || 'teste'}</span>
                        </div>

                        <div className="adm-actions">
                          {c.status !== 'aprovado' && (
                            <button type="button" className="adm-btn" disabled={ocupado} onClick={() => postAdmin({ acao: 'status_convite', id: c.id, status: 'aprovado' })}>
                              Aprovar
                            </button>
                          )}
                          {c.status !== 'bloqueado' && c.email !== 'agenciacanal7@gmail.com' && (
                            <button type="button" className="adm-btn ghost" disabled={ocupado} onClick={() => postAdmin({ acao: 'status_convite', id: c.id, status: 'bloqueado' })}>
                              Bloquear
                            </button>
                          )}
                          <button type="button" className="adm-btn" onClick={() => abrirEdicao(c)}>
                            {editando ? 'Fechar controle' : 'Controlar acessos'}
                          </button>
                        </div>
                      </div>

                      <div className="adm-grid-4">
                        <div className="adm-box">
                          <span className="adm-sub">Tarefas</span>
                          <strong>{uTar?.criadas || 0} ({uTar?.concluidas || 0} feitas)</strong>
                        </div>
                        <div className="adm-box">
                          <span className="adm-sub">Aberturas / Tempo</span>
                          <strong>{uUso?.aberturas || 0}x · {uUso?.minutos || 0} min</strong>
                        </div>
                        <div className="adm-box">
                          <span className="adm-sub">Voz hoje</span>
                          <strong>{uUso?.vozHoje || 0} / {limVoz}</strong>
                        </div>
                        <div className="adm-box">
                          <span className="adm-sub">IA hoje</span>
                          <strong>{uUso?.iaHoje || 0} / {limIA}</strong>
                        </div>
                      </div>

                      <span className="adm-sub">
                        Último acesso: {formatarData(c.ultimo_acesso)}{c.ultimo_aparelho ? ` · ${c.ultimo_aparelho}` : ''}
                        {c.observacao ? ` · Nota: ${c.observacao}` : ''}
                      </span>

                      {editando && (
                        <div className="adm-box col" style={{ gap: 14, padding: 16 }}>
                          <strong style={{ fontSize: 14 }}>O que este usuário pode acessar no Dito</strong>
                          <div className="adm-perm-grid">
                            {PERMISSOES_RECURSOS.map((p) => {
                              const ativo = permsEdit[p.key] !== false;
                              return (
                                <label key={p.key} className={`adm-perm-item ${ativo ? 'ativo' : ''}`}>
                                  <input
                                    type="checkbox"
                                    checked={ativo}
                                    onChange={(e) => setPermsEdit({ ...permsEdit, [p.key]: e.target.checked })}
                                  />
                                  <span>{p.nome}</span>
                                </label>
                              );
                            })}
                          </div>

                          <div className="adm-grid-3">
                            <div className="col" style={{ gap: 4 }}>
                              <label className="adm-sub">Plano</label>
                              <select className="adm-input" value={planoEdit} onChange={(e) => setPlanoEdit(e.target.value)}>
                                <option value="teste">Teste (convidado)</option>
                                <option value="basico">Básico</option>
                                <option value="completo">Completo</option>
                              </select>
                            </div>
                            <div className="col" style={{ gap: 4 }}>
                              <label className="adm-sub">Limite de voz/dia</label>
                              <input className="adm-input" type="number" min={0} max={200} placeholder={String(dados?.config?.limite_voz_dia ?? 5)} value={limVozEdit} onChange={(e) => setLimVozEdit(e.target.value)} />
                            </div>
                            <div className="col" style={{ gap: 4 }}>
                              <label className="adm-sub">Limite de IA/dia</label>
                              <input className="adm-input" type="number" min={0} max={500} placeholder={String(dados?.config?.limite_ia_dia ?? 40)} value={limIAEdit} onChange={(e) => setLimIAEdit(e.target.value)} />
                            </div>
                          </div>

                          <input className="adm-input" placeholder="Observação interna" value={obsEdit} onChange={(e) => setObsEdit(e.target.value)} />

                          <div className="row" style={{ gap: 14 }}>
                            <label className="row" style={{ gap: 6, fontSize: 13 }}>
                              <input type="checkbox" checked={Boolean(permsEdit.beta)} onChange={(e) => setPermsEdit({ ...permsEdit, beta: e.target.checked })} />
                              Liberar recursos experimentais
                            </label>
                            <label className="row" style={{ gap: 6, fontSize: 13 }}>
                              <input type="checkbox" checked={Boolean(permsEdit.sem_ia)} onChange={(e) => setPermsEdit({ ...permsEdit, sem_ia: e.target.checked })} />
                              Pausar toda IA só para esta conta
                            </label>
                          </div>

                          <div className="adm-actions">
                            <button
                              type="button"
                              className="adm-btn"
                              disabled={ocupado}
                              onClick={async () => {
                                const ok = await postAdmin({
                                  acao: 'salvar_convite',
                                  id: c.id,
                                  observacao: obsEdit,
                                  plano: planoEdit,
                                  limite_voz_dia: limVozEdit === '' ? null : Number(limVozEdit),
                                  limite_ia_dia: limIAEdit === '' ? null : Number(limIAEdit),
                                  flags: permsEdit,
                                });
                                if (ok) {
                                  setEditandoId(null);
                                  setAvisoTela('Permissões e limites do usuário salvos.');
                                }
                              }}
                            >
                              Salvar permissões
                            </button>
                            {c.email !== 'agenciacanal7@gmail.com' && (
                              <button type="button" className="adm-btn danger" disabled={ocupado} onClick={() => postAdmin({ acao: 'apagar_convite', id: c.id })}>
                                Remover usuário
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
            <div className="adm-grid-2">
              <form
                className="adm-card"
                onSubmit={async (e) => {
                  e.preventDefault();
                  const res = await postAdmin({ acao: 'notificar', titulo: notifTitulo, mensagem: notifMsg, destino: notifDestino });
                  if (res) {
                    setNotifMsg('');
                    setAvisoTela(`Notificação enviada para ${res.enviados} de ${res.aparelhos} aparelho(s).`);
                  }
                }}
              >
                <h2 className="h2">Enviar notificação para o Dito</h2>
                <p className="adm-sub">Envia na hora para Android, navegador, iPhone (ntfy) e Mac, e mostra dentro do app ao abrir.</p>
                <div className="adm-grid-2">
                  <div className="col" style={{ gap: 4 }}>
                    <label className="adm-sub" htmlFor="notif-titulo">Título</label>
                    <input id="notif-titulo" className="adm-input" value={notifTitulo} onChange={(e) => setNotifTitulo(e.target.value)} maxLength={80} required />
                  </div>
                  <div className="col" style={{ gap: 4 }}>
                    <label className="adm-sub" htmlFor="notif-destino">Destino</label>
                    <select id="notif-destino" className="adm-input" value={notifDestino} onChange={(e) => setNotifDestino(e.target.value)}>
                      <option value="todos">Todos os aparelhos</option>
                      {(dados?.usuarios || []).map((u) => <option key={u.id} value={u.email}>{u.email}</option>)}
                    </select>
                  </div>
                </div>
                <textarea id="notif-msg" className="adm-input" rows={4} placeholder="Escreva a mensagem da notificação..." value={notifMsg} onChange={(e) => setNotifMsg(e.target.value)} maxLength={400} required />
                <div>
                  <button type="submit" className="adm-btn primary" disabled={ocupado}>Enviar notificação</button>
                </div>
              </form>

              <div className="adm-card">
                <h2 className="h2">Histórico de envios</h2>
                {(dados?.avisos || []).length === 0 && <p className="adm-sub">Nenhuma notificação enviada ainda.</p>}
                {(dados?.avisos || []).map((a) => (
                  <div key={a.id} className="adm-box">
                    <div className="row" style={{ justifyContent: 'space-between' }}>
                      <strong>{a.titulo}</strong>
                      <span className="adm-sub">{formatarData(a.created_at)}</span>
                    </div>
                    <span style={{ fontSize: 14 }}>{a.mensagem}</span>
                    <span className="adm-sub">Destino: {a.destino} · {a.aparelhos_enviados} aparelho(s)</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {aba === 'regras' && (
            <form
              className="adm-card"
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
                if (ok) setAvisoTela('Regras gerais atualizadas.');
              }}
            >
              <h2 className="h2">Limites padrão e convite</h2>
              <div className="adm-grid-3">
                <div className="col" style={{ gap: 4 }}>
                  <label className="adm-sub">Máximo de vagas</label>
                  <input className="adm-input" type="number" min={1} max={500} value={cfgVagas} onChange={(e) => setCfgVagas(e.target.value)} />
                </div>
                <div className="col" style={{ gap: 4 }}>
                  <label className="adm-sub">Voz de IA por dia</label>
                  <input className="adm-input" type="number" min={0} max={200} value={cfgVoz} onChange={(e) => setCfgVoz(e.target.value)} />
                </div>
                <div className="col" style={{ gap: 4 }}>
                  <label className="adm-sub">Pedidos de IA por dia</label>
                  <input className="adm-input" type="number" min={0} max={500} value={cfgIA} onChange={(e) => setCfgIA(e.target.value)} />
                </div>
              </div>
              <div className="col" style={{ gap: 4 }}>
                <label className="adm-sub">Link de convite</label>
                <input className="adm-input" value={cfgLink} onChange={(e) => setCfgLink(e.target.value)} />
              </div>
              <label className="row" style={{ gap: 8, fontSize: 14 }}>
                <input type="checkbox" checked={cfgFeedback} onChange={(e) => setCfgFeedback(e.target.checked)} />
                Mostrar botão "Enviar opinião" no menu do Dito
              </label>
              <div>
                <button type="submit" className="adm-btn primary" disabled={ocupado}>Salvar regras gerais</button>
              </div>
            </form>
          )}

          {aba === 'aparelhos' && (
            <div className="adm-grid-2">
              <div className="adm-card">
                <h2 className="h2">Aparelhos com notificação ligada</h2>
                {(dados?.aparelhos || []).length === 0 && <p className="adm-sub">Nenhum aparelho registrado ainda.</p>}
                {(dados?.aparelhos || []).map((a) => (
                  <div key={a.id} className="adm-box">
                    <div className="row" style={{ justifyContent: 'space-between' }}>
                      <strong>{a.email}</strong>
                      <span className="adm-chip">{a.tipo}</span>
                    </div>
                    <span className="adm-sub">Fuso {a.tz} · desde {formatarData(a.created_at)}</span>
                  </div>
                ))}
              </div>
              <div className="adm-card">
                <h2 className="h2">Contas Google registradas</h2>
                {(dados?.usuarios || []).map((u) => (
                  <div key={u.id} className="adm-box">
                    <strong>{u.email}</strong>
                    <span className="adm-sub">Último login: {formatarData(u.last_sign_in_at)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {aba === 'feedbacks' && (
            <div className="adm-grid-2">
              <div className="adm-card">
                <h2 className="h2">Opiniões enviadas</h2>
                {(dados?.feedbacks || []).length === 0 && <p className="adm-sub">Nenhuma opinião enviada ainda.</p>}
                {(dados?.feedbacks || []).map((fb) => (
                  <div key={fb.id} className="adm-box">
                    <div className="row" style={{ justifyContent: 'space-between' }}>
                      <strong>{fb.email}</strong>
                      <div className="row" style={{ gap: 6 }}>
                        <span className={`adm-chip ${fb.tipo === 'falha' ? 'bad' : fb.tipo === 'ideia' ? 'ok' : ''}`}>
                          {fb.tipo === 'ideia' ? 'Ideia nova' : fb.tipo === 'falha' ? 'Falha' : 'Melhoria'}
                        </span>
                        {fb.nota && <span className="adm-chip ok">Nota {fb.nota}/5</span>}
                        {!fb.lido && <span className="adm-chip warn">Novo</span>}
                      </div>
                    </div>
                    <span style={{ fontSize: 14 }}>{fb.mensagem}</span>
                    <div className="row" style={{ justifyContent: 'space-between' }}>
                      <span className="adm-sub">{formatarData(fb.created_at)}</span>
                      <button type="button" className="adm-btn ghost" disabled={ocupado} onClick={() => postAdmin({ acao: 'ler_feedback', id: fb.id, lido: !fb.lido })}>
                        {fb.lido ? 'Marcar não lido' : 'Marcar como lido'}
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              <div className="adm-card">
                <h2 className="h2">Erros registrados pelos aparelhos</h2>
                {(dados?.erros || []).length === 0 && <p className="adm-sub">Nenhum erro registrado até agora.</p>}
                {(dados?.erros || []).map((er) => (
                  <div key={er.id} className="adm-box">
                    <div className="row" style={{ justifyContent: 'space-between' }}>
                      <strong>{er.email || 'Sem e-mail'}</strong>
                      <span className={`adm-chip ${er.resolvido ? 'ok' : 'bad'}`}>{er.resolvido ? 'Resolvido' : 'Aberto'}</span>
                    </div>
                    <span style={{ fontSize: 14 }}>{er.mensagem}</span>
                    <div className="row" style={{ justifyContent: 'space-between' }}>
                      <span className="adm-sub">{er.aparelho} · {er.tela} · {formatarData(er.created_at)}</span>
                      <button type="button" className="adm-btn ghost" disabled={ocupado} onClick={() => postAdmin({ acao: 'resolver_erro', id: er.id, resolvido: !er.resolvido })}>
                        {er.resolvido ? 'Reabrir' : 'Resolver'}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
