import { useCallback, useEffect, useRef, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from '../supabase';
import { Ic } from '../components/Ic';
import {
  AdminAssinaturas,
  type AuditoriaAdminUI,
  type PlanoCatalogoUI,
  type PlanoEfetivoContaUI,
} from '../components/AdminAssinaturas';
import {
  classificarFatoresTotp,
  ehContaProprietario,
  formatarIndicadorChavesGemini,
  MENSAGEM_PAUSA_IA_GLOBAL_ATIVADA,
  MENSAGEM_PAUSA_IA_GLOBAL_LIBERADA,
  resolverAcaoErroAdmin,
  respostaEhAtual,
  type FatorTotpLista,
} from '../adminSeguranca';
import {
  MATRIZ_VERSOES_PLATAFORMAS,
  resumirCompatibilidadeVersoes,
} from '../versaoPlataformas';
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
type SolicitacaoPrivacidadeAdmin = {
  id: string;
  user_id: string;
  email: string;
  tipo: string;
  status: string;
  confirmacao_explicita: boolean;
  reautenticado_em: string | null;
  motivo_categoria: string | null;
  escopo: string[];
  etapas_estado: Record<string, string>;
  criado_em: string | null;
  atualizado_em: string | null;
  concluido_em: string | null;
};

type ConfigAdmin = {
  ia_pausada: boolean;
  limite_vagas: number;
  limite_voz_dia: number;
  limite_ia_dia: number;
  feedback_ativo: boolean;
  link_convite: string;
};

type DadosAdmin = {
  adminInfo?: {
    email: string;
    userId: string;
    mfaVerifiedAt?: string;
    mfaMaxAgeSeconds?: number;
    idleTimeoutSeconds?: number;
    emailConfigurado?: boolean;
    ehDono?: boolean;
  };
  adminsConvidados?: Array<{
    id: string;
    email: string;
    nome: string;
    created_at: string | null;
  }>;
  adminMembrosMigracaoPendente?: boolean;
  convites: Convite[];
  aparelhos: Aparelho[];
  regioesConexao?: Array<{
    cidade: string;
    estado: string;
    pais: string;
    aparelhos: number;
    contas: number;
    ultimoAcesso: string | null;
  }>;
  erros: ErroAparelho[];
  avisos: AvisoGlobal[];
  usuarios: UsuarioAuth[];
  config: ConfigAdmin;
  planos?: PlanoCatalogoUI[];
  assinaturasPorUserId?: Record<string, PlanoEfetivoContaUI>;
  auditoriaRecente?: AuditoriaAdminUI[];
  solicitacoesPrivacidade?: SolicitacaoPrivacidadeAdmin[];
  privacidadeMigracaoPendente?: boolean;
  uso: {
    vozHojeTotal: number;
    iaHojeTotal: number;
    chavesAtivas?: number | null;
    usoPorEmail: Record<string, { aberturas: number; minutos: number; vozHoje: number; iaHoje: number; vozTotal: number; iaTotal: number }>;
    tarefasPorEmail: Record<string, { criadas: number; concluidas: number }>;
    telas: Array<{ tela: string; acessos: number }>;
  };
  feedbacks: Feedback[];
};

type Aba = 'visao' | 'convites' | 'assinaturas' | 'notificacoes' | 'regras' | 'aparelhos' | 'feedbacks' | 'privacidade';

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

const COR_TELA: Record<string, string> = {
  agora: '#6E8FB0',
  hoje: '#6E8FB0',
  agenda: '#6E8FB0',
  tarefas: '#5E8C73',
  rotinas: '#5E8C73',
  habitos: '#5E8C73',
  visoes: '#5E8C73',
  gaveta: '#5E8C73',
  cuidados: '#8C7AA8',
  ia: '#8C7AA8',
  foco: '#C8664C',
  sonhos: '#C8664C',
  arcade: '#C99A3A',
  ajustes: '#9AA8A9',
};

function Anel({ pct, cor }: { pct: number; cor: string }) {
  const p = Math.max(0, Math.min(100, Math.round(pct)));
  const r = 23;
  const c = 2 * Math.PI * r;
  return (
    <div className="adm-anel" aria-hidden="true">
      <svg width="58" height="58" viewBox="0 0 58 58">
        <circle cx="29" cy="29" r={r} fill="none" stroke="rgba(245,244,239,0.1)" strokeWidth="5.5" />
        <circle cx="29" cy="29" r={r} fill="none" stroke={cor} strokeWidth="5.5" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c - (p / 100) * c} />
      </svg>
      <span>{p}%</span>
    </div>
  );
}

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
  const [offline, setOffline] = useState(() => (typeof navigator !== 'undefined' ? !navigator.onLine : false));
  const [dados, setDados] = useState<DadosAdmin | null>(null);
  const [erroAcesso, setErroAcesso] = useState('');
  const [sessaoExpirada, setSessaoExpirada] = useState(false);
  const [mfaEstado, setMfaEstado] = useState<'verificando' | 'ok' | 'precisa_codigo' | 'precisa_configurar'>('verificando');
  const [mfaFactorId, setMfaFactorId] = useState<string | null>(null);
  const [mfaQrSvg, setMfaQrSvg] = useState<string | null>(null);
  const [mfaSecret, setMfaSecret] = useState<string | null>(null);
  const [mfaCodigo, setMfaCodigo] = useState('');
  const [mfaErro, setMfaErro] = useState('');
  const [mfaOcupado, setMfaOcupado] = useState(false);
  const [fatoresAbandonados, setFatoresAbandonados] = useState<FatorTotpLista[]>([]);
  const [confirmarLimpezaAbandonados, setConfirmarLimpezaAbandonados] = useState(false);
  const [aba, setAba] = useState<Aba>('visao');
  const [avisoTela, setAvisoTela] = useState('');
  const [ocupado, setOcupado] = useState(false);

  const geracaoRef = useRef(0);
  const uidAtivoRef = useRef<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const [novoNome, setNovoNome] = useState('');
  const [novoEmail, setNovoEmail] = useState('');
  const [novaPlat, setNovaPlat] = useState('android');
  const [selecionadosEmail, setSelecionadosEmail] = useState<string[]>([]);
  const [previaEmailAberta, setPreviaEmailAberta] = useState(false);
  const [enviandoEmails, setEnviandoEmails] = useState(false);
  const [novoAdminNome, setNovoAdminNome] = useState('');
  const [novoAdminEmail, setNovoAdminEmail] = useState('');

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
  const [notifRequestId, setNotifRequestId] = useState<string | null>(null);

  const gerarRequestIdNotif = () => {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return `notif_${crypto.randomUUID()}`;
    }
    return `notif_${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
  };

  // M4: Limpa apenas estado sensível do painel admin e segredos temporários de MFA.
  // Nunca apaga dados pessoais do usuário, fila offline nem força signOut da sessão comum.
  const limparEstadoSensivelAdmin = useCallback((opcoes?: { manterErroAcesso?: boolean; manterMfaErro?: boolean }) => {
    abortRef.current?.abort();
    abortRef.current = null;
    geracaoRef.current += 1;
    setDados(null);
    setEditandoId(null);
    setObsEdit('');
    setLimVozEdit('');
    setLimIAEdit('');
    setPermsEdit({});
    setNotifMsg('');
    setNotifRequestId(null);
    setAvisoTela('');
    setMfaQrSvg(null);
    setMfaSecret(null);
    setMfaCodigo('');
    setMfaFactorId(null);
    setFatoresAbandonados([]);
    setConfirmarLimpezaAbandonados(false);
    if (!opcoes?.manterErroAcesso) setErroAcesso('');
    if (!opcoes?.manterMfaErro) setMfaErro('');
  }, []);

  useEffect(() => {
    const onOnline = () => setOffline(false);
    const onOffline = () => {
      setOffline(true);
      limparEstadoSensivelAdmin();
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      abortRef.current?.abort();
    };
  }, [limparEstadoSensivelAdmin]);

  useEffect(() => {
    const aplicarSessao = (s: Session | null) => {
      const novoUid = s?.user?.id || null;
      if (uidAtivoRef.current !== novoUid || !s) {
        uidAtivoRef.current = novoUid;
        limparEstadoSensivelAdmin();
        setSessaoExpirada(false);
        setMfaEstado('verificando');
      }
      setSession(s);
      setCarregandoAuth(false);
    };

    supabase.auth.getSession().then(({ data }) => {
      aplicarSessao(data.session);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => {
      aplicarSessao(s);
    });
    return () => sub.subscription.unsubscribe();
  }, [limparEstadoSensivelAdmin]);

  const verificarEstadoMfa = useCallback(
    async (uidEsperado: string, geracaoEsperada: number, forcarNovoCodigo = false): Promise<'ok' | 'precisa_codigo' | 'precisa_configurar' | 'descartado'> => {
      try {
        if (!forcarNovoCodigo) {
          const { data: aalData, error: aalErr } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
          if (!respostaEhAtual(geracaoEsperada, geracaoRef.current, uidEsperado, uidAtivoRef.current)) {
            return 'descartado';
          }
          if (!aalErr && aalData?.currentLevel === 'aal2') {
            setMfaEstado('ok');
            return 'ok';
          }
        }

        const { data: factors, error: listErr } = await supabase.auth.mfa.listFactors();
        if (!respostaEhAtual(geracaoEsperada, geracaoRef.current, uidEsperado, uidAtivoRef.current)) {
          return 'descartado';
        }
        if (listErr) {
          setMfaFactorId(null);
          setMfaErro('Não foi possível consultar os fatores 2FA da sua conta. Use a recuperação oficial no Supabase se o problema persistir.');
          setMfaEstado('precisa_configurar');
          return 'precisa_configurar';
        }

        const classificacao = classificarFatoresTotp((factors?.totp || []) as FatorTotpLista[]);
        if (classificacao.verificados.length > 0) {
          setMfaFactorId(classificacao.verificados[0].id);
          setFatoresAbandonados([]);
          setConfirmarLimpezaAbandonados(false);
          setMfaEstado('precisa_codigo');
          return 'precisa_codigo';
        }

        setMfaFactorId(null);
        setFatoresAbandonados(classificacao.naoVerificadosAbandonados);
        setMfaEstado('precisa_configurar');
        return 'precisa_configurar';
      } catch {
        if (!respostaEhAtual(geracaoEsperada, geracaoRef.current, uidEsperado, uidAtivoRef.current)) {
          return 'descartado';
        }
        setMfaFactorId(null);
        setMfaEstado('precisa_configurar');
        return 'precisa_configurar';
      }
    },
    []
  );

  const tratarErroRespostaAdmin = useCallback(
    async (status: number, body: { code?: string; erro?: string }, uidEsperado: string) => {
      const decisao = resolverAcaoErroAdmin(status, body.code, body.erro, typeof navigator !== 'undefined' ? !navigator.onLine : false);
      if (decisao.acao === 'limpar_offline') {
        setOffline(true);
        limparEstadoSensivelAdmin();
        return;
      }
      if (decisao.acao === 'limpar_e_reautenticar') {
        limparEstadoSensivelAdmin();
        setSessaoExpirada(true);
        setErroAcesso(decisao.mensagem);
        return;
      }
      if (decisao.acao === 'limpar_e_revalidar_mfa') {
        limparEstadoSensivelAdmin({ manterMfaErro: true });
        setMfaErro(decisao.mensagem);
        const novaGeracao = geracaoRef.current;
        await verificarEstadoMfa(uidEsperado, novaGeracao, true);
        return;
      }
      if (decisao.acao === 'limpar_e_bloquear') {
        limparEstadoSensivelAdmin({ manterErroAcesso: true });
        setErroAcesso(decisao.mensagem);
        return;
      }
      setAvisoTela(decisao.mensagem);
    },
    [limparEstadoSensivelAdmin, verificarEstadoMfa]
  );

  const carregarDados = useCallback(
    async (token: string, uidEsperado: string, geracaoEsperada: number, autoRefresh = false) => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        setOffline(true);
        limparEstadoSensivelAdmin();
        return;
      }
      abortRef.current?.abort();
      const ctrl = new AbortController();
      abortRef.current = ctrl;
      setErroAcesso('');
      setSessaoExpirada(false);
      try {
        const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
        if (autoRefresh) headers['X-Admin-Refresh'] = 'auto';
        const r = await fetch('/api/admin', { headers, signal: ctrl.signal });
        let j: Record<string, unknown> = {};
        try {
          j = await r.json();
        } catch {
          j = {};
        }
        if (!respostaEhAtual(geracaoEsperada, geracaoRef.current, uidEsperado, uidAtivoRef.current)) {
          return;
        }
        if (!r.ok) {
          await tratarErroRespostaAdmin(
            r.status,
            { code: typeof j.code === 'string' ? j.code : undefined, erro: typeof j.erro === 'string' ? j.erro : undefined },
            uidEsperado
          );
          return;
        }
        const payload = j as unknown as DadosAdmin;
        setMfaEstado('ok');
        setMfaErro('');
        setDados(payload);
        if (payload.config) {
          setCfgVagas(String(payload.config.limite_vagas ?? 5));
          setCfgVoz(String(payload.config.limite_voz_dia ?? 5));
          setCfgIA(String(payload.config.limite_ia_dia ?? 40));
          setCfgLink(String(payload.config.link_convite || 'https://tempus-mu-three.vercel.app'));
          setCfgFeedback(Boolean(payload.config.feedback_ativo));
        }
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError') return;
        if (!respostaEhAtual(geracaoEsperada, geracaoRef.current, uidEsperado, uidAtivoRef.current)) {
          return;
        }
        if (typeof navigator !== 'undefined' && !navigator.onLine) {
          setOffline(true);
          limparEstadoSensivelAdmin();
          return;
        }
        setErroAcesso('Não foi possível conectar ao servidor.');
      }
    },
    [limparEstadoSensivelAdmin, tratarErroRespostaAdmin]
  );

  useEffect(() => {
    if (!session?.access_token || !session?.user?.id || offline) return;
    const uidAtual = session.user.id;
    uidAtivoRef.current = uidAtual;
    const geracao = geracaoRef.current;
    let ativo = true;
    (async () => {
      const estado = await verificarEstadoMfa(uidAtual, geracao);
      if (!ativo || estado !== 'ok') return;
      await carregarDados(session.access_token, uidAtual, geracao, false);
    })();
    return () => {
      ativo = false;
    };
  }, [session?.access_token, session?.user?.id, offline, verificarEstadoMfa, carregarDados]);

  const iniciarConfiguracao2FA = async (confirmadoLimparAbandonados = false) => {
    if (!session?.user?.id) return;
    const uidAtual = session.user.id;
    const geracao = geracaoRef.current;
    setMfaOcupado(true);
    setMfaErro('');
    try {
      // M4: Lista fatores da própria conta pela API oficial antes de qualquer inscrição.
      const { data: factors, error: listErr } = await supabase.auth.mfa.listFactors();
      if (!respostaEhAtual(geracao, geracaoRef.current, uidAtual, uidAtivoRef.current)) return;
      if (listErr) {
        setMfaErro('Não foi possível verificar os fatores 2FA atuais. Alteração bloqueada por segurança; use a recuperação oficial no painel do Supabase.');
        return;
      }

      const classificacao = classificarFatoresTotp((factors?.totp || []) as FatorTotpLista[], mfaFactorId);

      // Nunca excluir fator verified nem sobrepor fator ativo.
      if (classificacao.verificados.length > 0) {
        setMfaFactorId(classificacao.verificados[0].id);
        setFatoresAbandonados([]);
        setConfirmarLimpezaAbandonados(false);
        setMfaEstado('precisa_codigo');
        setMfaErro('Já existe um fator 2FA verificado ativo nesta conta. Informe o código do autenticador.');
        return;
      }

      if (classificacao.naoVerificadosIndefinidos.length > 0) {
        setMfaErro('Foram encontrados fatores 2FA em estado não reconhecido. Alteração bloqueada por segurança; revise pelo painel oficial do Supabase.');
        return;
      }

      if (classificacao.fatorAtivoEmProgresso && mfaQrSvg) {
        return;
      }

      if (classificacao.naoVerificadosAbandonados.length > 0) {
        setFatoresAbandonados(classificacao.naoVerificadosAbandonados);
        if (!confirmadoLimparAbandonados) {
          setConfirmarLimpezaAbandonados(true);
          return;
        }
        for (const fatorAbandonado of classificacao.naoVerificadosAbandonados) {
          const { error: unenrollErr } = await supabase.auth.mfa.unenroll({ factorId: fatorAbandonado.id });
          if (!respostaEhAtual(geracao, geracaoRef.current, uidAtual, uidAtivoRef.current)) return;
          if (unenrollErr) {
            setMfaErro('Não foi possível limpar a tentativa 2FA anterior com segurança. Use a recuperação oficial no painel do Supabase.');
            return;
          }
        }
        setFatoresAbandonados([]);
        setConfirmarLimpezaAbandonados(false);
      }

      const { data, error } = await supabase.auth.mfa.enroll({
        factorType: 'totp',
        friendlyName: 'Dito Control Center',
      });
      if (!respostaEhAtual(geracao, geracaoRef.current, uidAtual, uidAtivoRef.current)) return;
      if (error || !data) {
        setMfaErro(error?.message || 'Não foi possível iniciar a configuração do 2FA.');
        return;
      }
      setMfaFactorId(data.id);
      setMfaQrSvg(data.totp.qr_code);
      setMfaSecret(data.totp.secret);
    } catch {
      if (respostaEhAtual(geracao, geracaoRef.current, uidAtual, uidAtivoRef.current)) {
        setMfaErro('Falha ao gerar o QR Code de 2FA.');
      }
    } finally {
      setMfaOcupado(false);
    }
  };

  const confirmarCodigo2FA = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session?.user?.id) return;
    const uidAtual = session.user.id;
    const geracao = geracaoRef.current;
    const codigoLimpo = mfaCodigo.replace(/\D/g, '').slice(0, 6);
    if (!mfaFactorId || codigoLimpo.length !== 6) {
      setMfaErro('Digite os 6 dígitos do aplicativo autenticador.');
      return;
    }
    setMfaOcupado(true);
    setMfaErro('');
    try {
      const { error } = await supabase.auth.mfa.challengeAndVerify({
        factorId: mfaFactorId,
        code: codigoLimpo,
      });
      if (!respostaEhAtual(geracao, geracaoRef.current, uidAtual, uidAtivoRef.current)) return;
      if (error) {
        setMfaErro('Código inválido ou expirado. Tente o próximo código do autenticador.');
        return;
      }
      setMfaCodigo('');
      setMfaQrSvg(null);
      setMfaSecret(null);
      setFatoresAbandonados([]);
      setConfirmarLimpezaAbandonados(false);
      const { data: sessaoAtual } = await supabase.auth.getSession();
      if (!respostaEhAtual(geracao, geracaoRef.current, uidAtual, uidAtivoRef.current)) return;
      if (sessaoAtual.session?.access_token && sessaoAtual.session.user?.id === uidAtual) {
        setSession(sessaoAtual.session);
        setMfaEstado('ok');
        await carregarDados(sessaoAtual.session.access_token, uidAtual, geracao, false);
      }
    } catch {
      if (respostaEhAtual(geracao, geracaoRef.current, uidAtual, uidAtivoRef.current)) {
        setMfaErro('Não foi possível validar o código 2FA agora.');
      }
    } finally {
      setMfaOcupado(false);
    }
  };

  const postAdmin = async (body: Record<string, unknown>) => {
    if (!session?.access_token || !session?.user?.id) return null;
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setOffline(true);
      limparEstadoSensivelAdmin();
      return null;
    }
    const uidAtual = session.user.id;
    const geracao = geracaoRef.current;
    setOcupado(true);
    setAvisoTela('');
    try {
      const r = await fetch('/api/admin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify(body),
      });
      let j: Record<string, unknown> = {};
      try {
        j = await r.json();
      } catch {
        j = {};
      }
      if (!respostaEhAtual(geracao, geracaoRef.current, uidAtual, uidAtivoRef.current)) {
        return null;
      }
      if (!r.ok) {
        await tratarErroRespostaAdmin(
          r.status,
          { code: typeof j.code === 'string' ? j.code : undefined, erro: typeof j.erro === 'string' ? j.erro : undefined },
          uidAtual
        );
        return null;
      }
      await carregarDados(session.access_token, uidAtual, geracao, false);
      return j;
    } catch {
      if (respostaEhAtual(geracao, geracaoRef.current, uidAtual, uidAtivoRef.current)) {
        if (typeof navigator !== 'undefined' && !navigator.onLine) {
          setOffline(true);
          limparEstadoSensivelAdmin();
        } else {
          setAvisoTela('Falha de rede ao enviar comando.');
        }
      }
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
    limparEstadoSensivelAdmin();
    setSessaoExpirada(false);
    await supabase.auth.signOut();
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

  if (offline) {
    return (
      <div className="adm-root adm-login-wrap">
        <div className="adm-login-card">
          <img src="/logo-escuro.png" alt="Dito" style={{ height: 34 }} />
          <div className="row" style={{ gap: 8 }}><Ic e="🔒" size={20} /><strong>Conexão obrigatória</strong></div>
          <p className="adm-sub">A Central de Controle não funciona offline. Os dados do painel foram limpos localmente por segurança. Conecte-se à internet para validar sua sessão com 2FA no servidor.</p>
        </div>
      </div>
    );
  }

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
          <div className="row" style={{ gap: 8 }}><Ic e="🔒" size={20} /><strong>{sessaoExpirada ? 'Sessão expirada' : 'Acesso restrito'}</strong></div>
          <p className="adm-sub">{erroAcesso}</p>
          <p className="adm-sub">Conta atual: {session.user.email}</p>
          <div className="row" style={{ gap: 8, width: '100%' }}>
            {sessaoExpirada && (
              <button type="button" className="adm-btn primary" style={{ flex: 1 }} onClick={entrarGoogle}>
                Entrar novamente
              </button>
            )}
            <a href="/" className="adm-btn ghost" style={{ flex: 1, justifyContent: 'center' }}>
              Voltar ao Dito
            </a>
            <button type="button" className="adm-btn ghost" onClick={sair}>Sair</button>
          </div>
        </div>
      </div>
    );
  }

  if (mfaEstado === 'verificando') {
    return (
      <div className="adm-root adm-login-wrap">
        <div className="adm-login-card">
          <img src="/logo-escuro.png" alt="Dito" style={{ height: 34 }} />
          <p className="adm-sub">Verificando autenticação em duas etapas (2FA)...</p>
        </div>
      </div>
    );
  }

  if (mfaEstado === 'precisa_codigo' || mfaEstado === 'precisa_configurar') {
    return (
      <div className="adm-root adm-login-wrap">
        <div className="adm-login-card">
          <img src="/logo-escuro.png" alt="Dito" style={{ height: 36 }} />
          <span className="adm-badge"><span className="adm-dot alerta" /> Proteção 2FA (AAL2)</span>
          <h1 className="adm-title" style={{ fontSize: 20 }}>
            {mfaEstado === 'precisa_codigo' ? 'Confirmar código 2FA' : 'Configurar 2FA do Administrador'}
          </h1>

          {mfaEstado === 'precisa_configurar' && !mfaQrSvg && (
            <>
              <p className="adm-sub">
                A Central de Controle exige verificação em duas etapas por aplicativo autenticador (Google Authenticator, Apple Senhas, 1Password ou Authy — gratuito).
              </p>
              {confirmarLimpezaAbandonados && fatoresAbandonados.length > 0 ? (
                <div className="adm-box col" style={{ gap: 8, width: '100%' }}>
                  <strong style={{ fontSize: 13 }}>
                    Encontrada(s) {fatoresAbandonados.length} tentativa(s) de configuração 2FA não concluída(s)
                  </strong>
                  <span className="adm-sub">
                    Nenhum fator 2FA verificado será removido. Deseja remover apenas a(s) tentativa(s) incompleta(s) para gerar um novo QR Code?
                  </span>
                  <div className="row" style={{ gap: 8 }}>
                    <button
                      type="button"
                      className="adm-btn primary"
                      style={{ flex: 1 }}
                      disabled={mfaOcupado}
                      onClick={() => iniciarConfiguracao2FA(true)}
                    >
                      {mfaOcupado ? 'Preparando...' : 'Confirmar e gerar novo QR Code'}
                    </button>
                    <button
                      type="button"
                      className="adm-btn ghost"
                      disabled={mfaOcupado}
                      onClick={() => setConfirmarLimpezaAbandonados(false)}
                    >
                      Cancelar
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  className="adm-btn primary"
                  style={{ width: '100%' }}
                  disabled={mfaOcupado}
                  onClick={() => iniciarConfiguracao2FA(false)}
                >
                  {mfaOcupado ? 'Gerando QR Code...' : 'Configurar 2FA agora (TOTP)'}
                </button>
              )}
            </>
          )}

          {mfaQrSvg && (
            <div className="col" style={{ gap: 10, alignItems: 'center', width: '100%' }}>
              <p className="adm-sub" style={{ textAlign: 'center' }}>
                Escaneie o QR Code no aplicativo autenticador e guarde a chave manual em local seguro para recuperação.
              </p>
              <div style={{ background: '#fff', padding: 12, borderRadius: 12 }}>
                <img src={mfaQrSvg} alt="QR Code 2FA" style={{ width: 176, height: 176, display: 'block' }} />
              </div>
              {mfaSecret && (
                <div className="adm-box" style={{ width: '100%', wordBreak: 'break-all' }}>
                  <span className="adm-sub">Chave manual (guarde offline para backup):</span>
                  <strong style={{ fontSize: 13 }}>{mfaSecret}</strong>
                </div>
              )}
            </div>
          )}

          {(mfaEstado === 'precisa_codigo' || mfaQrSvg) && (
            <form className="col" style={{ gap: 10, width: '100%' }} onSubmit={confirmarCodigo2FA}>
              <input
                className="adm-input"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                placeholder="Código de 6 dígitos"
                value={mfaCodigo}
                onChange={(e) => setMfaCodigo(e.target.value.replace(/\D/g, '').slice(0, 6))}
                required
              />
              <button type="submit" className="adm-btn primary" style={{ width: '100%' }} disabled={mfaOcupado}>
                {mfaOcupado ? 'Validando...' : 'Validar código e entrar'}
              </button>
            </form>
          )}

          {mfaErro && <p className="adm-sub" style={{ color: '#e57373' }}>{mfaErro}</p>}

          <p className="adm-sub" style={{ fontSize: 12 }}>
            Recuperação segura: caso perca o celular autenticador, remova o fator TOTP no painel oficial do Supabase (Authentication › Users › MFA Factors) e cadastre um novo aparelho.
          </p>
          <div className="row" style={{ gap: 8, width: '100%' }}>
            <a href="/" className="adm-btn ghost" style={{ flex: 1, justifyContent: 'center' }}>Voltar ao Dito</a>
            <button type="button" className="adm-btn ghost" onClick={sair}>Sair desta conta</button>
          </div>
        </div>
      </div>
    );
  }

  const ownerInfo = {
    email: dados?.adminInfo?.email || session.user.email || null,
    userId: dados?.adminInfo?.userId || session.user.id || null,
  };
  const pendentes = dados?.convites.filter((c) => c.status === 'pendente').length || 0;
  const aprovadosConvidados = dados?.convites.filter((c) => c.status === 'aprovado' && !ehContaProprietario(c, ownerInfo)).length || 0;
  const limiteVagas = dados?.config?.limite_vagas ?? 5;
  const errosAbertos = dados?.erros.filter((e) => !e.resolvido).length || 0;
  const fbNovos = dados?.feedbacks.filter((f) => !f.lido).length || 0;
  const privAbertas = (dados?.solicitacoesPrivacidade || []).filter((s) => s.status === 'pendente' || s.status === 'em_analise' || s.status === 'em_execucao').length;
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
            <button type="button" className={`adm-nav-btn ${aba === 'assinaturas' ? 'on' : ''}`} onClick={() => setAba('assinaturas')}>
              <Ic e="🎟️" size={16} /> Assinaturas e Planos
              <span className="adm-nav-count">{dados?.planos?.length || 5}</span>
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
            <button type="button" className={`adm-nav-btn ${aba === 'privacidade' ? 'on' : ''}`} onClick={() => setAba('privacidade')}>
              <Ic e="🔒" size={16} /> Privacidade (LGPD)
              {privAbertas > 0 && <span className="adm-nav-count">{privAbertas}</span>}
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
                {aba === 'assinaturas' && 'Assinaturas, Cortesias e Limites'}
                {aba === 'notificacoes' && 'Central de Notificações'}
                {aba === 'regras' && 'Regras Gerais e Limites'}
                {aba === 'aparelhos' && 'Aparelhos e Contas Conectadas'}
                {aba === 'feedbacks' && 'Opiniões dos Testadores e Erros'}
                {aba === 'privacidade' && 'Solicitações de Privacidade (LGPD)'}
              </h1>
              <span className="adm-sub">Logado como {dados?.adminInfo?.email || session.user.email} · {formatarIndicadorChavesGemini(dados?.uso?.chavesAtivas, 'completo')}</span>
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
                  if (ok) setAvisoTela(!iaPausada ? MENSAGEM_PAUSA_IA_GLOBAL_ATIVADA : MENSAGEM_PAUSA_IA_GLOBAL_LIBERADA);
                }}
              >
                <Ic e={iaPausada ? '🔒' : '⚡'} size={15} /> {iaPausada ? 'IA pausada (religar)' : 'Pausar IA'}
              </button>
              <button type="button" className="adm-btn ghost" onClick={() => carregarDados(session.access_token, session.user.id, geracaoRef.current, false)} disabled={ocupado}>
                Atualizar
              </button>
            </div>
          </header>

          {avisoTela && <div className="adm-toast" role="status">{avisoTela}</div>}

          {aba === 'visao' && (() => {
            const capVoz = Math.max(1, (dados?.config?.limite_voz_dia ?? 5) * Math.max(1, aprovadosConvidados));
            const capIA = Math.max(1, (dados?.config?.limite_ia_dia ?? 40) * Math.max(1, aprovadosConvidados));
            const pctVagas = (aprovadosConvidados / Math.max(1, limiteVagas)) * 100;
            const pctVoz = ((dados?.uso?.vozHojeTotal || 0) / capVoz) * 100;
            const pctIA = ((dados?.uso?.iaHojeTotal || 0) / capIA) * 100;
            const pctTarefas = totalTarefasCriadas > 0 ? (totalTarefasFeitas / totalTarefasCriadas) * 100 : 0;
            const totalAcessosTelas = Math.max(1, (dados?.uso?.telas || []).reduce((acc, t) => acc + t.acessos, 0));
            const ultFb = dados?.feedbacks?.[0];
            const ultAviso = dados?.avisos?.[0];

            return (
              <div className="col" style={{ gap: 18 }}>
                <div className="adm-kpi-grid">
                  <div className="adm-kpi" style={{ ['--kpi-cor' as string]: '#5E8C73' }}>
                    <div className="adm-kpi-info">
                      <span className="adm-stat-label">Vagas ocupadas</span>
                      <strong className="adm-kpi-num">{aprovadosConvidados} / {limiteVagas}</strong>
                      <span className="adm-sub">{pendentes > 0 ? `${pendentes} na fila` : 'Fila em dia'}</span>
                    </div>
                    <Anel pct={pctVagas} cor="#5E8C73" />
                  </div>

                  <div className="adm-kpi" style={{ ['--kpi-cor' as string]: '#8C7AA8' }}>
                    <div className="adm-kpi-info">
                      <span className="adm-stat-label">Voz IA hoje</span>
                      <strong className="adm-kpi-num">{dados?.uso?.vozHojeTotal || 0}</strong>
                      <span className="adm-sub">de {capVoz} previstos/dia</span>
                    </div>
                    <Anel pct={pctVoz} cor="#8C7AA8" />
                  </div>

                  <div className="adm-kpi" style={{ ['--kpi-cor' as string]: '#6E8FB0' }}>
                    <div className="adm-kpi-info">
                      <span className="adm-stat-label">Pedidos IA hoje</span>
                      <strong className="adm-kpi-num">{dados?.uso?.iaHojeTotal || 0}</strong>
                      <span className="adm-sub">{totalMinutos} min no app</span>
                    </div>
                    <Anel pct={pctIA} cor="#6E8FB0" />
                  </div>

                  <div className="adm-kpi" style={{ ['--kpi-cor' as string]: '#C99A3A' }}>
                    <div className="adm-kpi-info">
                      <span className="adm-stat-label">Tarefas feitas</span>
                      <strong className="adm-kpi-num">{totalTarefasFeitas} / {totalTarefasCriadas}</strong>
                      <span className="adm-sub">Ritmo dos usuários</span>
                    </div>
                    <Anel pct={pctTarefas} cor="#C99A3A" />
                  </div>
                </div>

                <div className="adm-bento">
                  <section className="adm-card">
                    <div className="row" style={{ justifyContent: 'space-between' }}>
                      <div className="row" style={{ gap: 8 }}>
                        <Ic e="📊" size={18} />
                        <h2 className="h2">Engajamento por ferramenta</h2>
                      </div>
                      <span className="adm-chip">Sem dados privados</span>
                    </div>
                    {(dados?.uso?.telas || []).length === 0 && (
                      <div className="adm-box">
                        <span className="adm-sub">Assim que você ou os convidados navegarem pelo Dito, o mapa de uso aparece aqui.</span>
                      </div>
                    )}
                    {(dados?.uso?.telas || []).slice(0, 8).map((t) => {
                      const cor = COR_TELA[t.tela] || '#6E8FB0';
                      const share = Math.round((t.acessos / totalAcessosTelas) * 100);
                      return (
                        <div key={t.tela} className="col" style={{ gap: 5 }}>
                          <div className="row" style={{ justifyContent: 'space-between', fontSize: 13 }}>
                            <div className="row" style={{ gap: 8 }}>
                              <span style={{ width: 8, height: 8, borderRadius: 99, background: cor, display: 'inline-block' }} />
                              <strong style={{ textTransform: 'capitalize' }}>{t.tela}</strong>
                            </div>
                            <span className="adm-sub">{t.acessos} abertura(s) · {share}%</span>
                          </div>
                          <div className="adm-bar-track">
                            <div className="adm-bar-fill" style={{ width: `${Math.round((t.acessos / maxTela) * 100)}%`, background: cor }} />
                          </div>
                        </div>
                      );
                    })}
                  </section>

                  <section className="adm-card">
                    <div className="row" style={{ justifyContent: 'space-between' }}>
                      <div className="row" style={{ gap: 8 }}>
                        <Ic e="⚡" size={18} />
                        <h2 className="h2">Pulso dos motores</h2>
                      </div>
                      <span className={`adm-chip ${iaPausada ? 'bad' : 'ok'}`}>{iaPausada ? 'Contenção' : 'Online'}</span>
                    </div>

                    <div className="adm-motor-grid">
                      <button type="button" className="adm-motor" onClick={() => setAba('regras')}>
                        <div className="row" style={{ justifyContent: 'space-between', width: '100%' }}>
                          <Ic e="✨" size={16} />
                          <span className={`adm-dot ${iaPausada ? 'alerta' : ''}`} />
                        </div>
                        <strong>IA Coach</strong>
                        <span className="adm-sub">{iaPausada ? 'Pausada agora' : `Ativa (${dados?.config?.limite_ia_dia ?? 40}/dia)`}</span>
                      </button>

                      <button type="button" className="adm-motor" onClick={() => setAba('regras')}>
                        <div className="row" style={{ justifyContent: 'space-between', width: '100%' }}>
                          <Ic e="🔊" size={16} />
                          <span className="adm-dot" />
                        </div>
                        <strong>Voz Natural</strong>
                        <span className="adm-sub">{formatarIndicadorChavesGemini(dados?.uso?.chavesAtivas, 'curto')} · {dados?.config?.limite_voz_dia ?? 5}/dia</span>
                      </button>

                      <button type="button" className="adm-motor" onClick={() => setAba('aparelhos')}>
                        <div className="row" style={{ justifyContent: 'space-between', width: '100%' }}>
                          <Ic e="🔔" size={16} />
                          <span className="adm-dot" />
                        </div>
                        <strong>Notificações</strong>
                        <span className="adm-sub">{dados?.aparelhos.length || 0} aparelho(s) ligado(s)</span>
                      </button>

                      <button type="button" className="adm-motor" onClick={() => setAba('convites')}>
                        <div className="row" style={{ justifyContent: 'space-between', width: '100%' }}>
                          <Ic e="🗝️" size={16} />
                          <span className={`adm-dot ${pendentes > 0 ? 'alerta' : ''}`} />
                        </div>
                        <strong>Convites</strong>
                        <span className="adm-sub">{pendentes > 0 ? `${pendentes} aguardando` : 'Nenhum pendente'}</span>
                      </button>
                    </div>
                  </section>
                </div>

                <div className="adm-grid-3">
                  <div className="adm-card">
                    <div className="row" style={{ justifyContent: 'space-between' }}>
                      <strong style={{ fontSize: 15 }}><Ic e="💬" size={16} /> Último feedback</strong>
                      {fbNovos > 0 && <span className="adm-chip warn">{fbNovos} novo(s)</span>}
                    </div>
                    {ultFb ? (
                      <div className="adm-box">
                        <span className="adm-sub">{ultFb.email}{ultFb.nota ? ` · Nota ${ultFb.nota}/5` : ''}</span>
                        <span style={{ fontSize: 13 }}>{ultFb.mensagem.slice(0, 110)}{ultFb.mensagem.length > 110 ? '…' : ''}</span>
                      </div>
                    ) : (
                      <span className="adm-sub">Nenhum feedback enviado ainda.</span>
                    )}
                    <button type="button" className="adm-btn ghost" style={{ justifyContent: 'flex-start', padding: '4px 0', border: 0 }} onClick={() => setAba('feedbacks')}>
                      Abrir opiniões ›
                    </button>
                  </div>

                  <div className="adm-card">
                    <div className="row" style={{ justifyContent: 'space-between' }}>
                      <strong style={{ fontSize: 15 }}><Ic e="🔔" size={16} /> Último aviso enviado</strong>
                      <span className="adm-chip">{dados?.avisos.length || 0} total</span>
                    </div>
                    {ultAviso ? (
                      <div className="adm-box">
                        <span className="adm-sub">{ultAviso.titulo} · {ultAviso.aparelhos_enviados} aparelho(s)</span>
                        <span style={{ fontSize: 13 }}>{ultAviso.mensagem.slice(0, 110)}{ultAviso.mensagem.length > 110 ? '…' : ''}</span>
                      </div>
                    ) : (
                      <span className="adm-sub">Nenhuma notificação enviada pelo painel ainda.</span>
                    )}
                    <button type="button" className="adm-btn ghost" style={{ justifyContent: 'flex-start', padding: '4px 0', border: 0 }} onClick={() => setAba('notificacoes')}>
                      Enviar notificação ›
                    </button>
                  </div>

                  <div className="adm-card">
                    <div className="row" style={{ justifyContent: 'space-between' }}>
                      <strong style={{ fontSize: 15 }}><Ic e="🆘" size={16} /> Risco de travamento</strong>
                      {(() => {
                        const abertos = (dados?.erros || []).filter((e) => !e.resolvido);
                        const travas = abertos.filter((e) => e.tela?.startsWith('desempenho:')).length;
                        const falhas = abertos.length - travas;
                        const nivel = abertos.length >= 5 || falhas >= 2 ? 'Alto' : abertos.length > 0 ? 'Atenção' : 'Baixo';
                        const cls = nivel === 'Alto' ? 'bad' : nivel === 'Atenção' ? 'warn' : 'ok';
                        return <span className={`adm-chip ${cls}`}>Risco {nivel}</span>;
                      })()}
                    </div>
                    <div className="adm-box">
                      {(() => {
                        const abertos = (dados?.erros || []).filter((e) => !e.resolvido);
                        const travas = abertos.filter((e) => e.tela?.startsWith('desempenho:')).length;
                        const falhas = abertos.length - travas;
                        return (
                          <span style={{ fontSize: 13 }}>
                            {abertos.length === 0
                              ? 'Web, Mac e Mobile estáveis. Nenhuma travadinha ou falha registrada.'
                              : `${travas} travadinha(s) e ${falhas} erro(s) registrado(s) nos aparelhos.`}
                          </span>
                        );
                      })()}
                    </div>
                    <button type="button" className="adm-btn ghost" style={{ justifyContent: 'flex-start', padding: '4px 0', border: 0 }} onClick={() => setAba('feedbacks')}>
                      Ver detalhes ›
                    </button>
                  </div>
                </div>

                {(() => {
                  const resumoCompat = resumirCompatibilidadeVersoes(dados?.convites || []);
                  return (
                    <section className="adm-card" aria-label="Versões e compatibilidade das plataformas">
                      <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                        <div className="row" style={{ gap: 8 }}>
                          <Ic e="🧭" size={18} />
                          <h2 className="h2">Versões e compatibilidade</h2>
                        </div>
                        <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                          <span className="adm-chip ok">{resumoCompat.atualizadas} compatível(is)</span>
                          {resumoCompat.legadas > 0 && <span className="adm-chip warn">{resumoCompat.legadas} em versão anterior</span>}
                          {resumoCompat.semVersao > 0 && <span className="adm-chip">{resumoCompat.semVersao} sem versão reportada</span>}
                        </div>
                      </div>
                      <div className="adm-grid-4">
                        {MATRIZ_VERSOES_PLATAFORMAS.map((plat) => (
                          <div key={plat.id} className="adm-box">
                            <div className="row" style={{ justifyContent: 'space-between', gap: 6 }}>
                              <strong style={{ fontSize: 14 }}>{plat.nome}</strong>
                              <span className={`adm-chip ${plat.status === 'pronto' ? 'ok' : 'warn'}`}>
                                {plat.status === 'pronto' ? 'Pronto' : 'Transição'}
                              </span>
                            </div>
                            <strong style={{ fontSize: 13 }}>{plat.versaoReferencia}</strong>
                            <span className="adm-sub">Mínima: {plat.versaoMinimaCompativel}</span>
                            <span className="adm-sub">{plat.resumo}</span>
                          </div>
                        ))}
                      </div>
                    </section>
                  );
                })()}
              </div>
            );
          })()}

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

              <div className="adm-card" style={{ gap: 10 }}>
                <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                  <div className="col" style={{ gap: 2 }}>
                    <strong style={{ fontSize: 15 }}>E-mail de aprovação (com logo do Dito)</strong>
                    <span className="adm-sub">
                      {dados?.adminInfo?.emailConfigurado
                        ? 'Envio ativo: também dispara automaticamente quando você aprovar um convite.'
                        : 'Falta ativar a chave gratuita do Brevo na Vercel para enviar e-mails de verdade.'}
                    </span>
                  </div>
                  <div className="adm-actions">
                    <button type="button" className="adm-btn ghost" onClick={() => setPreviaEmailAberta(true)}>
                      Ver modelo
                    </button>
                    <button
                      type="button"
                      className="adm-btn ghost"
                      onClick={() => {
                        const todos = (dados?.convites || []).filter((x) => x.status === 'aprovado').map((x) => x.id);
                        setSelecionadosEmail(todos);
                      }}
                    >
                      Selecionar aprovados
                    </button>
                    {selecionadosEmail.length > 0 && (
                      <button type="button" className="adm-btn ghost" onClick={() => setSelecionadosEmail([])}>
                        Limpar
                      </button>
                    )}
                    <button
                      type="button"
                      className="adm-btn primary"
                      disabled={enviandoEmails || selecionadosEmail.length === 0 || !session?.access_token}
                      onClick={async () => {
                        if (!session?.access_token) return;
                        setEnviandoEmails(true);
                        setAvisoTela('');
                        try {
                          const r = await fetch('/api/admin', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
                            body: JSON.stringify({ acao: 'enviar_email_aprovacao', ids: selecionadosEmail }),
                          });
                          const j = await r.json().catch(() => ({}));
                          if (j?.naoConfigurado) {
                            setAvisoTela('Configure a chave gratuita BREVO_API_KEY na Vercel para ativar o envio.');
                          } else if (r.ok && j?.ok) {
                            const extraErro = j.detalheErro ? ` Motivo: ${String(j.detalheErro)}` : '';
                            setAvisoTela(`${j.enviados || 0} e-mail(s) de aprovação enviado(s)${j.falhas ? ` (${j.falhas} falha).${extraErro}` : '.'}`);
                            setSelecionadosEmail([]);
                          } else {
                            setAvisoTela(String(j?.erro || 'Não foi possível enviar os e-mails agora.'));
                          }
                        } catch {
                          setAvisoTela('Sem conexão para enviar os e-mails agora.');
                        } finally {
                          setEnviandoEmails(false);
                        }
                      }}
                    >
                      {enviandoEmails ? 'Enviando…' : `Enviar e-mail (${selecionadosEmail.length})`}
                    </button>
                  </div>
                </div>
              </div>

              {previaEmailAberta && (
                <div
                  role="dialog"
                  aria-label="Prévia do e-mail de aprovação"
                  onClick={() => setPreviaEmailAberta(false)}
                  style={{ position: 'fixed', inset: 0, zIndex: 950, background: 'rgba(0,0,0,0.55)', display: 'grid', placeItems: 'center', padding: 16 }}
                >
                  <div
                    onClick={(e) => e.stopPropagation()}
                    style={{ width: '100%', maxWidth: 480, background: '#FFFFFF', color: '#1F2B26', borderRadius: 22, overflow: 'hidden', border: '1px solid #E6E0D3', boxShadow: '0 18px 48px rgba(0,0,0,0.28)' }}
                  >
                    <div style={{ padding: '20px 24px 16px', background: '#FBF9F4', borderBottom: '1px solid #EFEAE0', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <div>
                        <img src="/logo-claro.png" alt="Dito" style={{ height: 30, width: 'auto', display: 'block' }} />
                        <div style={{ fontSize: 12, color: '#5D6B64', marginTop: 4 }}>Pensou. Falou. Feito.</div>
                      </div>
                      <button type="button" className="adm-btn ghost" style={{ color: '#1F2B26' }} onClick={() => setPreviaEmailAberta(false)}>Fechar</button>
                    </div>
                    <div style={{ padding: '22px 24px' }}>
                      <span style={{ display: 'inline-block', padding: '4px 10px', borderRadius: 999, background: '#E8F1EC', color: '#3E644B', fontSize: 12, fontWeight: 700 }}>Acesso aprovado</span>
                      <h3 style={{ margin: '12px 0 8px', fontSize: 20, color: '#1F2B26' }}>Olá, Nome da pessoa!</h3>
                      <p style={{ margin: '0 0 16px', fontSize: 14, lineHeight: 1.55, color: '#3D4A44' }}>
                        Boa notícia: sua conta no <strong>Dito</strong> acabou de ser aprovada. Agora você já pode entrar e organizar seu dia com leveza — uma coisa de cada vez.
                      </p>
                      <span style={{ display: 'inline-block', padding: '11px 20px', borderRadius: 12, background: '#4F7A5E', color: '#FFFFFF', fontWeight: 700, fontSize: 14 }}>Abrir o Dito</span>
                      <div style={{ marginTop: 16, padding: '10px 12px', borderRadius: 12, background: '#F6F3EC', fontSize: 12, color: '#516058', lineHeight: 1.45 }}>
                        <strong>Dica rápida no iPhone:</strong> abra o link no Safari, toque em <strong>Compartilhar</strong> e depois em <strong>Adicionar à Tela de Início</strong>.
                      </div>
                    </div>
                  </div>
                </div>
              )}

              <div className="adm-grid-2">
                {(dados?.convites || []).map((c) => {
                  const editando = editandoId === c.id;
                  const em = c.email.toLowerCase();
                  const uUso = dados?.uso?.usoPorEmail?.[em];
                  const uTar = dados?.uso?.tarefasPorEmail?.[em];
                  const limVoz = c.limite_voz_dia ?? dados?.config?.limite_voz_dia ?? 5;
                  const limIA = c.limite_ia_dia ?? dados?.config?.limite_ia_dia ?? 40;
                  const bloqueados = PERMISSOES_RECURSOS.filter((p) => c.flags?.[p.key] === false).length;
                  const marcado = selecionadosEmail.includes(c.id);

                  return (
                    <div key={c.id} className="adm-card" style={editando ? { gridColumn: '1 / -1' } : undefined}>
                      <div className="row" style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
                        <div className="col" style={{ gap: 4 }}>
                          <div className="row" style={{ gap: 8, alignItems: 'center' }}>
                            {c.status === 'aprovado' && (
                              <input
                                type="checkbox"
                                checked={marcado}
                                aria-label={`Selecionar ${c.email} para envio de e-mail`}
                                onChange={(e) => {
                                  if (e.target.checked) setSelecionadosEmail((prev) => Array.from(new Set([...prev, c.id])));
                                  else setSelecionadosEmail((prev) => prev.filter((id) => id !== c.id));
                                }}
                              />
                            )}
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
                            <button
                              type="button"
                              className="adm-btn"
                              disabled={ocupado}
                              onClick={async () => {
                                const res = await postAdmin({ acao: 'status_convite', id: c.id, status: 'aprovado' });
                                if (res) {
                                  const rEmail = res as { emailEnviado?: boolean; emailNaoConfigurado?: boolean };
                                  setAvisoTela(
                                    rEmail?.emailEnviado
                                      ? 'Aprovado e e-mail de boas-vindas enviado!'
                                      : rEmail?.emailNaoConfigurado
                                        ? 'Aprovado! (Ative o Brevo para enviar e-mail automático.)'
                                        : 'Convite aprovado.'
                                  );
                                }
                              }}
                            >
                              Aprovar
                            </button>
                          )}
                          {c.status !== 'bloqueado' && !ehContaProprietario(c, ownerInfo) && (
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
                            {!ehContaProprietario(c, ownerInfo) && (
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
                  const reqId = notifRequestId || gerarRequestIdNotif();
                  if (!notifRequestId) setNotifRequestId(reqId);
                  const res = await postAdmin({
                    acao: 'notificar',
                    titulo: notifTitulo,
                    mensagem: notifMsg,
                    destino: notifDestino,
                    request_id: reqId,
                  });
                  if (res?.ok) {
                    setNotifMsg('');
                    setNotifRequestId(null);
                    setAvisoTela(
                      res.idempotente
                        ? `Envio já registrado anteriormente (${res.enviados} de ${res.aparelhos} aparelho(s)); nenhum reenvio duplicado foi disparado.`
                        : `Notificação enviada para ${res.enviados} de ${res.aparelhos} aparelho(s).`
                    );
                  }
                }}
              >
                <h2 className="h2">Enviar notificação para o Dito</h2>
                <p className="adm-sub">Envia na hora para Android, navegador, iPhone (ntfy) e Mac, e mostra dentro do app ao abrir.</p>
                <div className="adm-grid-2">
                  <div className="col" style={{ gap: 4 }}>
                    <label className="adm-sub" htmlFor="notif-titulo">Título</label>
                    <input id="notif-titulo" className="adm-input" value={notifTitulo} onChange={(e) => { setNotifTitulo(e.target.value); setNotifRequestId(null); }} maxLength={80} required />
                  </div>
                  <div className="col" style={{ gap: 4 }}>
                    <label className="adm-sub" htmlFor="notif-destino">Destino</label>
                    <select id="notif-destino" className="adm-input" value={notifDestino} onChange={(e) => { setNotifDestino(e.target.value); setNotifRequestId(null); }}>
                      <option value="todos">Todos os aparelhos</option>
                      {(dados?.usuarios || []).map((u) => <option key={u.id} value={u.email}>{u.email}</option>)}
                    </select>
                  </div>
                </div>
                <textarea id="notif-msg" className="adm-input" rows={4} placeholder="Escreva a mensagem da notificação..." value={notifMsg} onChange={(e) => { setNotifMsg(e.target.value); setNotifRequestId(null); }} maxLength={400} required />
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

          {aba === 'assinaturas' && (
            <AdminAssinaturas
              planos={dados?.planos || []}
              usuarios={dados?.usuarios || []}
              assinaturasPorUserId={dados?.assinaturasPorUserId || {}}
              auditoriaRecente={dados?.auditoriaRecente || []}
              ocupado={ocupado}
              postAdmin={postAdmin}
              setAvisoTela={setAvisoTela}
            />
          )}

          {aba === 'regras' && (
            <div className="col" style={{ gap: 16 }}>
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

              {dados?.adminInfo?.ehDono !== false && (
                <div className="adm-card" style={{ gap: 14 }}>
                  <div className="col" style={{ gap: 4 }}>
                    <h2 className="h2">Administradores do portal (/admin)</h2>
                    <span className="adm-sub">
                      Dê acesso a outras contas de confiança para gerenciar o portal. Quem for adicionado também precisa estar aprovado nos convites e ativar o 2FA (autenticador). Só você (dono) pode adicionar ou remover administradores.
                    </span>
                  </div>

                  {dados?.adminMembrosMigracaoPendente ? (
                    <div className="adm-box">
                      <span className="adm-sub">Aplique a atualização do banco (migration 032) para ativar a lista de administradores convidados.</span>
                    </div>
                  ) : (
                    <>
                      <form
                        className="adm-grid-3"
                        onSubmit={async (e) => {
                          e.preventDefault();
                          const ok = await postAdmin({
                            acao: 'adicionar_admin',
                            nome: novoAdminNome.trim(),
                            email: novoAdminEmail.trim().toLowerCase(),
                          });
                          if (ok) {
                            setNovoAdminNome('');
                            setNovoAdminEmail('');
                            setAvisoTela('Acesso de administrador concedido.');
                          }
                        }}
                      >
                        <input
                          className="adm-input"
                          placeholder="Nome (opcional)"
                          value={novoAdminNome}
                          onChange={(e) => setNovoAdminNome(e.target.value)}
                        />
                        <input
                          className="adm-input"
                          type="email"
                          placeholder="E-mail Google da pessoa"
                          value={novoAdminEmail}
                          onChange={(e) => setNovoAdminEmail(e.target.value)}
                          required
                        />
                        <button type="submit" className="adm-btn primary" disabled={ocupado}>
                          Conceder acesso admin
                        </button>
                      </form>

                      <div className="col" style={{ gap: 8 }}>
                        <div className="adm-box">
                          <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                            <div className="col" style={{ gap: 2 }}>
                              <strong>{dados?.adminInfo?.email || 'agenciacanal7@gmail.com'}</strong>
                              <span className="adm-sub">Proprietário principal (protegido, não pode ser removido)</span>
                            </div>
                            <span className="adm-chip ok">Dono</span>
                          </div>
                        </div>

                        {(dados?.adminsConvidados || []).length === 0 ? (
                          <span className="adm-sub">Nenhum outro administrador adicionado ainda.</span>
                        ) : (
                          (dados?.adminsConvidados || []).map((adm) => (
                            <div key={adm.id} className="adm-box">
                              <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                                <div className="col" style={{ gap: 2 }}>
                                  <strong>{adm.nome || adm.email}</strong>
                                  <span className="adm-sub">
                                    {adm.email}
                                    {adm.created_at ? ` · desde ${formatarData(adm.created_at)}` : ''}
                                  </span>
                                </div>
                                <div className="adm-actions">
                                  <span className="adm-chip">Admin</span>
                                  <button
                                    type="button"
                                    className="adm-btn ghost"
                                    disabled={ocupado}
                                    onClick={async () => {
                                      const ok = await postAdmin({ acao: 'remover_admin', id: adm.id });
                                      if (ok) setAvisoTela(`Acesso admin removido de ${adm.email}.`);
                                    }}
                                  >
                                    Remover acesso
                                  </button>
                                </div>
                              </div>
                            </div>
                          ))
                        )}
                      </div>
                    </>
                  )}
                </div>
              )}
            </div>
          )}

          {aba === 'aparelhos' && (
            <div className="col" style={{ gap: 16 }}>
              <div className="adm-card">
                <h2 className="h2">Principais conexões por cidade e estado</h2>
                <p className="adm-sub" style={{ marginTop: 4 }}>
                  Resumo agregado dos aparelhos ativos (sem IP bruto nem dados pessoais).
                </p>
                {(() => {
                  const regioes = dados?.regioesConexao || [];
                  const maxAparelhos = Math.max(1, ...regioes.map((r) => r.aparelhos || 0));
                  if (regioes.length === 0) {
                    return <p className="adm-sub" style={{ marginTop: 8 }}>Nenhuma conexão com localização registrada ainda.</p>;
                  }
                  return (
                    <div className="col" style={{ gap: 10, marginTop: 10 }}>
                      {regioes.map((r, i) => {
                        const local = [r.cidade, r.estado].filter(Boolean).join(', ') || 'Não informada';
                        const rotulo = r.pais ? `${local} · ${r.pais}` : local;
                        const pct = Math.max(6, Math.round((r.aparelhos / maxAparelhos) * 100));
                        return (
                          <div key={`${r.pais}-${r.estado}-${r.cidade}-${i}`} className="adm-box" style={{ gap: 6 }}>
                            <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                              <strong>{rotulo}</strong>
                              <span className="adm-sub">
                                {r.aparelhos} {r.aparelhos === 1 ? 'aparelho' : 'aparelhos'} · {r.contas} {r.contas === 1 ? 'conta' : 'contas'}
                              </span>
                            </div>
                            <div style={{ height: 6, borderRadius: 999, background: 'rgba(255,255,255,0.08)', overflow: 'hidden' }}>
                              <div style={{ width: `${pct}%`, height: '100%', borderRadius: 999, background: 'var(--accent)' }} />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  );
                })()}
              </div>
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

          {aba === 'privacidade' && (
            <div className="col" style={{ gap: 16 }}>
              <div className="adm-card">
                <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                  <h2 className="h2">Isolamento de Dados e Metadados</h2>
                  <span className="adm-chip ok">MFA AAL2 + Auditoria</span>
                </div>
                <p className="adm-sub">
                  Este painel exibe exclusivamente metadados operacionais das solicitações de privacidade.
                  O administrador <strong>não tem acesso ao conteúdo pessoal exportado</strong>, tarefas, anotações, tokens ou dados privados das contas.
                  Eventos externos do Google Agenda nunca são apagados automaticamente.
                </p>
                {dados?.privacidadeMigracaoPendente && (
                  <div className="adm-box">
                    <span className="adm-sub">A tabela <code>solicitacoes_privacidade</code> aguarda aplicação da migração local <code>029_privacidade_lgpd.sql</code> em produção.</span>
                  </div>
                )}
              </div>

              <div className="adm-card">
                <h2 className="h2">Fila de Solicitações ({(dados?.solicitacoesPrivacidade || []).length})</h2>
                {(dados?.solicitacoesPrivacidade || []).length === 0 && (
                  <p className="adm-sub">Nenhuma solicitação de privacidade registrada até o momento.</p>
                )}
                {(dados?.solicitacoesPrivacidade || []).map((s) => (
                  <div key={s.id} className="adm-box col" style={{ gap: 8 }}>
                    <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                        <strong>{s.email}</strong>
                        <span className="adm-chip">
                          {s.tipo === 'exclusao_conta' ? 'Exclusão de conta' : s.tipo === 'exportacao' ? 'Exportação' : 'Revogação'}
                        </span>
                        <span className={`adm-chip ${s.status === 'concluida' ? 'ok' : s.status === 'falha' ? 'bad' : 'warn'}`}>
                          {s.status}
                        </span>
                      </div>
                      <span className="adm-sub">Criada em {formatarData(s.criado_em)}</span>
                    </div>
                    <span className="adm-sub">
                      Confirmação explícita: {s.confirmacao_explicita ? 'Sim' : 'Não'}
                      {s.reautenticado_em ? ` · Reautenticado: ${formatarData(s.reautenticado_em)}` : ''}
                      {s.motivo_categoria ? ` · Motivo: ${s.motivo_categoria}` : ''}
                    </span>
                    {Object.keys(s.etapas_estado || {}).length > 0 && (
                      <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                        {Object.entries(s.etapas_estado).map(([et, st]) => (
                          <span key={et} className="adm-chip">{et}: {st}</span>
                        ))}
                      </div>
                    )}
                    {s.tipo === 'exclusao_conta' && s.status !== 'concluida' && s.status !== 'cancelada' && (
                      <div className="adm-actions">
                        <button
                          type="button"
                          className="adm-btn ghost"
                          disabled={ocupado}
                          onClick={async () => {
                            const ok = await postAdmin({ acao: 'atualizar_solicitacao_privacidade', id: s.id, status: 'em_analise' });
                            if (ok) setAvisoTela('Solicitação marcada como em análise (auditada).');
                          }}
                        >
                          Em análise
                        </button>
                        <button
                          type="button"
                          className="adm-btn ghost"
                          disabled={ocupado}
                          onClick={async () => {
                            const ok = await postAdmin({ acao: 'atualizar_solicitacao_privacidade', id: s.id, status: 'em_execucao' });
                            if (ok) setAvisoTela('Solicitação marcada como em execução (auditada).');
                          }}
                        >
                          Em execução
                        </button>
                        <button
                          type="button"
                          className="adm-btn danger"
                          disabled={ocupado}
                          onClick={async () => {
                            const ok = await postAdmin({ acao: 'atualizar_solicitacao_privacidade', id: s.id, status: 'falha' });
                            if (ok) setAvisoTela('Solicitação marcada com falha (dados preservados).');
                          }}
                        >
                          Registrar falha
                        </button>
                      </div>
                    )}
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
