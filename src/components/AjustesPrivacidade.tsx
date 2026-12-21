// Aba Ajustes > Privacidade (Etapa 1.8 — LGPD) seguindo integralmente a identidade visual do Dito.
import { useCallback, useEffect, useState } from 'react';
import { useTempus } from '../store';
import { usePrefs } from '../prefs';
import { supabase } from '../supabase';
import { Help } from './Help';
import { Ic } from './Ic';
import { toast } from './Toast';
import { contarPendenciasConta, estaOffline } from '../offline';
import {
  FRASE_CONFIRMACAO_EXCLUSAO,
  avaliarReautenticacaoCliente,
  baixarArquivoExportacaoLocal,
  cancelarSolicitacaoExclusao,
  carregarResumoPrivacidade,
  exportarDadosPropriaConta,
  revogarIntegracaoConta,
  rotuloStatusPrivacidade,
  solicitarExclusaoPropriaConta,
  type ResumoPrivacidadeUI,
} from '../privacidade';

export function AjustesPrivacidade({ irParaPerfil }: { irParaPerfil: () => void }) {
  const { session, google, disconnectGoogle } = useTempus();
  const { prefs, salvarPrivacidade } = usePrefs();
  const priv = prefs.privacidade;

  const [resumo, setResumo] = useState<ResumoPrivacidadeUI | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [erroCarga, setErroCarga] = useState('');
  const [ocupado, setOcupado] = useState('');
  const [pendenciasLocais, setPendenciasLocais] = useState(0);

  const [abrirExclusao, setAbrirExclusao] = useState(false);
  const [verTransparencia, setVerTransparencia] = useState(false);
  const [cienciaExclusao, setCienciaExclusao] = useState(false);
  const [fraseExclusao, setFraseExclusao] = useState('');
  const [motivoExclusao, setMotivoExclusao] = useState('');
  const [avisoExclusao, setAvisoExclusao] = useState('');

  const token = session?.access_token || '';
  const reauth = avaliarReautenticacaoCliente(session?.user?.last_sign_in_at);

  const recarregar = useCallback(async () => {
    if (!token) {
      setCarregando(false);
      setErroCarga('Entre na sua conta para gerenciar privacidade.');
      return;
    }
    setCarregando(true);
    setErroCarga('');
    const r = await carregarResumoPrivacidade(token);
    if (r.ok) setResumo(r.dados);
    else setErroCarga(r.erro);
    if (session?.user?.id) {
      const p = await contarPendenciasConta(session.user.id).catch(() => 0);
      setPendenciasLocais(p);
    }
    setCarregando(false);
  }, [token, session?.user?.id]);

  useEffect(() => { recarregar(); }, [recarregar]);

  const reautenticarAgora = async () => {
    if (estaOffline()) { toast('Conecte-se à internet para confirmar sua identidade.'); return; }
    setOcupado('reauth');
    try {
      await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: `${window.location.origin}/#ajustes/privacidade`, queryParams: { prompt: 'login' } },
      });
    } catch { toast('Não foi possível iniciar a reautenticação agora.'); }
    finally { setOcupado(''); }
  };

  const fazerExportacao = async () => {
    setOcupado('exportar');
    try {
      const r = await exportarDadosPropriaConta(token);
      if (!r.ok) { toast(r.erro); return; }
      const ok = baixarArquivoExportacaoLocal(r.nome_arquivo, r.exportacao);
      toast(ok ? `Exportação salva: ${r.nome_arquivo}` : 'Exportação gerada, mas o navegador bloqueou o download.');
      recarregar();
    } finally { setOcupado(''); }
  };

  const revogarGoogle = async () => {
    setOcupado('google');
    try {
      const r = await revogarIntegracaoConta(token, 'google_agenda');
      if (!r.ok) { toast(r.erro); return; }
      await disconnectGoogle().catch(() => {});
      toast(r.mensagem);
      recarregar();
    } finally { setOcupado(''); }
  };

  const revogarPush = async () => {
    setOcupado('push');
    try {
      const r = await revogarIntegracaoConta(token, 'notificacoes_push');
      toast(r.ok ? r.mensagem : r.erro);
      if (r.ok) recarregar();
    } finally { setOcupado(''); }
  };

  const enviarSolicitacaoExclusao = async () => {
    setAvisoExclusao('');
    setOcupado('excluir');
    try {
      const r = await solicitarExclusaoPropriaConta(token, {
        confirmacaoExplicita: cienciaExclusao,
        fraseConfirmacao: fraseExclusao,
        motivoCategoria: motivoExclusao || undefined,
      });
      if (!r.ok) { setAvisoExclusao(r.erro); toast(r.erro); return; }
      setAbrirExclusao(false);
      setCienciaExclusao(false);
      setFraseExclusao('');
      setMotivoExclusao('');
      setAvisoExclusao(r.mensagem);
      toast('Solicitação registrada como pendente.');
      recarregar();
    } finally { setOcupado(''); }
  };

  const cancelarExclusao = async (id: string) => {
    setOcupado('cancelar');
    try {
      const r = await cancelarSolicitacaoExclusao(token, id);
      toast(r.ok ? r.mensagem : r.erro);
      if (r.ok) { setAvisoExclusao(''); recarregar(); }
    } finally { setOcupado(''); }
  };

  const exclusaoAtiva = resumo?.exclusao_ativa || null;

  return (
    <div className="col" style={{ gap: 12 }}>
      <section className="card col">
        <div className="row" style={{ gap: 8 }}>
          <h2 className="h2 grow">Seus dados pessoais</h2>
          <Help label="Como o Dito cuida dos seus dados?">
            Seus dados pertencem exclusivamente à sua conta, são isolados por usuário e protegidos localmente com criptografia nos apps nativos.
          </Help>
        </div>
        <div className="ajuste-item">
          <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
            <div className="col" style={{ gap: 2 }}>
              <b className="small">Conta titular</b>
              <span className="small muted">{session?.user?.email || 'Não identificada'}</span>
              {pendenciasLocais > 0 && (
                <span className="small muted">{pendenciasLocais} alteração(ões) offline aguardando sincronização neste aparelho.</span>
              )}
            </div>
            <button type="button" className="btn ghost" onClick={irParaPerfil}>Editar dados do perfil</button>
          </div>
        </div>
      </section>

      <section className="card col">
        <div className="row" style={{ gap: 8 }}>
          <h2 className="h2 grow">Memória e personalização da IA</h2>
          <Help label="O que muda ao desligar?">
            Você controla se o Dito usa suas tarefas, rotina e estilo para personalizar respostas. O Dito não libera dados privados para treinamento externo sem verificação contratual formal.
          </Help>
        </div>
        <label className="row" style={{ gap: 10 }}>
          <input type="checkbox" checked={priv.memoria_ia} onChange={(e) => { salvarPrivacidade({ memoria_ia: e.target.checked }); toast(e.target.checked ? 'Memória da IA ligada' : 'Memória da IA desligada'); }} style={{ width: 22, height: 22 }} />
          <span className="grow"><b>Usar contexto das minhas tarefas e rotina na IA</b><div className="small muted">Permite que o coach considere sua rotina atual ao sugerir passos.</div></span>
        </label>
        <label className="row" style={{ gap: 10 }}>
          <input type="checkbox" checked={priv.personalizacao_ia} onChange={(e) => { salvarPrivacidade({ personalizacao_ia: e.target.checked }); toast(e.target.checked ? 'Personalização da IA ligada' : 'Personalização da IA desligada'); }} style={{ width: 22, height: 22 }} />
          <span className="grow"><b>Personalizar tom, voz e glossário pessoal</b><div className="small muted">Aplica suas expressões e preferências definidas em IA e Agenda.</div></span>
        </label>
        <label className="row" style={{ gap: 10 }}>
          <input type="checkbox" checked={priv.diagnostico_anonimo} onChange={(e) => { salvarPrivacidade({ diagnostico_anonimo: e.target.checked }); toast(e.target.checked ? 'Diagnóstico sanitizado ligado' : 'Diagnóstico sanitizado desligado'); }} style={{ width: 22, height: 22 }} />
          <span className="grow"><b>Enviar diagnósticos técnicos sanitizados</b><div className="small muted">Apenas códigos de erro e plataforma, sem tarefas, e-mails ou tokens.</div></span>
        </label>
      </section>

      <section className="card col">
        <div className="row" style={{ gap: 8 }}>
          <h2 className="h2 grow">Integrações autorizadas</h2>
          <Help label="Revogar apaga dados externos?">
            Não. Revogar o Google Agenda remove apenas a autorização no Dito; compromissos já salvos no seu Google Agenda externo permanecem intactos.
          </Help>
        </div>
        {carregando && <span className="small muted">Carregando integrações...</span>}
        {!carregando && erroCarga && <span className="small muted">{erroCarga}</span>}
        <div className="ajuste-item">
          <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
            <div className="col" style={{ gap: 2 }}>
              <b className="small">Google Agenda</b>
              <span className="small muted">
                {google.connected || resumo?.integracoes.google_agenda.conectado
                  ? 'Autorização ativa nesta conta. Revogar não apaga eventos no seu Google Agenda externo.'
                  : 'Não conectado no momento.'}
              </span>
            </div>
            {(google.connected || resumo?.integracoes.google_agenda.conectado) && (
              <button type="button" className="btn ghost" disabled={ocupado === 'google'} onClick={revogarGoogle}>
                {ocupado === 'google' ? 'Revogando…' : 'Revogar acesso'}
              </button>
            )}
          </div>
        </div>
        <div className="ajuste-item">
          <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
            <div className="col" style={{ gap: 2 }}>
              <b className="small">Aparelhos com notificação autorizada</b>
              <span className="small muted">
                {resumo?.integracoes.dispositivos_notificacao.length
                  ? `${resumo.integracoes.dispositivos_notificacao.length} aparelho(s): ${resumo.integracoes.dispositivos_notificacao.map((d) => d.tipo).join(', ')}`
                  : 'Nenhum aparelho registrado no servidor.'}
              </span>
            </div>
            {(resumo?.integracoes.dispositivos_notificacao.length || 0) > 0 && (
              <button type="button" className="btn ghost" disabled={ocupado === 'push'} onClick={revogarPush}>
                {ocupado === 'push' ? 'Revogando…' : 'Revogar notificações'}
              </button>
            )}
          </div>
        </div>
      </section>

      <section className="card col">
        <div className="row" style={{ gap: 8 }}>
          <h2 className="h2 grow">Exportar meus dados</h2>
          <Help label="O que vem na exportação?">
            Arquivo JSON baixado direto para seu aparelho com tarefas, preferências, itens e uso da sua conta. Sem senhas, tokens, chaves, terceiros ou logs admin; sem links públicos e sem envio à IA.
          </Help>
        </div>
        <div className="small muted">Baixe uma cópia estruturada (JSON) exclusivamente dos seus dados, entregue em sessão autenticada, sem links públicos e sem IA.</div>
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <button type="button" className="btn primary" disabled={ocupado === 'exportar' || estaOffline()} onClick={fazerExportacao}>
            {ocupado === 'exportar' ? 'Preparando arquivo…' : 'Exportar meus dados (JSON)'}
          </button>
          {estaOffline() && <span className="small muted">Disponível quando conectado à internet.</span>}
        </div>
      </section>

      <section className="card col">
        <div className="row" style={{ gap: 8 }}>
          <h2 className="h2 grow">Exclusão de conta e dados</h2>
          <Help label="Como funciona a exclusão?">
            Exige confirmação explícita e reautenticação recente. O Dito acompanha o estado real de cada frente (banco, arquivos, sessões, integrações, backups, dispositivos e pendências offline) e nunca informa exclusão concluída antes da execução efetiva.
          </Help>
        </div>
        {exclusaoAtiva ? (
          <div className="helpbox col" style={{ gap: 10 }}>
            <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 }}>
              <b>Solicitação de exclusão registrada</b>
              <span className="small"><b>{rotuloStatusPrivacidade(exclusaoAtiva.status)}</b></span>
            </div>
            <div className="small muted">
              Criada em {new Date(exclusaoAtiva.criado_em).toLocaleString('pt-BR')}. Enquanto o status não for <b>Concluída</b>, seus dados ainda não foram excluídos. Compromissos externos no Google Agenda não são apagados automaticamente.
            </div>
            {(exclusaoAtiva.status === 'pendente' || exclusaoAtiva.status === 'em_analise') && (
              <button type="button" className="btn ghost" style={{ alignSelf: 'flex-start' }} disabled={ocupado === 'cancelar'} onClick={() => cancelarExclusao(exclusaoAtiva.id)}>
                {ocupado === 'cancelar' ? 'Cancelando…' : 'Cancelar solicitação de exclusão'}
              </button>
            )}
          </div>
        ) : (
          <>
            <div className="small muted">
              Solicite a exclusão da conta e dos dados no Dito (banco, arquivos, sessões, integrações e dispositivos). Backups técnicos expiram ao final da janela de retenção, pendências offline exigem ação no aparelho e eventos externos do Google Agenda <b>não</b> são apagados automaticamente.
            </div>
            {!abrirExclusao ? (
              <button type="button" className="btn ghost" style={{ alignSelf: 'flex-start' }} disabled={estaOffline()} onClick={() => setAbrirExclusao(true)}>
                Solicitar exclusão da conta e dos dados
              </button>
            ) : (
              <div className="helpbox col" style={{ gap: 10 }}>
                <b className="small">Confirmação de segurança obrigatória</b>
                <div className="small muted">
                  Reautenticação: {reauth.recente ? `Confirmada recentemente (${reauth.minutosRestantes} min restantes).` : 'Necessária nova confirmação de login antes de enviar.'}
                </div>
                {!reauth.recente && (
                  <button type="button" className="btn" style={{ alignSelf: 'flex-start' }} disabled={ocupado === 'reauth'} onClick={reautenticarAgora}>
                    {ocupado === 'reauth' ? 'Abrindo login…' : 'Reautenticar com Google agora'}
                  </button>
                )}
                <label className="small col" style={{ gap: 4 }}>
                  <span>Motivo (opcional)</span>
                  <select className="input" value={motivoExclusao} onChange={(e) => setMotivoExclusao(e.target.value)}>
                    <option value="">Prefiro não informar</option>
                    <option value="nao_uso_mais">Não estou usando o Dito</option>
                    <option value="privacidade">Preferência de privacidade</option>
                    <option value="troca_ferramenta">Troquei de ferramenta</option>
                    <option value="outro">Outro motivo</option>
                  </select>
                </label>
                <label className="row" style={{ gap: 8 }}>
                  <input type="checkbox" checked={cienciaExclusao} onChange={(e) => setCienciaExclusao(e.target.checked)} style={{ width: 20, height: 20 }} />
                  <span className="small">Entendo que a solicitação entra como <b>pendente</b> até conclusão efetiva, que backups seguem a janela de retenção e que o Google Agenda externo não será apagado automaticamente.</span>
                </label>
                <label className="small col" style={{ gap: 4 }}>
                  <span>Digite <b>{FRASE_CONFIRMACAO_EXCLUSAO}</b> para confirmar:</span>
                  <input className="input" value={fraseExclusao} onChange={(e) => setFraseExclusao(e.target.value)} placeholder={FRASE_CONFIRMACAO_EXCLUSAO} />
                </label>
                {avisoExclusao && <div className="small warn">{avisoExclusao}</div>}
                <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                  <button type="button" className="btn primary" disabled={ocupado === 'excluir' || !cienciaExclusao || fraseExclusao.trim().toUpperCase() !== FRASE_CONFIRMACAO_EXCLUSAO} onClick={enviarSolicitacaoExclusao}>
                    {ocupado === 'excluir' ? 'Registrando…' : 'Registrar solicitação de exclusão'}
                  </button>
                  <button type="button" className="btn link" onClick={() => setAbrirExclusao(false)}>Cancelar</button>
                </div>
              </div>
            )}
          </>
        )}
        {(resumo?.solicitacoes.length || 0) > 0 && (
          <div className="col" style={{ gap: 6, marginTop: 6 }}>
            <b className="small">Histórico recente de solicitações</b>
            {resumo!.solicitacoes.slice(0, 5).map((s) => (
              <div key={s.id} className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 6, padding: '6px 0', borderBottom: '1px solid var(--line)' }}>
                <span className="small">{s.tipo === 'exportacao' ? 'Exportação de dados' : s.tipo === 'exclusao_conta' ? 'Exclusão de conta' : 'Revogação de integração'}</span>
                <span className="small muted">{rotuloStatusPrivacidade(s.status)} · {new Date(s.criado_em).toLocaleDateString('pt-BR')}</span>
              </div>
            ))}
          </div>
        )}
      </section>

      <button
        type="button"
        className="card priv-discreto-btn"
        onClick={() => setVerTransparencia(true)}
      >
        <span className="priv-discreto-icone">
          <Ic e="🛡️" cor="var(--primary)" size={18} />
        </span>
        <span className="col grow" style={{ gap: 2, textAlign: 'left', minWidth: 0 }}>
          <b className="small">Transparência e privacidade</b>
          <span className="small muted">Como protegemos seus dados no Dito</span>
        </span>
        <span className="muted" aria-hidden="true" style={{ fontSize: 18 }}>›</span>
      </button>

      {verTransparencia && (
        <div className="priv-modal-fundo" role="dialog" aria-modal="true" aria-label="Transparência e privacidade" onClick={() => setVerTransparencia(false)}>
          <div className="card col priv-modal-box" onClick={(e) => e.stopPropagation()}>
            <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
              <div className="row" style={{ gap: 8, alignItems: 'center' }}>
                <Ic e="🛡️" cor="var(--primary)" size={20} />
                <h2 className="h2" style={{ margin: 0 }}>Transparência e privacidade</h2>
              </div>
              <button type="button" className="btn ghost" onClick={() => setVerTransparencia(false)}>Fechar</button>
            </div>
            <div className="col" style={{ gap: 10 }}>
              <div className="priv-topico">
                <b className="small">Para que usamos seus dados</b>
                <p className="small muted" style={{ margin: 0 }}>Apenas para organizar suas tarefas, rotina, foco, cuidados e lembretes dentro do Dito.</p>
              </div>
              <div className="priv-topico">
                <b className="small">Isolamento e segurança</b>
                <p className="small muted" style={{ margin: 0 }}>Cada conta fica isolada. No Mac e no iPhone, sessões e credenciais sensíveis ficam protegidas no Keychain.</p>
              </div>
              <div className="priv-topico">
                <b className="small">Seus direitos (LGPD)</b>
                <p className="small muted" style={{ margin: 0 }}>Você pode exportar seus dados, desconectar integrações ou solicitar exclusão da conta a qualquer momento nesta tela.</p>
              </div>
            </div>
            <div className="row" style={{ gap: 14, flexWrap: 'wrap', paddingTop: 4 }}>
              <a className="small" href="/privacidade.html" target="_blank" rel="noreferrer">Política de Privacidade</a>
              <a className="small" href="/termos.html" target="_blank" rel="noreferrer">Termos de Uso</a>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
