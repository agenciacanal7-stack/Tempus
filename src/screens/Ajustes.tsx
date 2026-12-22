import { isIOSApp, topicoNtfy, ntfyLigado, ligarNtfy } from '../ios';
import { Ic, comIcone } from '../components/Ic';
import { Titulo } from '../components/Titulo';
import { DispositivosConectados } from '../components/DispositivosConectados';
import { renovarDeviceIdLocal } from '../dispositivos';
import { useEffect, useState } from 'react';
import { connectGoogle } from '../google';
import { enablePush, pushActive, pushOn, pushSupported, testPush } from '../push';
import { dictationSupported } from '../components/Mic';
import { useTempus } from '../store';
import { PALETTES, THEME_NAMES, TEMAS_LOJA, type Mode, type ThemeId } from '../themes';
import { useItens } from '../itens';
import { DIAS_SEMANA, nomeDias } from '../cuidados';
import { sincronizarMeuAniversario } from '../aniversarios';
import { litros } from '../agua';
import { usePrefs } from '../prefs';
import { Help } from '../components/Help';
import { askPermission, canNotify, notify } from '../notify';
import { supabase } from '../supabase';
import { toast } from '../components/Toast';
import { IAs } from '../components/IAs';
import { isDesktop, registerDesktop } from '../desktop';
import { FONTES, useLeitura, type Leitura } from '../leitura';
import { PERSONALIDADES, VOZES, useIAConfig, falarRoteiroPublico } from '../ia';
import { useSloganAnimado } from '../components/SloganAnimado';
import { SONS_CONCLUIR, lerSom, mudarSom } from '../sons';
import { estiloIcone, ESTILOS_ICONE, Icon, type EstiloIcone } from '../components/Icon';
import { CORES_ICONE, lerCorIcone, mudarCorIcone, type CorIcone } from '../iconeApp';
import { TELAS, GRUPO_INFO, useNav } from '../navegacao';
import { abrirTour } from '../components/Tour';
import { HorariosPicker } from '../components/HoraPicker';
import { AjustesAgua, AjustesAvisosPainel, CardGrade, GRUPOS_AVISOS } from '../components/AjustesExtras';
import { abrirCheckIn } from '../components/CheckIn';
import { PainelAtualizacaoApp } from '../components/AtualizacaoApp';
import { AjustesPrivacidade } from '../components/AjustesPrivacidade';
import { IDIOMAS, useTx } from '../i18n';
import { BandeiraSVG, WhatsAppCampo, formatarWhatsappVisivel, quebrarWhatsapp, reconhecerPais } from '../components/WhatsAppCampo';
import { sairDeTodosOsDispositivos } from '../segurancaAuth';
import { marcarGeracaoSessao } from '../renovacaoSessao';
import { limparSessaoNativaSegura } from '../sessaoSegura';
import { contarPendenciasConta, definirContaAtivaOffline, estaOffline, limparCacheRecuperavelConta, salvarSessaoOffline, sincronizarFila, temPendenciasTabela } from '../offline';
import { isolarContaLocal, limparGrantOffline } from '../acessoOffline';
import { registrarDispositivoNoServidor } from '../notificacoesSeguras';
import { encerrarSinalLogoutExplicito, iniciarSinalLogoutExplicito } from '../logoutSeguro';
import { limparStorageContaRecuperavel } from '../politicaArmazenamento';

const ABAS = [
  ['perfil', 'Meu perfil', 'Seus dados pessoais no Dito.'],
  ['plano', 'Meu plano', 'Seu plano atual e o uso dos recursos no Dito.'],
  ['visual', 'Visual', 'Deixe o Dito leve para os seus olhos.'],
  ['rotina', 'Minha rotina', 'Água, remédios e horários de comer.'],
  ['avisos', 'Avisos', 'Você escolhe o que lembra sem te assustar.'],
  ['ia', 'IA e Agenda', 'Jeito do coach, Google Agenda e outras IAs.'],
  ['privacidade', 'Privacidade', 'Seus dados, preferências da IA, exportação e exclusão.'],
] as const;

function abaInicial(): string {
  const s = localStorage.getItem('tempus.ajustes') || 'visual';
  if (s === 'personalizar' || s === 'conta') return 'visual';
  if (s === 'conexoes') return 'ia';
  return ABAS.some(([id]) => id === s) ? s : 'visual';
}

