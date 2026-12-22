import { comIcone } from './components/Ic';
import { Protecao } from './components/Protecao';
import { prefsLocais } from './prefs';
import { supabase } from './supabase';
import { CentralIA } from './components/CentralIA';
import { MiniPlayer } from './components/MiniPlayer';
import { MiniPlayerMusica } from './components/MiniPlayerMusica';
import { ContagemFlutuante } from './components/ContagemFlutuante';
import { PuxarAtualizar } from './components/PuxarAtualizar';
import { Ansiedade } from './components/Ansiedade';
import { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { SloganAnimado } from './components/SloganAnimado';
import { IntroDito } from './components/IntroDito';
import { useTempus, openTasks } from './store';
import { Icon } from './components/Icon';
import { Dump } from './components/Dump';
import { Confetti } from './components/Confetti';
import { NovoNivel } from './components/NovoNivel';
import { Toaster } from './components/Toast';
import { Login } from './screens/Login';
import { Agora } from './screens/Agora';
import { levelInfo } from './store';
import { minutesUntil, today } from './dates';
import { notify, once } from './notify';
import { pushOn } from './push';
import { toast } from './components/Toast';
import { TELAS, GRUPO_INFO, useNav, type Grupo } from './navegacao';
import { descTela, nomeGrupo, nomeTela, useTx } from './i18n';
import { Busca } from './components/Busca';
import { Tour } from './components/Tour';
import { CheckIn } from './components/CheckIn';
import { AcessoRestrito } from './components/AcessoRestrito';
import { CaixaFeedback } from './components/CaixaFeedback';
import { atualizarBadge, calcularBadge } from './badge';
import { useCuidados } from './cuidados';
import { useHojeLocal } from './useHojeLocal';

const Hoje = lazy(() => import('./screens/Hoje').then((m) => ({ default: m.Hoje })));
const Tarefas = lazy(() => import('./screens/Tarefas').then((m) => ({ default: m.Tarefas })));
const Agenda = lazy(() => import('./screens/Agenda').then((m) => ({ default: m.Agenda })));
const Foco = lazy(() => import('./screens/Foco').then((m) => ({ default: m.Foco })));
const Arcade = lazy(() => import('./screens/Arcade').then((m) => ({ default: m.Arcade })));
const Ajustes = lazy(() => import('./screens/Ajustes').then((m) => ({ default: m.Ajustes })));
const CuidadosTela = lazy(() => import('./screens/Cuidados').then((m) => ({ default: m.CuidadosTela })));
const Assistente = lazy(() => import('./screens/Assistente').then((m) => ({ default: m.Assistente })));
const Habitos = lazy(() => import('./screens/Habitos').then((m) => ({ default: m.Habitos })));
const Gaveta = lazy(() => import('./screens/Gaveta').then((m) => ({ default: m.Gaveta })));
const Sonhos = lazy(() => import('./screens/Sonhos').then((m) => ({ default: m.Sonhos })));
const Visoes = lazy(() => import('./screens/Visoes').then((m) => ({ default: m.Visoes })));
const Rotinas = lazy(() => import('./screens/Rotinas').then((m) => ({ default: m.Rotinas })));
import { isDesktop, setTray, trayText, onTrayAction, sincronizarAlerta, janelaContagem } from './desktop';
import { isIOSApp, agendarIOS, permissaoIOS, contagemAoVivoIOS, pararLiveActivityIOS } from './ios';
import { lerPrefs } from './prefs';
import { todayTasks } from './store';
import { ContagemTarefa } from './components/ContagemTarefa';
import { AtualizacaoApp } from './components/AtualizacaoApp';
import { RemedioFaixa } from './components/Cuidados';
import { OfflineFaixa } from './components/OfflineFaixa';
import { estaOffline } from './offline';
import { limparGrantOffline, salvarGrantOfflineAssinado, verificarGrantOfflineSeguro, type EstadoAcesso } from './acessoOffline';
import { ACESSO_INICIAL, acessoNegado, consultarAcessoInicial } from './aberturaSegura';
import { TelaAbertura } from './components/TelaAbertura';
import { lerItemConta, salvarItemConta } from './storageConta';
import { obterGeracaoSessaoItens, obterUidSessaoItens } from './sessaoItens';
import { useAlertas, quandoTarefa, textoAviso, contagemAtiva, nomeAntes, destaque } from './alertas';

const SCREENS = TELAS;
// Telas com "puxar para atualizar". Fora: Agora (sem rolagem), Foco, Assistente (conversa) e Ajustes.
const PUXAR = ['hoje', 'agenda', 'tarefas', 'visoes', 'gaveta', 'cuidados', 'habitos', 'rotinas', 'sonhos', 'arcade', 'mais'];

function readHash() {
  const [s, param] = window.location.hash.replace('#', '').split('/');
  return { screen: SCREENS.some((x) => x.id === s) || s === 'mais' ? s : 'agora', param };
}

export function App() {
  const { idioma, tx } = useTx();
  const { session, loading, erroInicializacao, reautenticarAbertura, avisoSessaoNativa, tasks, xp, settings, badDay, recuperandoSenha, erroRecuperacao, concluirRecuperacaoSenha } = useTempus();
  const { doses } = useCuidados();
  useEffect(() => {
    if (avisoSessaoNativa && session && !loading) toast('Login realizado, mas o armazenamento seguro desta versão do aplicativo não respondeu. Atualize o aplicativo para manter o login salvo.');
  }, [avisoSessaoNativa, session?.user?.id, loading]);
  // App de Mac: leva o som e o destaque escolhidos em Ajustes.
  useEffect(() => { if (isDesktop() && settings) { const n = lerPrefs(settings.prefs).notif; sincronizarAlerta(n.som, n.pular); } }, [settings?.prefs]);
  const hojeLocal = useHojeLocal();
  // Atualiza o contador no ícone do app (Mac Dock, iPhone e Web/PWA).
  useEffect(() => {
    const sync = (forcar = false) => {
      if (!session) { atualizarBadge(0, forcar); return; }
      const modo = lerPrefs(settings?.prefs).notif.badge_icone;
      atualizarBadge(calcularBadge(modo, tasks, doses, badDay), forcar);
    };
    sync();
    const id = setInterval(() => sync(false), 60000);
    const onVis = () => { if (!document.hidden) sync(true); };
    const onPerm = () => sync(true);
    window.addEventListener('focus', onPerm);
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('tempus-permissao-ios', onPerm);
    return () => {
      clearInterval(id);
      window.removeEventListener('focus', onPerm);
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('tempus-permissao-ios', onPerm);
    };
  }, [session, tasks, badDay, doses, settings?.prefs, hojeLocal]);
  // App de iPhone: o próprio aparelho agenda os lembretes, para chegarem com o app fechado.
  useEffect(() => { if (isIOSApp()) permissaoIOS(); }, []);
  const alertas = useAlertas();
  useEffect(() => { if (isIOSApp() && session && settings) agendarIOS(tasks, settings, alertas); }, [tasks, settings, session, alertas]);

  const [route, setRoute] = useState(readHash);
  const [quick, setQuick] = useState<false | 'texto' | 'voz'>(false);
  const [busca, setBusca] = useState(false);
  const { nav, outras, alternarFavorito } = useNav();
  const [maisAberto, setMaisAberto] = useState(() => localStorage.getItem('tempus.mais') === '1' || nav.modo === 'completo');

  useEffect(() => { const on = () => setRoute(readHash()); window.addEventListener('hashchange', on); return () => window.removeEventListener('hashchange', on); }, []);
  const go = (s: string, param?: string) => { window.location.hash = param ? `${s}/${param}` : s; window.scrollTo(0, 0); };

  // Atalho: tecla N abre o despejo mental.
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement).tagName;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setBusca(true); return; }
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(tag) || e.metaKey || e.ctrlKey) return;
      if (e.key === 'n' || e.key === 'N') { e.preventDefault(); setQuick('texto'); }
      if (e.key === '/') { e.preventDefault(); setBusca(true); }
      if (e.key === 'Escape') setQuick(false);
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, []);

  // Avisos de horário: 10 min antes (para encerrar o que está fazendo) e na hora.
  useEffect(() => {
    const check = () => {
      const d = today();
      // Avisos escolhidos em cada tarefa (1 semana, 1 dia, 1 h, 30 min, 10 min antes).
      for (const a of alertas) {
        const t = tasks.find((x) => x.id === a.dados.task_id);
        const q = t && !t.done_at && !t.status ? quandoTarefa(t) : null;
        if (!t || !q) continue;
        const falta = (q.getTime() - Date.now()) / 60000;
        for (const m of a.dados.antes) {
          if (falta <= m && falta > m - 2 && once(`lemb-${t.id}-${m}`)) {
            const x = textoAviso(t, m);
            toast(`${x.title}: ${x.body}`);
            if (!pushOn()) notify(x.title, x.body, `lemb-${t.id}-${m}`);
          }
        }
        if (a.dados.contagem && falta <= a.dados.contagem && falta > a.dados.contagem - 2 && once(`cont-${t.id}`)) {
          if (!pushOn()) notify('⏱️ Contagem começou', `Faltam ${nomeAntes(a.dados.contagem)} para ${t.title}.`, `cont-${t.id}`);
        }
      }
      for (const t of openTasks(tasks)) {
        if (t.due_date !== d || !t.due_time) continue;
        const m = minutesUntil(d, t.due_time);
        const ant = prefsLocais().notif.antecedencia || 10;
        const proprios = alertas.find((a) => a.dados.task_id === t.id)?.dados.antes.length;
        if (!proprios && m <= ant && m > ant - 2 && once(`antes-${t.id}`)) { toast(`Daqui a ${ant} min: ${t.title}`); if (!pushOn()) notify(`Daqui a ${ant} min`, `${t.title}. Comece a encerrar o que está fazendo.`, `antes-${t.id}`); }
        if (m <= 0 && m > -3 && once(`hora-${t.id}`)) { toast(`Agora: ${t.title}`); if (!pushOn()) notify('Agora', t.title, `hora-${t.id}`); }
      }
    };
    check();
    const id = setInterval(check, 30000);
    return () => clearInterval(id);
  }, [tasks, alertas]);

  // App de desktop: texto ao lado do ícone na barra de menus + ações do menu.
  useEffect(() => {
    if (!isDesktop()) return;
    const upd = () => { const list = todayTasks(tasks, badDay); const c = contagemAtiva(tasks, alertas); const r = trayText(tasks, list[0] || null, c); setTray(r.title, r.tooltip); janelaContagem(destaque(tasks, alertas)); };
    upd();
    const id = setInterval(upd, 1000);
    return () => clearInterval(id);
  }, [tasks, badDay, alertas]);
  useEffect(() => onTrayAction((a) => {
    if (a === 'nova') setQuick('texto');
    else if (a === 'foco') go('foco');
    else if (a === 'hoje') go('hoje');
    else if (a === 'agora') go('agora');
    else if (a === 'ansiedade') window.dispatchEvent(new Event('tempus-ansiedade'));
  }), []);

  // A aprovação é vinculada ao usuário E token atuais, já no render (sem flash de outra conta).
  const uidAcesso = session?.user?.id || '';
  const chaveAcesso = uidAcesso ? uidAcesso + ':' + (session?.access_token || '') : '';
  const chaveAcessoRef = useRef(chaveAcesso);
  chaveAcessoRef.current = chaveAcesso;
  const [resultadoAcesso, setResultadoAcesso] = useState<{ uid: string; chave: string; estado: EstadoAcesso } | null>(null);
  const acesso = resultadoAcesso?.chave === chaveAcesso
    ? resultadoAcesso.estado
    : (uidAcesso && resultadoAcesso?.uid === uidAcesso && resultadoAcesso.estado.aprovado === true
      ? resultadoAcesso.estado
      : ACESSO_INICIAL);
  const tentativaAcessoRef = useRef<AbortController | null>(null);
  const [feedbackAberto, setFeedbackAberto] = useState(false);

  // iPhone: contagem regressiva grande e correndo na tela bloqueada (privacidade por padrão + parada em logout/troca/expiração).
  useEffect(() => {
    if (!isIOSApp()) return;
    const uid = session?.user?.id ?? null;
    if (!uid || !acesso.aprovado) {
      pararLiveActivityIOS().catch(() => {});
      return;
    }
    const geracao = obterGeracaoSessaoItens();
    const exibirTitulo = Boolean(lerPrefs(settings?.prefs).notif.live_activity_titulo);
    const f = () => contagemAoVivoIOS(tasks, alertas, { uid, geracao, exibirTitulo });
    f();
    const id = setInterval(f, 3000);
    document.addEventListener('visibilitychange', f);
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', f); };
  }, [tasks, alertas, session?.user?.id, acesso.aprovado, settings?.prefs]);

  const aparelhoAtual = () => (isDesktop() ? 'Mac · App' : isIOSApp() ? 'iPhone · App' : /Android/i.test(navigator.userAgent) ? 'Android' : 'Navegador');

  const enviarUso = (dados: { abertura?: boolean; minutos?: number; tela?: string }) => {
    if (!session?.access_token || estaOffline()) return;
    fetch('/api/acesso', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
      body: JSON.stringify({ acao: 'uso', ...dados }),
    }).catch(() => {});
  };

  const checarAcesso = async () => {
    if (loading || !session?.user?.id || !chaveAcesso) return;
    tentativaAcessoRef.current?.abort();
    const controller = new AbortController();
    tentativaAcessoRef.current = controller;
    const chave = chaveAcesso;
    const uid = session.user.id;
    const email = (session.user.email || '').toLowerCase();
    const tentativaAtual = () => !controller.signal.aborted && tentativaAcessoRef.current === controller && chaveAcessoRef.current === chave;
    // Mantém a tela estável durante renovação de token/reconexão da MESMA conta já aprovada;
    // troca de conta ou primeira abertura continua bloqueada até validação real.
    setResultadoAcesso((prev) => (prev && prev.uid === uid && prev.estado.aprovado ? prev : { uid, chave, estado: ACESSO_INICIAL }));
    // O efeito do filho roda antes da hidratação do Provider. Aguarda o fim dos efeitos
    // síncronos do commit para capturar a geração correta da sessão.
    await Promise.resolve();
    if (!tentativaAtual()) return;
    const geracao = obterGeracaoSessaoItens();
    if (obterUidSessaoItens() !== uid) {
      if (tentativaAtual()) setResultadoAcesso({ uid, chave, estado: acessoNegado('erro_verificacao') });
      return;
    }
    let resultado = await consultarAcessoInicial({
      uid, token: session.access_token, aparelho: aparelhoAtual(), offline: estaOffline,
      verificarGrant: () => verificarGrantOfflineSeguro(uid, email), signal: controller.signal,
    });
    if (!tentativaAtual()) return;
    if (resultado.estado.status === 'sessao_expirada' && !estaOffline()) {
      try {
        const { data: renovado, error: errRenovar } = await supabase.auth.refreshSession();
        if (!tentativaAtual()) return;
        const novoToken = renovado?.session?.access_token;
        const novoUid = renovado?.session?.user?.id;
        if (!errRenovar && novoToken && novoUid === uid && novoToken !== session.access_token) {
          resultado = await consultarAcessoInicial({
            uid, token: novoToken, aparelho: aparelhoAtual(), offline: estaOffline,
            verificarGrant: () => verificarGrantOfflineSeguro(uid, email), signal: controller.signal,
          });
          if (!tentativaAtual()) return;
        }
      } catch { /* mantém sessao_expirada abaixo se falhar */ }
    }
    if (resultado.estado.status === 'dispositivo_desconectado') {
      limparGrantOffline(uid);
      toast('Este aparelho foi desconectado da sua conta.');
      try {
        const { renovarDeviceIdLocal } = await import('./dispositivos');
        renovarDeviceIdLocal();
      } catch { /* ignora */ }
      await supabase.auth.signOut({ scope: 'local' }).catch(() => {});
      return;
    }
    if (obterUidSessaoItens() !== uid || obterGeracaoSessaoItens() !== geracao) {
      setResultadoAcesso({ uid, chave, estado: acessoNegado('erro_verificacao') });
      return;
    }
    if (resultado.limparGrant) limparGrantOffline(uid);
    setResultadoAcesso({ uid, chave, estado: resultado.estado });
    if (resultado.online && resultado.estado.aprovado) {
      salvarGrantOfflineAssinado(uid, resultado.grantToken ?? null);
      enviarUso({ abertura: true, tela: route.screen });
      const aviso = resultado.aviso;
      if (aviso && lerItemConta('tempus.aviso_visto', uid) !== aviso.id) {
        salvarItemConta('tempus.aviso_visto', aviso.id, uid);
        toast(`${aviso.titulo}: ${aviso.mensagem}`);
      }
    }
  };

  useEffect(() => {
    if (!loading && chaveAcesso) checarAcesso();
    else setResultadoAcesso(null);
    const aoReconectar = () => { if (!loading && chaveAcesso) checarAcesso(); };
    window.addEventListener('online', aoReconectar);
    return () => {
      tentativaAcessoRef.current?.abort();
      window.removeEventListener('online', aoReconectar);
    };
  }, [chaveAcesso, loading]);

  useEffect(() => {
    if (!session?.access_token || !acesso.aprovado) return;
    enviarUso({ tela: route.screen });
  }, [route.screen, acesso.aprovado]);

  useEffect(() => {
    if (!session?.access_token || !acesso.aprovado) return;
    const id = setInterval(() => {
      if (document.visibilityState === 'visible') enviarUso({ minutos: 1 });
    }, 60000);
    return () => clearInterval(id);
  }, [session?.access_token, acesso.aprovado]);

  useEffect(() => {
    if (!session?.access_token) return;
    let enviados = 0;
    const telaSegura = () => readHash().screen || 'agora';
    const onErr = (ev: ErrorEvent) => {
      if (enviados >= 2 || !ev.message) return;
      enviados += 1;
      const tipoErro = ev.error && typeof ev.error === 'object' && 'name' in ev.error ? String((ev.error as { name?: string }).name || 'Error') : 'Error';
      fetch('/api/acesso', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify({
          acao: 'erro',
          codigo: 'ERR_RUNTIME',
          plataforma: aparelhoAtual(),
          versao: 'web',
          tela: telaSegura(),
          mensagem: tipoErro,
        }),
      }).catch(() => {});
    };
    window.addEventListener('error', onErr);

    let ultimoAvisoLento = 0;
    let obs: PerformanceObserver | null = null;
    if (typeof PerformanceObserver !== 'undefined' && PerformanceObserver.supportedEntryTypes?.includes('longtask')) {
      try {
        obs = new PerformanceObserver((list) => {
          const agoraMs = Date.now();
          if (agoraMs - ultimoAvisoLento < 10 * 60 * 1000) return;
          const lento = list.getEntries().find((e) => e.duration >= 450);
          if (!lento) return;
          ultimoAvisoLento = agoraMs;
          fetch('/api/acesso', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
            body: JSON.stringify({
              acao: 'erro',
              codigo: 'PERF_LONGTASK',
              plataforma: aparelhoAtual(),
              versao: 'web',
              tela: `perf:${telaSegura()}`,
              mensagem: `longtask ${Math.round(lento.duration)}ms`,
            }),
          }).catch(() => {});
        });
        obs.observe({ entryTypes: ['longtask'] });
      } catch { /* navegador sem suporte */ }
    }

    return () => {
      window.removeEventListener('error', onErr);
      obs?.disconnect();
    };
  }, [session?.access_token]);

  if (loading && reautenticarAbertura) return <Login erroInicial="Não conseguimos recuperar sua sessão. Entre novamente; seus dados locais serão preservados." />;
  if (loading) return <TelaAbertura etapa="sessao" falhou={erroInicializacao} />;
  if (recuperandoSenha) return <Login modoInicial="redefinir" erroInicial={erroRecuperacao} aoConcluirRedefinicao={concluirRecuperacaoSenha} />;
  if (!session) return <Login erroInicial={erroRecuperacao} />;
  if (!acesso.verificado) {
    return <TelaAbertura etapa="acesso" />;
  }
  if (!acesso.aprovado) {
    return <AcessoRestrito email={session.user.email || ''} status={acesso.status} aoVerificar={checarAcesso} />;
  }

  const { level, inLevel, need } = levelInfo(xp);
  const s = route.screen;
  const telaLiberada = (id: string) => acesso.flags[id] !== false;
  return (
    <div className="app">
      <nav className="side" aria-label="Menu">
        <button type="button" className="brand" onClick={() => go('agora')} title="Ir para Agora" aria-label="Dito — ir para Agora"><img className="brand-logo logo-claro" src="/logo-claro.png" alt="Dito" /><img className="brand-logo logo-escuro" src="/logo-escuro.png" alt="Dito" /><SloganAnimado tamanho={12} /></button>
        <button className="busca-botao" onClick={() => setBusca(true)}><Icon name="busca" size={18} />{tx.buscar}<kbd>⌘K</kbd></button>
        <div className="side-scroll">
          <div className="nav-grupo">
            {nav.favoritos.filter(telaLiberada).map((id) => { const t = TELAS.find((x) => x.id === id); if (!t) return null; return (
              <button key={id} className={`nav ${s === id ? 'on' : ''}`} onClick={() => go(id)} aria-current={s === id ? 'page' : undefined} style={{ ['--cor' as string]: GRUPO_INFO[t.grupo].cor }}>
                <span className="nav-icone"><Icon name={id} /></span>{nomeTela(t.id, idioma, t.name)}
              </button>
            ); })}
          </div>
          {outras.filter((t) => telaLiberada(t.id)).length > 0 && (
            <div className="nav-grupo">
              <button className="nav-titulo nav-mais" aria-expanded={maisAberto} onClick={() => { setMaisAberto(!maisAberto); localStorage.setItem('tempus.mais', maisAberto ? '0' : '1'); }}>{maisAberto ? '▾' : '▸'} {tx.maisTelas}</button>
              {maisAberto && (Object.keys(GRUPO_INFO) as Grupo[]).map((g) => {
                const xs = outras.filter((t) => t.grupo === g && telaLiberada(t.id));
                if (!xs.length) return null;
                return (
                  <div key={g}>
                    <div className="nav-subtitulo" style={{ color: GRUPO_INFO[g].cor }}>{nomeGrupo(g, idioma, GRUPO_INFO[g].nome)}</div>
                    {xs.map((t) => (
                      <div key={t.id} className="nav-linha">
                        <button className={`nav ${s === t.id ? 'on' : ''}`} onClick={() => go(t.id)} aria-current={s === t.id ? 'page' : undefined} style={{ ['--cor' as string]: GRUPO_INFO[t.grupo].cor }}>
                          <span className="nav-icone"><Icon name={t.id} /></span>{nomeTela(t.id, idioma, t.name)}
                        </button>
                        <button type="button" className="nav-fixar" title="Pôr no menu principal" aria-label={`Pôr ${nomeTela(t.id, idioma, t.name)} no menu principal`} onClick={() => { alternarFavorito(t.id); toast(`${nomeTela(t.id, idioma, t.name)} foi para o menu principal`); }}>☆</button>
                      </div>
                    ))}
                  </div>
                );
              })}
            </div>
          )}
          <button className={`nav ${s === 'ajustes' ? 'on' : ''}`} onClick={() => go('ajustes')} aria-current={s === 'ajustes' ? 'page' : undefined} style={{ marginTop: 8 }}>
            <span className="nav-icone"><Icon name="ajustes" /></span>{tx.ajustes}
          </button>
          {acesso.feedbackAtivo && (
            <button type="button" className="nav" onClick={() => setFeedbackAberto(true)}>
              <span className="nav-icone">{comIcone('💬')}</span>Feedbacks
            </button>
          )}
        </div>
        <button className="card col" onClick={() => go('arcade')} style={{ border: 0, textAlign: 'left', gap: 8, padding: 14, borderRadius: 16 }}>
          <span className="row small" style={{ justifyContent: 'space-between', fontWeight: 700 }}><span>{tx.nivel} {level}</span><span className="muted">{inLevel} / {need} XP</span></span>
          <span className="bar" style={{ display: 'block' }}><span style={{ display: 'block', width: `${(inLevel / need) * 100}%`, height: '100%', background: 'var(--accent)', borderRadius: 99 }} /></span>
        </button>
      </nav>

      <main className="main">
        {PUXAR.includes(s) && <PuxarAtualizar key={`puxar-${s}`} />}
        <div className="faixas-topo"><OfflineFaixa /><RemedioFaixa /><ContagemTarefa /></div>
        <Protecao key={s} nome={s}>
        <Suspense fallback={<div className="card muted" style={{ padding: 24 }}>{tx.carregandoTela}</div>}>
        {!telaLiberada(s) ? (
          <div className="card col" style={{ gap: 10 }}>
            <h2 className="h2">Recurso não liberado</h2>
            <p className="muted">Esta área não está habilitada para a sua conta no momento.</p>
            <div><button type="button" className="btn primary" onClick={() => go('agora')}>Voltar para Agora</button></div>
          </div>
        ) : (
          <>
            {s === 'agora' && <Agora go={go} />}
            {s === 'hoje' && <Hoje />}
            {s === 'tarefas' && <Tarefas />}
            {s === 'agenda' && <Agenda />}
            {s === 'foco' && <Foco taskParam={route.param} />}
            {s === 'arcade' && <Arcade />}
            {s === 'ajustes' && <Ajustes />}
            {s === 'cuidados' && <CuidadosTela />}
            {s === 'ia' && <Assistente go={go} />}
            {s === 'habitos' && <Habitos />}
            {s === 'gaveta' && <Gaveta />}
            {s === 'sonhos' && <Sonhos param={route.param} />}
            {s === 'visoes' && <Visoes />}
            {s === 'rotinas' && <Rotinas />}
          </>
        )}
        {s === 'mais' && (
          <>
            <div className="row" style={{ gap: 10 }}><h1 className="title grow">{tx.tudoDoDito}</h1><button className="btn ghost" onClick={() => setBusca(true)}><Icon name="busca" size={18} /> {tx.buscar}</button></div>
            {(Object.keys(GRUPO_INFO) as Grupo[]).map((g) => {
              const xs = TELAS.filter((t) => t.grupo === g);
              if (!xs.length) return null;
              return (
                <section key={g} className="col" style={{ gap: 8 }}>
                  <div className="nav-titulo" style={{ color: GRUPO_INFO[g].cor }}>{comIcone(`${GRUPO_INFO[g].icone} ${nomeGrupo(g, idioma, GRUPO_INFO[g].nome)}`)}</div>
                  {xs.map((x) => (
                    <div key={x.id} className="mais-linha">
                    <button className="card row mais-item" onClick={() => go(x.id)}>
                      <span className="mais-icone" style={{ background: GRUPO_INFO[g].cor }}><Icon name={x.id} size={22} color="#fff" /></span>
                      <span className="grow col" style={{ gap: 2 }}><strong>{nomeTela(x.id, idioma, x.name)}</strong><span className="small muted">{descTela(x.id, idioma, x.desc)}</span></span>
                    </button>
                    {x.id !== 'ajustes' && <button type="button" className="mais-fixar" aria-pressed={nav.favoritos.includes(x.id)} aria-label={nav.favoritos.includes(x.id) ? `Tirar ${nomeTela(x.id, idioma, x.name)} do menu principal` : `Pôr ${nomeTela(x.id, idioma, x.name)} no menu principal`} onClick={() => alternarFavorito(x.id)}>{nav.favoritos.includes(x.id) ? '★' : '☆'}</button>}
                    </div>
                  ))}
                </section>
              );
            })}
            {nav.modo === 'simples' && <div className="small muted">Modo simples: algumas telas estão escondidas. Mostre todas em Ajustes › Personalizar › Menu.</div>}
          </>
        )}
        </Suspense>
        </Protecao>
      </main>

      <nav className="tabbar" aria-label="Menu">
        {nav.favoritos.slice(0, 4).map((id) => { const t = TELAS.find((x) => x.id === id); if (!t) return null; return <button key={id} className={`tab ${s === id ? 'on' : ''}`} onClick={() => go(id)}><Icon name={id} size={22} />{nomeTela(t.id, idioma, t.name)}</button>; })}
        <button className={`tab ${s === 'mais' || !nav.favoritos.slice(0, 4).includes(s) ? 'on' : ''}`} onClick={() => go('mais')}><Icon name="mais" size={22} />{tx.mais}</button>
      </nav>

      <div className="fab" role="group" aria-label={tx.anotar}>
        <button className="fab-mic" aria-label="Anotar falando" onClick={() => setQuick('voz')}><Icon name="mic" size={22} /></button>
        <button className="fab-mais" aria-label="Anotar (tecla N)" onClick={() => setQuick('texto')}><Icon name="plus" size={24} width={2.6} /><span>{tx.anotar}</span></button>
      </div>

      {quick && (
        <div className="overlay" onClick={() => setQuick(false)}>
          <div className="modal" role="dialog" aria-label="Despejo mental" onClick={(e) => e.stopPropagation()}>
            <h2 className="h2">O que está na sua cabeça?</h2>
            <div className="small muted">Escreva ou fale do seu jeito — ao salvar, a IA organiza tarefas, subtarefas, datas e horários.</div>
            <Dump autoFocus={quick === 'texto'} autoMic={quick === 'voz'} onDone={() => setQuick(false)} />
          </div>
        </div>
      )}
      {busca && <Busca onClose={() => setBusca(false)} go={go} />}
      {feedbackAberto && session?.access_token && (
        <CaixaFeedback token={session.access_token} aoFechar={() => setFeedbackAberto(false)} />
      )}
      <Protecao nome="extras" silencioso>
        <CheckIn />
        <CentralIA />
        <MiniPlayer />
        <MiniPlayerMusica />
        <ContagemFlutuante esconder={s === 'foco'} onAbrirFoco={() => go('foco')} />
        <Ansiedade />
        <Tour go={go} />
      </Protecao>
      <AtualizacaoApp />
      <Confetti />
      <NovoNivel />
      <Toaster />
      <IntroDito />
    </div>
  );
}