export function Ajustes() {
  const { settings, saveSettings, session, name, setName, google, events, reloadGoogle, disconnectGoogle, confirmarNovaAgendaGoogle, dbOk, realtime, tasks, sairDaConta } = useTempus();
  const { prefs, salvarNotif, salvarPerfil } = usePrefs();
  const notifPrefs = prefs.notif;
  const [perm, setPerm] = useState(canNotify());
  const [push, setPush] = useState(false);
  const [nm, setNm] = useState(name);
  const [nomeCompleto, setNomeCompleto] = useState(prefs.perfil.nomeCompleto);
  const [nascimento, setNascimento] = useState(prefs.perfil.nascimento);
  const [whatsapp, setWhatsapp] = useState(prefs.perfil.whatsapp || '');
  const [profissao, setProfissao] = useState(prefs.perfil.profissao || '');
  const [editPerfil, setEditPerfil] = useState<'chamado' | 'completo' | 'nascimento' | 'whatsapp' | 'profissao' | null>(null);
  const [busy, setBusy] = useState('');
  const [confirmarSaidaGlobal, setConfirmarSaidaGlobal] = useState(false);
  const [saindoGlobal, setSaindoGlobal] = useState(false);
  const [pendenciasSaida, setPendenciasSaida] = useState<number | null>(null);
  const [sincronizandoSaida, setSincronizandoSaida] = useState(false);
  const [pendenciasResumo, setPendenciasResumo] = useState<number>(0);
  useEffect(() => { if (isDesktop()) setPush(pushOn()); else pushActive().then(setPush); }, []);
  useEffect(() => {
    const uid = session?.user?.id;
    if (!uid) { setPendenciasResumo(0); return; }
    contarPendenciasConta(uid).then(setPendenciasResumo).catch(() => setPendenciasResumo(0));
  }, [session?.user?.id, tasks.length]);
  useEffect(() => { setNm(name); }, [name]);
  useEffect(() => {
    setNomeCompleto(prefs.perfil.nomeCompleto);
    setNascimento(prefs.perfil.nascimento);
    setWhatsapp(prefs.perfil.whatsapp || '');
    setProfissao(prefs.perfil.profissao || '');
  }, [prefs.perfil.nomeCompleto, prefs.perfil.nascimento, prefs.perfil.whatsapp, prefs.perfil.profissao]);

  const desk = isDesktop();
  const ios = isIOSApp();
  const [aba, setAbaState] = useState<string>(() => {
    if (window.location.hash === '#ajustes/agenda') return 'ia';
    if (window.location.hash === '#ajustes/privacidade') return 'privacidade';
    if (window.location.hash === '#ajustes/plano') return 'plano';
    return abaInicial();
  });
  const [sub, setSub] = useState<string | null>(() => (window.location.hash === '#ajustes/agenda' ? 'agenda' : null));
  useEffect(() => {
    const onHash = () => {
      if (window.location.hash === '#ajustes/agenda') {
        setAbaState('ia');
        setSub('agenda');
      } else if (window.location.hash === '#ajustes/privacidade') {
        setAbaState('privacidade');
        setSub(null);
      } else if (window.location.hash === '#ajustes/plano') {
        setAbaState('plano');
        setSub(null);
      }
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  const setAba = (a: string) => { setAbaState(a); setSub(null); localStorage.setItem('tempus.ajustes', a); window.scrollTo(0, 0); };
  const [verDiag, setVerDiag] = useState(false);

  const installed = desk || ios || window.matchMedia('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true;
  const todayEvents = events.filter((e) => e.date === new Date().toLocaleDateString('en-CA')).length;
  const Line = ({ ok, label, detail }: { ok: boolean | null; label: string; detail: string }) => (
    <div className="row" style={{ gap: 10, flexWrap: 'nowrap', alignItems: 'flex-start' }}>
      <span className={ok ? 'ok' : 'warn'} style={{ width: 20 }}>{ok ? '✓' : '!'}</span>
      <div className="grow"><b>{label}</b><div className="small muted">{detail}</div></div>
    </div>
  );

  const { leitura, mudar } = useLeitura();
  const { ia, mudar: mudarIA } = useIAConfig();
  const { animado: sloganAnimado, mudar: mudarSlogan } = useSloganAnimado();
  const { nav, mudar: mudarNav, alternarFavorito } = useNav();
  const [som, setSom] = useState(lerSom);
  const [icones, setIcones] = useState<EstiloIcone>(estiloIcone);
  const [corIcone, setCorIcone] = useState<CorIcone>(lerCorIcone);
  const comprados = useItens<{ item: string }>('compra').itens.map((x) => x.dados.item);
  const [glos, setGlos] = useState(ia.glossario);

  const Seg = <K extends keyof Leitura>({ k, op }: { k: K; op: [Leitura[K], string][] }) => (
    <div className="segmentos" role="radiogroup">{op.map(([v, n]) => <button key={String(v)} type="button" role="radio" aria-checked={leitura[k] === v} className={leitura[k] === v ? 'on' : ''} onClick={() => mudar({ [k]: v } as Partial<Leitura>)}>{n}</button>)}</div>
  );
  const num = (v: string, min: number) => Math.max(min, Number(v) || min);

  // Modo dia calmo (1 toque): tema baixo estímulo + sem animações + sem contagem.
  const emModoCalmo = settings.theme === 'baixo' && leitura.movimento === 'reduzido' && !leitura.contagem;
  const alternarModoCalmo = () => {
    if (!emModoCalmo) {
      localStorage.setItem('tempus.antesCalmo', JSON.stringify({ theme: settings.theme, mode: settings.mode, auto_mode: settings.auto_mode, movimento: leitura.movimento, contagem: leitura.contagem }));
      saveSettings({ theme: 'baixo', auto_mode: false });
      mudar({ movimento: 'reduzido', contagem: false });
      toast('Modo dia calmo ligado');
      return;
    }
    try {
      const ant = JSON.parse(localStorage.getItem('tempus.antesCalmo') || '{}');
      saveSettings({ theme: ant.theme || 'sereno', mode: ant.mode || settings.mode, auto_mode: ant.auto_mode ?? false });
      mudar({ movimento: ant.movimento || 'normal', contagem: ant.contagem ?? false });
    } catch {
      saveSettings({ theme: 'sereno' });
      mudar({ movimento: 'normal' });
    }
    toast('Voltamos ao visual normal');
  };

  const temasVisiveis = (Object.keys(PALETTES) as ThemeId[]).filter((id) => !TEMAS_LOJA.some((x) => x.id === id) || comprados.includes(id));
  const modoAtual: Mode = settings.mode === 'escuro' ? 'escuro' : 'claro';
  const fonteAtual = FONTES.find((f) => f.id === leitura.fonte) || FONTES[0];
  const tamNome = { p: 'Pequena', m: 'Normal', g: 'Grande', gg: 'Bem grande' }[leitura.tamanho];
  const corNome = CORES_ICONE.find((c) => c.id === corIcone)?.nome || 'Grafite';
  const somNome = SONS_CONCLUIR.find((s) => s.id === som)?.nome.replace(/^[^\wÀ-ú]+\s*/, '') || 'Gota';
  const comidas = settings.meal_times.split(',').map((x) => x.trim()).filter((x) => /^\d{1,2}:\d{2}$/.test(x));
  const abaNome = ABAS.find(([id]) => id === aba)?.[1] || 'Ajustes';
  const subt = ABAS.find(([id]) => id === aba)?.[2] || '';
  const Voltar = () => <button type="button" className="ajuste-voltar" onClick={() => setSub(null)}>← Voltar para {abaNome}</button>;

  return (
    <>
      <Titulo id="ajustes" />
      <div className="small muted" style={{ marginTop: -10 }}>{subt}</div>

      <div className="segmentos" role="tablist" aria-label="Partes dos ajustes">
        {ABAS.map(([id, n]) => (
          <button key={id} type="button" role="tab" aria-selected={aba === id} className={aba === id ? 'on' : ''} onClick={() => setAba(id)}>{n}</button>
        ))}
      </div>

      {aba === 'perfil' && (
        <div className="col" style={{ gap: 12 }}>
          <section className="card col">
            <h2 className="h2">Seus dados</h2>

            <div className="ajuste-item">
              <div className="row" style={{ justifyContent: 'space-between' }}>
                <div className="col" style={{ gap: 2 }}>
                  <b className="small">Como você quer ser chamado?</b>
                  {editPerfil !== 'chamado' && <span className="muted">{name || 'Não informado'}</span>}
                </div>
                {editPerfil !== 'chamado' && (
                  <button type="button" className="btn ghost" onClick={() => { setNm(name); setEditPerfil('chamado'); }}>Editar</button>
                )}
              </div>
              {editPerfil === 'chamado' && (
                <div className="col" style={{ gap: 8 }}>
                  <input className="input" value={nm} onChange={(e) => setNm(e.target.value)} placeholder="Seu nome ou apelido" autoFocus />
                  <div className="row" style={{ gap: 8 }}>
                    <button type="button" className="btn primary" onClick={() => {
                      const apelido = nm.trim();
                      setName(apelido);
                      if (nascimento) sincronizarMeuAniversario(apelido, nascimento).catch(() => {});
                      setEditPerfil(null);
                      toast('Nome atualizado');
                    }}>Salvar</button>
                    <button type="button" className="btn ghost" onClick={() => { setNm(name); setEditPerfil(null); }}>Cancelar</button>
                  </div>
                </div>
              )}
            </div>

            <div className="ajuste-item">
              <div className="row" style={{ justifyContent: 'space-between' }}>
                <div className="col" style={{ gap: 2 }}>
                  <b className="small">Nome completo (opcional)</b>
                  {editPerfil !== 'completo' && <span className="muted">{prefs.perfil.nomeCompleto || 'Não informado'}</span>}
                </div>
                {editPerfil !== 'completo' && (
                  <button type="button" className="btn ghost" onClick={() => { setNomeCompleto(prefs.perfil.nomeCompleto); setEditPerfil('completo'); }}>Editar</button>
                )}
              </div>
              {editPerfil === 'completo' && (
                <div className="col" style={{ gap: 8 }}>
                  <input className="input" value={nomeCompleto} onChange={(e) => setNomeCompleto(e.target.value)} placeholder="Seu nome completo" autoFocus />
                  <div className="row" style={{ gap: 8 }}>
                    <button type="button" className="btn primary" onClick={() => {
                      salvarPerfil({ nomeCompleto: nomeCompleto.trim() });
                      setEditPerfil(null);
                      toast('Nome completo salvo');
                    }}>Salvar</button>
                    <button type="button" className="btn ghost" onClick={() => { setNomeCompleto(prefs.perfil.nomeCompleto); setEditPerfil(null); }}>Cancelar</button>
                  </div>
                </div>
              )}
            </div>

            <div className="ajuste-item">
              <div className="row" style={{ justifyContent: 'space-between' }}>
                <div className="col" style={{ gap: 2 }}>
                  <b className="small">Data de nascimento (opcional)</b>
                  {editPerfil !== 'nascimento' && <span className="muted">{prefs.perfil.nascimento ? new Date(`${prefs.perfil.nascimento}T12:00:00`).toLocaleDateString('pt-BR') : 'Não informada'}</span>}
                </div>
                {editPerfil !== 'nascimento' && (
                  <button type="button" className="btn ghost" onClick={() => { setNascimento(prefs.perfil.nascimento); setEditPerfil('nascimento'); }}>Editar</button>
                )}
              </div>
              {editPerfil === 'nascimento' && (
                <div className="col" style={{ gap: 8 }}>
                  <input className="input" type="date" value={nascimento} onChange={(e) => setNascimento(e.target.value)} style={{ maxWidth: 220 }} />
                  <div className="row" style={{ gap: 8 }}>
                    <button type="button" className="btn primary" onClick={() => {
                      salvarPerfil({ nascimento });
                      if (nascimento) sincronizarMeuAniversario(nm.trim() || name, nascimento).catch(() => {});
                      setEditPerfil(null);
                      toast(nascimento ? 'Nascimento salvo e aniversário na Agenda' : 'Data removida');
                    }}>Salvar</button>
                    <button type="button" className="btn ghost" onClick={() => { setNascimento(prefs.perfil.nascimento); setEditPerfil(null); }}>Cancelar</button>
                  </div>
                </div>
              )}
            </div>

            <div className="ajuste-item">
              <div className="row" style={{ justifyContent: 'space-between' }}>
                <div className="col" style={{ gap: 4 }}>
                  <b className="small">WhatsApp</b>
                  {editPerfil !== 'whatsapp' && (
                    <div className="row" style={{ gap: 8 }}>
                      {whatsapp && <BandeiraSVG sigla={reconhecerPais(quebrarWhatsapp(whatsapp).ddi).sigla} />}
                      <span className="muted">{formatarWhatsappVisivel(whatsapp)}</span>
                    </div>
                  )}
                </div>
                {editPerfil !== 'whatsapp' && (
                  <button type="button" className="btn ghost" onClick={() => setEditPerfil('whatsapp')}>Editar</button>
                )}
              </div>
              {editPerfil === 'whatsapp' && (
                <WhatsAppCampo
                  valor={whatsapp}
                  aoSalvar={(completo) => {
                    setWhatsapp(completo);
                    salvarPerfil({ whatsapp: completo });
                    setEditPerfil(null);
                    toast(completo ? 'WhatsApp salvo no seu perfil' : 'WhatsApp removido');
                  }}
                  aoCancelar={() => setEditPerfil(null)}
                />
              )}
            </div>

            <div className="ajuste-item">
              <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <div className="col" style={{ gap: 2 }}>
                  <b className="small">Profissão</b>
                  {editPerfil !== 'profissao' && (
                    <span className="muted">{profissao || 'Não informada · ajuda a IA a calcular prazos e etapas das suas entregas'}</span>
                  )}
                </div>
                {editPerfil !== 'profissao' && (
                  <button type="button" className="btn ghost" onClick={() => { setProfissao(prefs.perfil.profissao || ''); setEditPerfil('profissao'); }}>Editar</button>
                )}
              </div>
              {editPerfil === 'profissao' && (
                <div className="col" style={{ gap: 8 }}>
                  <input className="input" autoFocus value={profissao} onChange={(e) => setProfissao(e.target.value)} placeholder="Ex.: Editor de vídeo, Designer, Desenvolvedor, Médico…" maxLength={80} />
                  <span className="small muted">Quando você pedir para entregar algo até X horas, a IA usa sua profissão para calcular o horário de início e as subtarefas.</span>
                  <div className="row" style={{ gap: 8 }}>
                    <button type="button" className="btn primary" onClick={() => {
                      const limpo = profissao.trim();
                      setProfissao(limpo);
                      salvarPerfil({ profissao: limpo });
                      setEditPerfil(null);
                      toast(limpo ? 'Profissão salva no seu perfil' : 'Profissão removida');
                    }}>Salvar</button>
                    <button type="button" className="btn ghost" onClick={() => { setProfissao(prefs.perfil.profissao || ''); setEditPerfil(null); }}>Cancelar</button>
                  </div>
                </div>
              )}
            </div>
          </section>
          <IdiomaCard />

          <section className="card col" style={{ gap: 12 }}>
            <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
              <div className="grow col" style={{ gap: 2 }}>
                <b className="small">Conta conectada</b>
                <span className="small muted">{session?.user.email}</span>
              </div>
              <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn ghost"
                  disabled={saindoGlobal || sincronizandoSaida}
                  onClick={async () => {
                    const uidAtual = session?.user?.id ?? null;
                    const pend = uidAtual ? await contarPendenciasConta(uidAtual).catch(() => 0) : 0;
                    if (pend > 0) {
                      setPendenciasSaida(pend);
                      return;
                    }
                    const r = await sairDaConta();
                    toast(r.mensagem);
                  }}
                >
                  Sair da conta
                </button>
                <button type="button" className="btn ghost" disabled={saindoGlobal || sincronizandoSaida} onClick={() => setConfirmarSaidaGlobal((v) => !v)}>Sair de todos os dispositivos</button>
              </div>
            </div>
            {pendenciasSaida !== null && pendenciasSaida > 0 && (
              <div className="helpbox col" style={{ gap: 10 }}>
                <div className="small">
                  Você tem <b>{pendenciasSaida}</b> {pendenciasSaida === 1 ? 'alteração offline pendente' : 'alterações offline pendentes'} nesta conta.
                  {estaOffline()
                    ? ' Como você está sem internet, elas serão preservadas neste aparelho e bloqueadas até você entrar novamente nesta mesma conta.'
                    : ' Você pode sincronizar agora antes de sair ou sair preservando essas alterações neste aparelho.'}
                </div>
                <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                  {!estaOffline() && (
                    <button
                      type="button"
                      className="btn primary"
                      disabled={sincronizandoSaida}
                      onClick={async () => {
                        setSincronizandoSaida(true);
                        try {
                          const uidAtual = session?.user?.id ?? undefined;
                          await sincronizarFila(uidAtual);
                          setPendenciasSaida(null);
                          const r = await sairDaConta();
                          toast(r.mensagem);
                        } finally {
                          setSincronizandoSaida(false);
                        }
                      }}
                    >
                      {sincronizandoSaida ? 'Sincronizando…' : 'Sincronizar agora e sair'}
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn ghost"
                    disabled={sincronizandoSaida}
                    onClick={async () => {
                      setPendenciasSaida(null);
                      const r = await sairDaConta();
                      toast(r.mensagem);
                    }}
                  >
                    Sair preservando alterações offline
                  </button>
                  <button type="button" className="btn link" disabled={sincronizandoSaida} onClick={() => setPendenciasSaida(null)}>Cancelar</button>
                </div>
              </div>
            )}
            {confirmarSaidaGlobal && (
              <div className="helpbox col" style={{ gap: 10 }}>
                <div className="small">
                  Isso encerrará sua sessão em todos os aparelhos conectados (Web, Mac, iPhone e Android).
                  Seus dados pessoais e alterações ainda não sincronizadas permanecem preservados e protegidos.
                </div>
                <div className="row" style={{ gap: 8 }}>
                  <button
                    type="button"
                    className="btn primary"
                    disabled={saindoGlobal}
                    onClick={async () => {
                      setSaindoGlobal(true);
                      const uidAtual = session?.user?.id ?? null;
                      const pendentes = uidAtual ? await contarPendenciasConta(uidAtual).catch(() => 0) : 0;
                      iniciarSinalLogoutExplicito();
                      try {
                        const res = await sairDeTodosOsDispositivos({
                          uid: uidAtual,
                          signOutGlobal: async () => {
                            if (estaOffline()) return { error: new Error('offline') };
                            return supabase.auth.signOut({ scope: 'global' });
                          },
                          marcarGeracaoSessao,
                          limparSessaoNativa: async () => {
                            await supabase.auth.signOut({ scope: 'local' }).catch(() => {});
                            await limparSessaoNativaSegura();
                            await definirContaAtivaOffline(null).catch(() => {});
                            if (uidAtual) {
                              const pendSettings = await temPendenciasTabela(uidAtual, 'settings').catch(() => true);
                              await limparCacheRecuperavelConta(uidAtual).catch(() => {});
                              limparStorageContaRecuperavel(uidAtual, { temPendenciaSettings: pendSettings });
                            }
                          },
                          limparSessaoOffline: () => salvarSessaoOffline(null),
                          limparGrantOffline,
                          isolarContaLocal,
                        });
                        const sufixoPend = pendentes > 0 ? ` ${pendentes} alteração(ões) offline foram preservadas neste aparelho.` : '';
                        toast((res.ok ? 'Sessão encerrada em todos os dispositivos.' : (res.aviso || 'Desconectado neste aparelho.')) + sufixoPend);
                      } finally {
                        encerrarSinalLogoutExplicito();
                        setSaindoGlobal(false);
                        setConfirmarSaidaGlobal(false);
                      }
                    }}
                  >
                    {saindoGlobal ? 'Encerrando…' : 'Confirmar saída de todos os dispositivos'}
                  </button>
                  <button type="button" className="btn ghost" disabled={saindoGlobal} onClick={() => setConfirmarSaidaGlobal(false)}>Cancelar</button>
                </div>
              </div>
            )}
          </section>

          <section className="card col aviso-seguranca-discreto" aria-label="Avisos de segurança da conta">
            <div className="row" style={{ justifyContent: 'space-between', gap: 8 }}>
              <div className="row" style={{ gap: 8 }}>
                <Ic e="🔒" size={18} />
                <b className="small">Segurança e proteção local</b>
              </div>
              <span className={`small ${estaOffline() ? 'warn' : 'ok'}`}>
                {estaOffline() ? '● Modo offline protegido' : '● Sessão protegida'}
              </span>
            </div>
            <ul className="aviso-seguranca-lista small muted">
              <li>Sua conta usa isolamento local automático: ao sair ou trocar de conta, o cache recuperável e a sessão segura deste aparelho são limpos.</li>
              <li>
                {pendenciasResumo > 0
                  ? `Sincronização offline ativa: ${pendenciasResumo} ${pendenciasResumo === 1 ? 'alteração aguarda' : 'alterações aguardam'} envio automático com segurança.`
                  : 'Sincronização offline pronta: suas alterações ficam protegidas mesmo sem internet e sobem automaticamente ao reconectar.'}
              </li>
              <li>Para revisar preferências de IA, exportar seus dados ou solicitar exclusão de conta (LGPD), acesse a aba Privacidade.</li>
            </ul>
            <div>
              <button type="button" className="btn link" style={{ padding: '4px 0', minHeight: 0 }} onClick={() => setAba('privacidade')}>
                Abrir Privacidade e dados ›
              </button>
            </div>
          </section>
          <DispositivosConectados
            accessToken={session?.access_token}
            onToast={(msg) => toast(msg)}
            onSairEste={async () => {
              renovarDeviceIdLocal();
              await supabase.auth.signOut({ scope: 'local' }).catch(() => {});
              await limparSessaoNativaSegura().catch(() => {});
              toast('Este aparelho foi desconectado.');
            }}
          />
        </div>
      )}

      {aba === 'visual' && !sub && (
        <div className="col" style={{ gap: 12 }}>
          <div className="modo-calmo-card">
            <div className="grow col" style={{ gap: 2 }}>
              <b>{emModoCalmo ? 'Modo dia calmo ativo' : 'Dia sobrecarregado?'}</b>
              <span className="small muted">{emModoCalmo ? 'Cores suaves e sem animações.' : 'Um toque deixa tudo mais calmo e com menos informação.'}</span>
            </div>
            <button type="button" className={emModoCalmo ? 'btn' : 'btn primary'} onClick={alternarModoCalmo}>
              {emModoCalmo ? 'Voltar ao normal' : 'Deixar tudo calmo'}
            </button>
          </div>

          <div className="ajuste-grade">
            <CardGrade
              icone="🎨"
              titulo="Aparência"
              resumo={`${THEME_NAMES[settings.theme].split(' (')[0]} · ${settings.auto_mode ? 'Automático' : modoAtual === 'claro' ? 'Claro' : 'Escuro'}`}
              previa={(() => {
                const p = PALETTES[settings.theme][modoAtual];
                return (
                  <span style={{ display: 'flex', gap: 5, marginTop: 4 }}>
                    {[p.primary, p.accent, p.soft, p.card].map((c, i) => (
                      <i key={i} style={{ width: 14, height: 14, borderRadius: 99, background: c, border: `1px solid ${p.line}` }} />
                    ))}
                  </span>
                );
              })()}
              onClick={() => setSub('aparencia')}
            />
            <CardGrade
              icone="📖"
              titulo="Leitura"
              resumo={`${fonteAtual.nome} · ${tamNome}`}
              resumoStyle={{ fontFamily: fonteAtual.css }}
              onClick={() => setSub('leitura')}
            />
            <CardGrade
              icone="✨"
              titulo="Ícones e botões"
              resumo={`Ícone ${corNome} · ${sloganAnimado ? 'Slogan animado' : 'Slogan fixo'}`}
              previa={
                <span className="row" style={{ gap: 6, marginTop: 4 }}>
                  <img src={`/icones/${corIcone}.png`} alt="" width={20} height={20} style={{ borderRadius: 5, border: '1px solid var(--line)' }} />
                  <span className="small muted">{ESTILOS_ICONE.find(([id]) => id === icones)?.[1]}</span>
                </span>
              }
              onClick={() => setSub('icones')}
            />
            <CardGrade icone="🔔" titulo="Sons ao concluir" resumo={settings.sounds ? somNome : 'Desligado'} onClick={() => setSub('sons')} />
            <CardGrade icone="🧭" titulo="Menu e início" resumo={`${nav.favoritos.length} telas no menu principal`} onClick={() => setSub('menu')} />
          </div>
        </div>
      )}

      {aba === 'visual' && sub && (
        <div className="col" style={{ gap: 12 }}>
          <Voltar />
          {sub === 'aparencia' && (
            <section className="card col">
              <h2 className="h2">Aparência</h2>
              <div className="ajuste-item">
                <b>Claro ou escuro</b>
                <div className="segmentos">
                  <button type="button" className={!settings.auto_mode && modoAtual === 'claro' ? 'on' : ''} onClick={() => saveSettings({ mode: 'claro', auto_mode: false })}>Claro</button>
                  <button type="button" className={!settings.auto_mode && modoAtual === 'escuro' ? 'on' : ''} onClick={() => saveSettings({ mode: 'escuro', auto_mode: false })}>Escuro</button>
                  <button type="button" className={settings.auto_mode ? 'on' : ''} onClick={() => saveSettings({ auto_mode: !settings.auto_mode })}>Automático à noite</button>
                </div>
                {settings.auto_mode && <span className="small muted">Escurece sozinho das 19h às 6h.</span>}
              </div>
              <div className="ajuste-item">
                <b>Cores do app</b>
                <div className="grid2">
                  {temasVisiveis.map((id) => {
                    const p = PALETTES[id][modoAtual];
                    const on = settings.theme === id;
                    return (
                      <button key={id} type="button" onClick={() => saveSettings({ theme: id })} aria-pressed={on}
                        style={{ background: p.bg, color: p.text, border: `2px solid ${on ? p.primary : p.line}`, borderRadius: 16, padding: 14, textAlign: 'left', display: 'flex', flexDirection: 'column', gap: 8 }}>
                        <b>{THEME_NAMES[id]}</b>
                        <span style={{ display: 'flex', gap: 6 }}>{[p.primary, p.accent, p.soft, p.card].map((c) => <i key={c} style={{ width: 20, height: 20, borderRadius: 99, background: c, border: `1px solid ${p.line}` }} />)}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </section>
          )}

          {sub === 'leitura' && (
            <section className="card col">
              <h2 className="h2">Leitura</h2>
              <div className="leitura-previa">
                <div className="small muted" style={{ marginBottom: 4 }}>Exemplo de como fica o texto</div>
                <div style={{ fontFamily: fonteAtual.css, fontWeight: 700 }}>Uma coisa de cada vez. Você está indo bem.</div>
              </div>
              <div className="ajuste-item">
                <b>Fonte</b>
                <div className="grid3">
                  {FONTES.map((f) => (
                    <button key={f.id} type="button" className={`fonte-op ${leitura.fonte === f.id ? 'on' : ''}`} aria-pressed={leitura.fonte === f.id} onClick={() => mudar({ fonte: f.id })} style={{ fontFamily: f.css }}>
                      <b>{f.nome}</b><span className="small muted">{f.desc}</span>
                    </button>
                  ))}
                </div>
              </div>
              <div className="ajuste-item"><b>Tamanho da letra</b><Seg k="tamanho" op={[['p', 'Pequena'], ['m', 'Normal'], ['g', 'Grande'], ['gg', 'Bem grande']]} /></div>
              <div className="ajuste-item"><b>Espaço entre letras e linhas</b><Seg k="espaco" op={[['normal', 'Normal'], ['amplo', 'Mais espaçado']]} /></div>
              <div className="ajuste-item"><b>Densidade das listas</b><Seg k="densidade" op={[['arejado', 'Arejado'], ['normal', 'Normal'], ['compacto', 'Compacto']]} /></div>
              <div className="ajuste-item"><b>Movimento</b><Seg k="movimento" op={[['normal', 'Transições suaves'], ['reduzido', 'Sem animação']]} /></div>
              <div className="ajuste-item">
                <label className="row"><input type="checkbox" checked={leitura.regua} onChange={(e) => mudar({ regua: e.target.checked })} style={{ width: 22, height: 22 }} />Régua de leitura: destaca a linha onde você está</label>
                <label className="row"><input type="checkbox" checked={leitura.contagem} onChange={(e) => mudar({ contagem: e.target.checked })} style={{ width: 22, height: 22 }} />Mostrar quantas tarefas faltam (desligado deixa a tela mais leve)</label>
              </div>
            </section>
          )}

          {sub === 'icones' && (
            <section className="card col">
              <h2 className="h2">Ícones e botões</h2>
              <div className="ajuste-item">
                <b>Estilo dos ícones</b>
                <div className="segmentos">{ESTILOS_ICONE.map(([id, n]) => <button key={id} type="button" className={icones === id ? 'on' : ''} onClick={() => { localStorage.setItem('tempus.icones', id); setIcones(id); window.dispatchEvent(new Event('tempus-leitura')); window.dispatchEvent(new Event('tempus-nav')); }}>{n}</button>)}</div>
                <div className="row" style={{ gap: 12 }}>{['hoje', 'tarefas', 'ia', 'foco', 'cuidados', 'arcade'].map((n) => <Icon key={n + icones} name={n} size={24} color="var(--primary)" />)}</div>
              </div>
              <div className="ajuste-item">
                <b>Cor do ícone do app</b>
                <span className="small muted">No iPhone, muda o ícone na tela inicial; no navegador, muda o ícone da aba.</span>
                <div className="row" style={{ gap: 10 }}>
                  {CORES_ICONE.map((c) => (
                    <button key={c.id} type="button" className={`fonte-op ${corIcone === c.id ? 'on' : ''}`} aria-pressed={corIcone === c.id}
                      onClick={async () => { setCorIcone(c.id); const ok = await mudarCorIcone(c.id); toast(ok ? `Ícone: ${c.nome}` : 'Salvo na aba (atualize o app do iPhone para trocar na tela inicial)'); }}
                      style={{ flexDirection: 'row', alignItems: 'center', gap: 8, padding: '8px 12px', width: 'auto' }}>
                      <img src={`/icones/${c.id}.png`} alt="" width={26} height={26} style={{ borderRadius: 7, display: 'block', border: '1px solid var(--line)' }} />
                      <span className="small" style={{ fontWeight: 700 }}>{c.nome}</span>
                    </button>
                  ))}
                </div>
              </div>
              <div className="ajuste-item"><b>Formato dos botões</b><Seg k="botoes" op={[['suave', 'Suave'], ['redondo', 'Redondo'], ['quadrado', 'Quadrado']]} /></div>
              <div className="ajuste-item"><b>Tamanho dos botões</b><Seg k="tamanhoBotao" op={[['normal', 'Normal'], ['grande', 'Grande (mais fácil de tocar)']]} /></div>
              <div className="ajuste-item">
                <b>Slogan abaixo da logo</b>
                <div className="segmentos">
                  <button type="button" className={sloganAnimado ? 'on' : ''} onClick={() => mudarSlogan(true)}>Animado</button>
                  <button type="button" className={!sloganAnimado ? 'on' : ''} onClick={() => mudarSlogan(false)}>Sempre visível</button>
                </div>
              </div>
            </section>
          )}

          {sub === 'sons' && (
            <section className="card col">
              <h2 className="h2">Sons ao concluir</h2>
              <label className="row"><input type="checkbox" checked={settings.sounds} onChange={(e) => saveSettings({ sounds: e.target.checked })} style={{ width: 22, height: 22 }} />Tocar som suave ao concluir tarefa</label>
              {settings.sounds && <div className="segmentos">{SONS_CONCLUIR.map((x) => <button key={x.id} type="button" className={som === x.id ? 'on' : ''} onClick={() => { mudarSom(x.id); setSom(x.id); }}>{comIcone(x.nome)}</button>)}</div>}
            </section>
          )}

          {sub === 'menu' && (
            <section className="card col">
              <h2 className="h2">Menu e início</h2>
              <div className="ajuste-item">
                <b>Quantas telas mostrar</b>
                <div className="segmentos">
                  <button type="button" className={nav.modo === 'simples' ? 'on' : ''} onClick={() => mudarNav({ modo: 'simples' })}>Simples (mais telas fechadas)</button>
                  <button type="button" className={nav.modo === 'completo' ? 'on' : ''} onClick={() => mudarNav({ modo: 'completo' })}>Completo (mais telas abertas)</button>
                </div>
              </div>
              <div className="ajuste-item">
                <b>Menu principal (toque para pôr ou tirar)</b>
                <div className="tags-filtro">
                  {TELAS.filter((t) => t.id !== 'ajustes').map((t) => <button key={t.id} type="button" className={nav.favoritos.includes(t.id) ? 'on' : ''} style={{ borderColor: GRUPO_INFO[t.grupo].cor }} onClick={() => alternarFavorito(t.id)}>{nav.favoritos.includes(t.id) ? '★ ' : '☆ '}{t.name}</button>)}
                </div>
                <div className="small muted">As outras telas continuam em "Mais telas". No iPhone, as 4 primeiras vão para a barra de baixo.</div>
              </div>
              <div className="row" style={{ gap: 8 }}>
                <button className="btn ghost" onClick={abrirTour}><Ic e="🧭" /> Ver o tour de novo</button>
                <button className="btn ghost" onClick={abrirCheckIn}><Ic e="☀️" /> Fazer o check-in do dia</button>
              </div>
            </section>
          )}
        </div>
      )}

      {aba === 'rotina' && !sub && (
        <div className="ajuste-grade">
          <CardGrade icone="⏱️" titulo="Ritmo do dia" resumo={`Até ${settings.daily_limit} tarefas · hiperfoco ${settings.hyperfocus_min} min`} onClick={() => setSub('ritmo')} />
          <CardGrade icone="💧" titulo="Água" resumo={settings.agua_meta_ml ? `Meta ${litros(settings.agua_meta_ml)}` : 'Desligada'} onClick={() => setSub('agua')} />
          <CardGrade icone="💊" titulo="Remédios" resumo={(settings.remedios || []).length ? `${settings.remedios.length} cadastrado(s)` : 'Nenhum cadastrado'} onClick={() => setSub('remedios')} />
          <CardGrade icone="🍽️" titulo="Comida" resumo={comidas.length ? comidas.join(', ') : 'Desligado'} onClick={() => setSub('comida')} />
        </div>
      )}

      {aba === 'rotina' && sub && (
        <div className="col" style={{ gap: 12 }}>
          <Voltar />
          {sub === 'ritmo' && (
            <section className="card col">
              <h2 className="h2">Ritmo do dia</h2>
              <label className="row">Limite de tarefas por dia <input className="input" style={{ width: 90 }} type="number" min={1} value={settings.daily_limit} onChange={(e) => saveSettings({ daily_limit: num(e.target.value, 1) })} /></label>
              <label className="row">Avisar de hiperfoco depois de <input className="input" style={{ width: 90 }} type="number" min={15} step={15} value={settings.hyperfocus_min} onChange={(e) => saveSettings({ hyperfocus_min: num(e.target.value, 15) })} /> min</label>
            </section>
          )}
          {sub === 'agua' && <AjustesAgua />}
          {sub === 'remedios' && (
            <section className="card col">
              <div className="row" style={{ gap: 8 }}><h2 className="h2 grow">Remédios</h2><Help label="Como funcionam os remédios?">Cadastre dose e horários. O Dito avisa na hora até você marcar Tomei.</Help></div>
              {(settings.remedios || []).map((r, i) => (
                <div key={i} className="remedio-ed">
                  <input className="input" value={r.nome} placeholder="Nome do remédio" aria-label="Nome do remédio" onChange={(e) => saveSettings({ remedios: settings.remedios.map((x, k) => (k === i ? { ...x, nome: e.target.value } : x)) })} />
                  <input className="input" value={r.dose} placeholder="Dose (ex.: 10 mg)" aria-label="Dose" onChange={(e) => saveSettings({ remedios: settings.remedios.map((x, k) => (k === i ? { ...x, dose: e.target.value } : x)) })} />
                  <HorariosPicker value={r.horarios} novo="08:00" onChange={(v) => saveSettings({ remedios: settings.remedios.map((x, k) => (k === i ? { ...x, horarios: v } : x)) })} />
                  <div className="remedio-dias" role="group" aria-label={`Dias de ${r.nome || 'remédio'}`}>
                    {DIAS_SEMANA.map((nome, d) => {
                      const dias = r.dias && r.dias.length ? r.dias : [0, 1, 2, 3, 4, 5, 6];
                      const on = dias.includes(d);
                      return <button key={d} type="button" className={on ? 'on' : ''} aria-pressed={on} onClick={() => { const nd = on ? dias.filter((x) => x !== d) : [...dias, d].sort(); if (!nd.length) { toast('Deixe pelo menos um dia.'); return; } saveSettings({ remedios: settings.remedios.map((x, k) => (k === i ? { ...x, dias: nd.length === 7 ? [] : nd } : x)) }); }}>{nome}</button>;
                    })}
                    <span className="small muted">{nomeDias(r.dias)}</span>
                  </div>
                  <button type="button" className="btn link" onClick={() => saveSettings({ remedios: settings.remedios.filter((_, k) => k !== i) })}>Tirar</button>
                </div>
              ))}
              <button type="button" className="btn" style={{ alignSelf: 'flex-start' }} onClick={() => saveSettings({ remedios: [...(settings.remedios || []), { nome: '', dose: '', horarios: ['08:00'], dias: [] }] })}>+ Adicionar remédio</button>
              <b>Se eu não marcar, avisar de novo a cada</b>
              <div className="segmentos">
                {[5, 10, 15, 30].map((m) => <button key={m} type="button" className={notifPrefs.remedio_lembrete && (notifPrefs.remedio_intervalo || 5) === m ? 'on' : ''} onClick={() => salvarNotif({ remedio_lembrete: true, remedio_intervalo: m })}>{m} min</button>)}
                <button type="button" className={!notifPrefs.remedio_lembrete ? 'on' : ''} onClick={() => salvarNotif({ remedio_lembrete: false })}>Não repetir</button>
              </div>
              <div className="small muted">{notifPrefs.remedio_lembrete ? `Avisa na hora e repete a cada ${notifPrefs.remedio_intervalo || 5} min até você tocar em Tomei.` : 'Avisa só uma vez, na hora.'}</div>
            </section>
          )}
          {sub === 'comida' && (
            <section className="card col">
              <div className="row" style={{ gap: 8 }}><h2 className="h2 grow">Comida</h2><Help label="Lembrete de comer">Sem horários, o lembrete fica desligado.</Help></div>
              <HorariosPicker value={comidas} onChange={(v) => saveSettings({ meal_times: v.join(', ') })} />
            </section>
          )}
        </div>
      )}

      {aba === 'avisos' && !sub && (
        <div className="col" style={{ gap: 12 }}>
          <section className="card col">
            <div className="row" style={{ gap: 8 }}><h2 className="h2 grow">Notificações</h2><Help label="Como recebo notificações?">Ative aqui para receber avisos mesmo com o Dito fechado.</Help></div>
            <div>{ios ? (perm ? <span className="ok">● Ativas pelo app de iPhone: tarefas com horário, remédios e comida chegam mesmo com o Dito fechado</span> : <span className="warn">Desligadas. Toque em Ativar e depois em Permitir.</span>) : push && desk ? <span className="ok">● Ativas pelo app de Mac, mesmo com a janela fechada</span> : push ? <span className="ok">● Ativas neste aparelho, mesmo com o Dito fechado</span> : perm ? <span className="warn">Só com o Dito aberto. Toque em Ativar para receber com ele fechado.</span> : <span className="muted">Desligadas neste aparelho.</span>}</div>
            {!installed && <div className="small muted">Dica: no iPhone, as notificações só funcionam com o Dito na Tela de Início.</div>}
            <div className="row">
              <button className="btn primary" onClick={async () => { if (ios) { const ok = (await askPermission()) === 'granted'; setPerm(ok); toast(ok ? 'Notificações ativas!' : 'O iPhone bloqueou. Libere em Ajustes > Notificações > Dito.'); return; } setBusy('p'); const r = desk ? ((await registerDesktop()) ? 'ok' : 'Não consegui ativar. Confira a internet.') : await enablePush(); setBusy(''); setPerm(canNotify()); setPush(desk ? pushOn() : await pushActive()); toast(r === 'ok' ? 'Notificações ativas!' : r); }} disabled={busy === 'p'}>{(ios ? perm : push) ? 'Ativar de novo' : 'Ativar notificações'}</button>
              <button className="btn" onClick={async () => { if (ios && ntfyLigado()) { notify('Dito', 'Teste: está funcionando!'); toast(await testPush()); } else if (push && !ios) toast(await testPush()); else { await askPermission(); notify('Dito', 'Teste: está funcionando!'); setPerm(canNotify()); } }}>Enviar teste</button>
            </div>
          </section>

          <section className="card col">
            <div className="row" style={{ gap: 8 }}>
              <h2 className="h2 grow">Contador no ícone</h2>
              <Help label="O que aparece no ícone do Dito?">Mostra o número de pendências direto no ícone do Dito.</Help>
            </div>
            <div className="segmentos" role="radiogroup" aria-label="Contador no ícone">
              {([
                ['atividades', 'Atividades que faltam hoje'],
                ['notificacoes', 'Notificações novas'],
                ['nao', 'Não mostrar'],
              ] as const).map(([id, nome]) => (
                <button
                  key={id}
                  type="button"
                  role="radio"
                  aria-checked={(notifPrefs.badge_icone || 'atividades') === id}
                  className={(notifPrefs.badge_icone || 'atividades') === id ? 'on' : ''}
                  onClick={() => salvarNotif({ badge_icone: id })}
                >
                  {nome}
                </button>
              ))}
            </div>
          </section>

          {ios && (
            <section className="card col">
              <div className="row" style={{ gap: 8 }}>
                <h2 className="h2 grow">Tela bloqueada e Ilha Dinâmica</h2>
                <Help label="Privacidade na Live Activity">Por padrão, a tela bloqueada e a Ilha Dinâmica mostram apenas um resumo genérico (ex.: Foco em andamento), sem gravar o título da sua tarefa. As notificações e lembretes normais continuam mostrando o texto completo.</Help>
              </div>
              <div className="small muted">
                {notifPrefs.live_activity_titulo
                  ? 'Atenção: o título da sua tarefa fica visível na tela bloqueada e na Ilha Dinâmica, podendo ser visto por pessoas próximas (respeitando também a privacidade do iOS).'
                  : 'Modo privado ativo: a tela bloqueada mostra apenas um resumo genérico, mantendo o tempo e o progresso. Suas notificações normais continuam completas.'}
              </div>
              <div className="segmentos" role="radiogroup" aria-label="Privacidade da Live Activity">
                <button
                  type="button"
                  role="radio"
                  aria-checked={!notifPrefs.live_activity_titulo}
                  className={!notifPrefs.live_activity_titulo ? 'on' : ''}
                  onClick={() => {
                    salvarNotif({ live_activity_titulo: false });
                    toast('Tela bloqueada em modo privado (resumo genérico)');
                  }}
                >
                  Resumo genérico (padrão)
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={Boolean(notifPrefs.live_activity_titulo)}
                  className={notifPrefs.live_activity_titulo ? 'on' : ''}
                  onClick={() => {
                    salvarNotif({ live_activity_titulo: true });
                    toast('Título completo liberado na Live Activity desta conta');
                  }}
                >
                  Mostrar título completo
                </button>
              </div>
            </section>
          )}

          <div className="ajuste-grade">
            <CardGrade icone="🔔" titulo="Som e destaque" resumo={notifPrefs.som === 'nenhum' ? 'Sem som' : notifPrefs.som.replace('dito-', 'Dito Sounds ')} onClick={() => setSub('som')} />
            {GRUPOS_AVISOS.map((g) => {
              const ligados = g.itens.filter((it) => notifPrefs[it.k]).length;
              return <CardGrade key={g.id} icone={g.icone} titulo={g.titulo} resumo={`${ligados} de ${g.itens.length} ligados`} onClick={() => setSub(g.id)} />;
            })}
            <CardGrade icone="🌙" titulo="Horário de silêncio" resumo={notifPrefs.silencio ? `Das ${notifPrefs.silencio_de} às ${notifPrefs.silencio_ate}` : 'Desligado'} onClick={() => setSub('silencio')} />
            {ios && <CardGrade icone="📱" titulo="Coach no iPhone (ntfy)" resumo={ntfyLigado() ? 'Ligado' : 'Desligado'} onClick={() => setSub('ntfy')} />}
          </div>
        </div>
      )}

      {aba === 'avisos' && sub && (
        <div className="col" style={{ gap: 12 }}>
          <Voltar />
          {sub === 'ntfy' && ios ? (
            <section className="card col">
              <div className="row" style={{ gap: 8 }}><h2 className="h2 grow">Coach e resumos no iPhone</h2><Help label="Por que outro app?">O app grátis ntfy entrega os avisos do coach no iPhone mesmo fechado.</Help></div>
              <div>{ntfyLigado() ? <span className="ok">● Ligado. Os avisos do servidor chegam pelo app ntfy.</span> : <span className="muted">Desligado: coach e resumos chegam só no Mac.</span>}</div>
              <ol className="small" style={{ margin: 0, paddingLeft: 18, lineHeight: 1.6 }}>
                <li><a href="https://apps.apple.com/app/id1625396347" target="_blank" rel="noreferrer">Instale o app ntfy</a> (grátis) e permita notificações.</li>
                <li>Toque em <b>Copiar meu código</b> aqui embaixo.</li>
                <li>No ntfy, toque em <b>+</b>, cole o código e toque em <b>Subscribe</b>.</li>
                <li>Volte aqui e toque em <b>Enviar teste</b>.</li>
              </ol>
              <div className="small muted" style={{ userSelect: 'all', wordBreak: 'break-all' }}>{topicoNtfy()}</div>
              <div className="row">
                <button className="btn primary" onClick={async () => { try { await navigator.clipboard.writeText(topicoNtfy()); } catch { /* o código está visível acima */ } const ok = await ligarNtfy(async (endpoint) => { const { data } = await supabase.auth.getSession(); const token = data.session?.access_token || ''; if (!token) return false; const res = await registrarDispositivoNoServidor({ endpoint, p256dh: '-', auth: '-' }, token); return res.ok; }); setPush(ok); toast(ok ? 'Código copiado! Agora cole no app ntfy.' : 'Não consegui ligar. Confira a internet.'); }}>Copiar meu código</button>
              </div>
            </section>
          ) : (
            <AjustesAvisosPainel sub={sub} />
          )}
        </div>
      )}

      {aba === 'ia' && !sub && (
        <div className="ajuste-grade">
          <CardGrade icone="✨" titulo="Jeito da IA" resumo={`${PERSONALIDADES.find((p) => p.id === ia.personalidade)?.nome.replace(/^[^\wÀ-ú]+\s*/, '') || 'Calma'} · voz ${ia.voz}`} onClick={() => setSub('jeito')} />
          <CardGrade icone="📅" titulo="Google Agenda" resumo={google.connected ? (google.error ? 'Com problema' : 'Conectado') : 'Ainda não conectado'} onClick={() => setSub('agenda')} />
          <CardGrade icone="🎙️" titulo="Siri, Claude e ChatGPT" resumo="Conectar outras IAs" onClick={() => setSub('outras-ias')} />
        </div>
      )}

      {aba === 'ia' && sub && (
        <div className="col" style={{ gap: 12 }}>
          <Voltar />
          {sub === 'jeito' && (
            <section className="card col">
              <h2 className="h2">Jeito da IA</h2>
              <div className="ajuste-item">
                <b>Personalidade</b>
                <div className="grid3">
                  {PERSONALIDADES.map((p) => (
                    <button key={p.id} type="button" className={`fonte-op ${ia.personalidade === p.id ? 'on' : ''}`} aria-pressed={ia.personalidade === p.id} onClick={() => mudarIA({ personalidade: p.id })}><b>{comIcone(p.nome)}</b><span className="small muted">{p.desc}</span></button>
                  ))}
                </div>
              </div>
              <div className="ajuste-item">
                <b>Voz da IA</b>
                <div className="col" style={{ gap: 8 }}>
                  <span className="small muted">Voz feminina</span>
                  <div className="segmentos">
                    {VOZES.filter((v) => v.genero === 'feminina').map((v) => (
                      <button key={v.id} type="button" className={ia.voz === v.id ? 'on' : ''} onClick={() => { mudarIA({ voz: v.id }); setTimeout(() => falarRoteiroPublico('amostra', 'Amostra da voz'), 50); }}>{comIcone(v.nome)}</button>
                    ))}
                  </div>
                  <span className="small muted">Voz masculina</span>
                  <div className="segmentos">
                    {VOZES.filter((v) => v.genero === 'masculina').map((v) => (
                      <button key={v.id} type="button" className={ia.voz === v.id ? 'on' : ''} onClick={() => { mudarIA({ voz: v.id }); setTimeout(() => falarRoteiroPublico('amostra', 'Amostra da voz'), 50); }}>{comIcone(v.nome)}</button>
                    ))}
                  </div>
                </div>
              </div>
              <div className="ajuste-item">
                <b>Seu jeito de falar</b>
                <div className="small muted">Ensine expressões suas, uma por linha. Ex.: "aquele negócio do Carisma = artes do Instagram do cliente Carisma".</div>
                <textarea className="input" rows={4} value={glos} onChange={(e) => setGlos(e.target.value)} placeholder="expressão = o que significa" />
                <button className="btn" style={{ alignSelf: 'flex-start' }} onClick={() => { mudarIA({ glossario: glos.trim() }); toast('Guardei. A IA vai usar isso.'); }}>Salvar</button>
              </div>
            </section>
          )}
          {sub === 'agenda' && (
            <section className="card col">
              <div className="row" style={{ gap: 8 }}><h2 className="h2 grow">Google Agenda</h2><Help label="Como funciona o Google Agenda?">O Dito lê os compromissos das agendas marcadas no seu Google e grava suas tarefas e aniversários somente em uma agenda secundária chamada "Dito".</Help></div>
              <div className="small muted">O Dito nunca altera suas agendas pessoais ou compartilhadas: apenas lê seus compromissos e sincroniza tarefas em uma agenda dedicada "Dito".</div>
              {google.connected ? (
                <>
                  <div>{google.error ? <span className="warn">Conectado, mas com aviso: {google.error}</span> : <span className="ok">Conectado{google.email ? ` como ${google.email}` : ''}</span>}</div>
                  {!google.error && <div className="small muted">{todayEvents} {todayEvents === 1 ? 'evento' : 'eventos'} hoje · {events.length} nos próximos 7 dias{google.syncedAt ? ` · atualizado às ${new Date(google.syncedAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}` : ''}</div>}
                  {google.needsCalendarConfirm && (
                    <div className="helpbox col" style={{ gap: 8 }}>
                      <div className="small">Sua agenda antiga será preservada intacta no Google Calendar. Confirme abaixo se deseja criar uma nova agenda dedicada "Dito" vinculada a esta conexão.</div>
                      <button
                        type="button"
                        className="btn primary"
                        style={{ alignSelf: 'flex-start' }}
                        disabled={busy === 'g-cal'}
                        onClick={async () => {
                          setBusy('g-cal');
                          try {
                            await confirmarNovaAgendaGoogle();
                            toast('Nova agenda dedicada "Dito" criada e vinculada!');
                          } catch (e) {
                            toast((e as Error).message || 'Não foi possível criar a nova agenda agora.');
                          } finally {
                            setBusy('');
                          }
                        }}
                      >
                        {busy === 'g-cal' ? 'Criando agenda…' : 'Criar nova agenda Dito'}
                      </button>
                    </div>
                  )}
                  <div className="row">
                    <button className="btn" onClick={async () => { setBusy('g'); await reloadGoogle(); setBusy(''); toast('Agenda atualizada'); }} disabled={busy === 'g'}>Atualizar agora</button>
                    <button className="btn ghost" onClick={() => connectGoogle({ forcarConsentimento: true }).then((r) => { if (r === 'conectado' || r === 'renovado') toast('Google Agenda reconectado!'); else if (r === 'cancelado') toast('Conexão cancelada.'); }).catch((e) => toast(e.message))}>Conectar de novo</button>
                    <button className="btn link" onClick={disconnectGoogle}>Desconectar</button>
                  </div>
                </>
              ) : (
                <button className="btn primary" style={{ alignSelf: 'flex-start' }} onClick={() => connectGoogle().then((r) => { if (r === 'conectado' || r === 'renovado') toast('Google Agenda conectado!'); else if (r === 'cancelado') toast('Conexão cancelada.'); }).catch((e) => toast(`Não deu: ${e.message}`))}>Conectar Google Agenda</button>
              )}
            </section>
          )}
          {sub === 'outras-ias' && <IAs />}
        </div>
      )}

      {aba === 'privacidade' && <AjustesPrivacidade irParaPerfil={() => setAba('perfil')} />}
      {aba === 'plano' && <MeuPlanoCard accessToken={session?.access_token} />}

      <PainelAtualizacaoApp />

      <div className="conta-rodape">
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <span className="small muted">{session?.user.email}</span>
          <button type="button" className="btn link" onClick={() => setVerDiag(!verDiag)}>{verDiag ? 'Fechar diagnóstico' : 'Diagnóstico do aparelho'}</button>
        </div>
        {verDiag && (
          <section className="card col">
            <div className="row" style={{ gap: 8 }}><h2 className="h2 grow">Está tudo funcionando?</h2><Help label="O que é este painel?">Mostra se tudo está conectado neste aparelho.</Help></div>
            <Line ok={dbOk} label="Banco de dados" detail={dbOk ? `Conectado. ${tasks.length} tarefas salvas.` : 'Sem conexão com o banco. Confira a internet.'} />
            <Line ok={realtime === 'ativo'} label="Sincronização ao vivo" detail={realtime === 'ativo' ? 'O que muda aqui aparece nos outros aparelhos na hora.' : `Estado: ${realtime}. Atualiza quando você volta ao app.`} />
            <Line ok={push} label="Notificações com o app fechado" detail={push ? (desk ? 'Ativas pelo app de Mac.' : 'Ativas neste aparelho.') : pushSupported() ? 'Toque em Ativar notificações na aba Avisos.' : 'Este navegador não aceita.'} />
            <Line ok={google.connected && !google.error} label="Google Agenda" detail={google.connected ? (google.error || `${todayEvents} eventos hoje.`) : 'Não conectado.'} />
            <Line ok={dictationSupported} label="Ditado por voz" detail={dictationSupported ? 'Toque no microfone do despejo mental e fale.' : 'Este navegador não tem ditado.'} />
            <Line ok={installed} label="Instalado como app" detail={desk ? 'App de Mac instalado.' : installed ? 'Aberto pelo ícone, como app.' : 'Aberto no navegador.'} />
          </section>
        )}
      </div>
    </>
  );
}

type PlanoUsuarioUI = {
  plano: { codigo: string; nome: string; plataformas: string[] };
  modalidadeCobranca: string;
  origem: string;
  status: string;
  cortesia: { ativa: boolean; permanente: boolean };
  vigencia: { fim: string | null; permanente: boolean; expirada: boolean };
  ferramentas: Record<string, {
    habilitada: boolean;
    visivel: boolean;
    quantidade: number | null;
    unidade: string;
    periodoRenovacao: string;
    ilimitado: boolean;
    consumo: number;
    saldoDisponivel: number | null;
  }>;
};

const NOMES_FERRAMENTA_USER: Record<string, { nome: string; desc: string; icone: string; cor: string }> = {
  ia: { nome: 'IA Coach e Assistente', desc: 'Planejamento, foco e destravar', icone: '✨', cor: '#6E8FB0' },
  voz: { nome: 'Voz natural e áudio', desc: 'Resumos falados no seu ritmo', icone: '🎵', cor: '#8C7AA8' },
  ditado: { nome: 'Ditado por voz', desc: 'Falar e virar tarefas', icone: '🎙️', cor: '#5E8C73' },
  sonhos: { nome: 'Mural de sonhos', desc: 'Metas e jornada de longo prazo', icone: '🌟', cor: '#C99A3A' },
  cuidados: { nome: 'Cuidados e remédios', desc: 'Água, pausas e lembretes', icone: '💧', cor: '#5E8C73' },
  foco: { nome: 'Foco e música', desc: 'Timer, pausas e trilhas', icone: '🎯', cor: '#6E8FB0' },
  arcade: { nome: 'Arcade e conquistas', desc: 'XP, níveis e temas', icone: '🏆', cor: '#C99A3A' },
  integracoes: { nome: 'Agenda e conexões', desc: 'Google Agenda e integrações', icone: '📅', cor: '#8A93A6' },
};

const NOME_PLATAFORMA: Record<string, string> = {
  web: 'Web',
  pwa: 'PWA',
  desktop: 'Mac',
  ios: 'iPhone',
  android: 'Android',
};

function MeuPlanoCard({ accessToken }: { accessToken?: string }) {
  const [plano, setPlano] = useState<PlanoUsuarioUI | null>(null);
  const [estado, setEstado] = useState<'carregando' | 'ok' | 'erro'>('carregando');

  useEffect(() => {
    if (!accessToken) { setEstado('erro'); return; }
    let ativo = true;
    fetch('/api/acesso', { headers: { Authorization: `Bearer ${accessToken}` } })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error('falha'))))
      .then((d) => {
        if (!ativo) return;
        if (d?.plano_efetivo) { setPlano(d.plano_efetivo); setEstado('ok'); }
        else setEstado('erro');
      })
      .catch(() => { if (ativo) setEstado('erro'); });
    return () => { ativo = false; };
  }, [accessToken]);

  const periodoRotulo = (p: string) => (p === 'diario' ? 'hoje' : p === 'mensal' ? 'no mês' : p === 'vitalicio' ? 'no total' : p);

  return (
    <div className="col" style={{ gap: 14 }}>
      <section className="card col plano-cabecalho">
        {estado === 'carregando' && <span className="small muted">Consultando seu plano atual…</span>}
        {estado === 'erro' && <span className="small muted">Não foi possível carregar seu plano agora. Tente novamente conectado à internet.</span>}
        {estado === 'ok' && plano && (
          <>
            <div className="row" style={{ justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 10 }}>
              <div className="col" style={{ gap: 4 }}>
                <span className="plano-selo">
                  <Ic e="✨" cor="var(--primary)" size={14} />
                  {plano.cortesia.ativa
                    ? (plano.cortesia.permanente ? 'Cortesia permanente' : 'Cortesia ativa')
                    : plano.modalidadeCobranca}
                </span>
                <h2 className="h2" style={{ margin: 0 }}>{plano.plano.nome}</h2>
                <span className="small muted">
                  {plano.vigencia.permanente
                    ? 'Acesso contínuo, sem vencimento'
                    : plano.vigencia.fim
                      ? `Ativo até ${new Date(plano.vigencia.fim).toLocaleDateString('pt-BR')}`
                      : 'Vigência ativa'}
                </span>
              </div>
              <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                {plano.plano.plataformas.map((p) => (
                  <span key={p} className="plano-plat-chip">{NOME_PLATAFORMA[p.toLowerCase()] || p}</span>
                ))}
              </div>
            </div>
          </>
        )}
      </section>

      {estado === 'ok' && plano && (
        <section className="card col" style={{ gap: 14 }}>
          <div className="col" style={{ gap: 2 }}>
            <h3 className="h2" style={{ margin: 0 }}>Recursos incluídos</h3>
            <span className="small muted">Acompanhe de forma simples o que está liberado na sua conta.</span>
          </div>
          <div className="plano-grid">
            {Object.entries(plano.ferramentas)
              .filter(([, f]) => f.visivel)
              .map(([k, f]) => {
                const info = NOMES_FERRAMENTA_USER[k] || { nome: k, desc: '', icone: '✨', cor: 'var(--primary)' };
                const qtd = typeof f.quantidade === 'number' && f.quantidade > 0 ? f.quantidade : null;
                const pct = !f.habilitada ? 0 : f.ilimitado ? 100 : qtd ? Math.min(100, Math.round((f.consumo / qtd) * 100)) : 100;
                const statusTexto = !f.habilitada
                  ? 'Indisponível'
                  : f.ilimitado
                    ? (f.consumo > 0 ? `${f.consumo} ${periodoRotulo(f.periodoRenovacao)} · Ilimitado` : 'Ilimitado')
                    : qtd
                      ? `${f.consumo} de ${qtd} ${periodoRotulo(f.periodoRenovacao)}`
                      : 'Liberado';
                return (
                  <div key={k} className={`plano-item ${!f.habilitada ? 'off' : ''}`}>
                    <div className="row" style={{ gap: 10, alignItems: 'center' }}>
                      <span className="plano-icone" style={{ background: `color-mix(in srgb, ${info.cor} 16%, transparent)` }}>
                        <Ic e={info.icone} cor={info.cor} size={18} />
                      </span>
                      <div className="col grow" style={{ gap: 1, minWidth: 0 }}>
                        <b className="small">{info.nome}</b>
                        {info.desc && <span className="small muted" style={{ fontSize: 12 }}>{info.desc}</span>}
                      </div>
                    </div>
                    <div className="plano-barra-trilha" aria-hidden="true">
                      <div
                        className={`plano-barra-fill ${f.ilimitado ? 'ilimitado' : ''}`}
                        style={{ width: `${pct}%`, background: info.cor }}
                      />
                    </div>
                    <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
                      <span className="small muted" style={{ fontSize: 12 }}>{statusTexto}</span>
                      {f.habilitada && <span className="plano-ativo-dot" style={{ background: info.cor }} />}
                    </div>
                  </div>
                );
              })}
          </div>
        </section>
      )}
    </div>
  );
}

function IdiomaCard() {
  const { idioma, mudarIdioma, tx } = useTx();
  return (
    <section className="card col">
      <h2 className="h2">{tx.idiomaTitulo}</h2>
      <div className="small muted">{tx.idiomaDesc}</div>
      <div className="segmentos" role="radiogroup" aria-label={tx.idiomaTitulo}>
        {IDIOMAS.map((x) => (
          <button
            key={x.id}
            type="button"
            role="radio"
            aria-checked={idioma === x.id}
            className={idioma === x.id ? 'on' : ''}
            onClick={() => { mudarIdioma(x.id); toast(`${x.nome}`); }}
          >
            {x.nome}
          </button>
        ))}
      </div>
    </section>
  );
}
