import { isIOSApp, topicoNtfy, ntfyLigado, ligarNtfy } from '../ios';
import { Ic, comIcone } from '../components/Ic';
import { Titulo } from '../components/Titulo';
import { useEffect, useState } from 'react';
import { connectGoogle } from '../google';
import { enablePush, pushActive, pushSupported, testPush } from '../push';
import { dictationSupported } from '../components/Mic';
import { useTempus } from '../store';
import { PALETTES, THEME_NAMES, TEMAS_LOJA, type Mode, type ThemeId } from '../themes';
import { useItens } from '../itens';
import { DIAS_SEMANA, nomeDias } from '../cuidados';
import { usePrefs } from '../prefs';
import { Help } from '../components/Help';
import { askPermission, canNotify, notify } from '../notify';
import { supabase } from '../supabase';
import { toast } from '../components/Toast';
import { IAs } from '../components/IAs';
import { isDesktop, registerDesktop } from '../desktop';
import { FONTES, useLeitura, type Leitura } from '../leitura';
import { PERSONALIDADES, VOZES, useIAConfig, falar } from '../ia';
import { useSloganAnimado } from '../components/SloganAnimado';
import { SONS_CONCLUIR, lerSom, mudarSom } from '../sons';
import { estiloIcone, ESTILOS_ICONE, Icon, type EstiloIcone } from '../components/Icon';
import { CORES_ICONE, lerCorIcone, mudarCorIcone, type CorIcone } from '../iconeApp';
import { TELAS, GRUPO_INFO, useNav } from '../navegacao';
import { abrirTour } from '../components/Tour';
import { HorariosPicker } from '../components/HoraPicker';
import { AjustesAgua, AjustesAvisos, Bloco } from '../components/AjustesExtras';
import { abrirCheckIn } from '../components/CheckIn';

const ABAS = [
  ['visual', 'Visual', 'Deixe o Dito leve para os seus olhos.'],
  ['rotina', 'Minha rotina', 'Água, remédios e horários de comer.'],
  ['avisos', 'Avisos', 'Você escolhe o que lembra sem te assustar.'],
  ['ia', 'IA e Agenda', 'Jeito do coach, Google Agenda e outras IAs.'],
] as const;

function abaInicial(): string {
  const s = localStorage.getItem('tempus.ajustes') || 'visual';
  if (s === 'personalizar' || s === 'conta') return 'visual';
  if (s === 'conexoes') return 'ia';
  return ABAS.some(([id]) => id === s) ? s : 'visual';
}

export function Ajustes() {
  const { settings, saveSettings, session, name, setName, google, events, reloadGoogle, disconnectGoogle, dbOk, realtime, tasks } = useTempus();
  const { prefs: { notif: notifPrefs }, salvarNotif } = usePrefs();
  const [perm, setPerm] = useState(canNotify());
  const [push, setPush] = useState(false);
  const [nm, setNm] = useState(name);
  const [busy, setBusy] = useState('');
  useEffect(() => { if (isDesktop()) setPush(localStorage.getItem('tempus.push') === '1'); else pushActive().then(setPush); }, []);
  useEffect(() => { setNm(name); }, [name]);
  const desk = isDesktop();
  const ios = isIOSApp();
  const [aba, setAbaState] = useState<string>(abaInicial);
  const setAba = (a: string) => { setAbaState(a); localStorage.setItem('tempus.ajustes', a); window.scrollTo(0, 0); };
  const [blocoVisual, setBlocoVisual] = useState<string | null>(null);
  const [blocoRotina, setBlocoRotina] = useState<string | null>(null);
  const [blocoIA, setBlocoIA] = useState<string | null>('jeito');
  const [verConta, setVerConta] = useState(false);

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
  const somNome = SONS_CONCLUIR.find((s) => s.id === som)?.nome || 'Gota';
  const comidas = settings.meal_times.split(',').map((x) => x.trim()).filter((x) => /^\d{1,2}:\d{2}$/.test(x));
  const subt = ABAS.find(([id]) => id === aba)?.[2] || '';

  return (
    <>
      <Titulo id="ajustes" />
      <div className="small muted" style={{ marginTop: -10 }}>{subt}</div>

      <div className="segmentos" role="tablist" aria-label="Partes dos ajustes">
        {ABAS.map(([id, n]) => (
          <button key={id} type="button" role="tab" aria-selected={aba === id} className={aba === id ? 'on' : ''} onClick={() => setAba(id)}>{n}</button>
        ))}
      </div>

      {aba === 'visual' && (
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

          <Bloco id="nome" aberto={blocoVisual} abrir={setBlocoVisual} titulo="Como você quer ser chamado?" resumo={name || 'Sem nome salvo'}>
            <div className="row">
              <input className="input grow" value={nm} onChange={(e) => setNm(e.target.value)} placeholder="Seu nome ou apelido" />
              <button className="btn" onClick={() => { setName(nm.trim()); toast('Nome salvo'); }}>Salvar</button>
            </div>
          </Bloco>

          <Bloco id="aparencia" aberto={blocoVisual} abrir={setBlocoVisual} titulo="Aparência" resumo={`${THEME_NAMES[settings.theme].split(' (')[0]} · ${settings.auto_mode ? 'Automático à noite' : modoAtual === 'claro' ? 'Claro' : 'Escuro'}`}>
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
          </Bloco>

          <Bloco id="leitura" aberto={blocoVisual} abrir={setBlocoVisual} titulo="Leitura" resumo={`${fonteAtual.nome} · ${tamNome}`}>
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
            <div className="ajuste-item">
              <b>Tamanho da letra</b>
              <Seg k="tamanho" op={[['p', 'Pequena'], ['m', 'Normal'], ['g', 'Grande'], ['gg', 'Bem grande']]} />
            </div>
            <div className="ajuste-item">
              <b>Espaço entre letras e linhas</b>
              <Seg k="espaco" op={[['normal', 'Normal'], ['amplo', 'Mais espaçado']]} />
            </div>
            <div className="ajuste-item">
              <b>Densidade das listas</b>
              <Seg k="densidade" op={[['arejado', 'Arejado'], ['normal', 'Normal'], ['compacto', 'Compacto']]} />
            </div>
            <div className="ajuste-item">
              <b>Movimento</b>
              <Seg k="movimento" op={[['normal', 'Transições suaves'], ['reduzido', 'Sem animação']]} />
            </div>
            <div className="ajuste-item">
              <label className="row"><input type="checkbox" checked={leitura.regua} onChange={(e) => mudar({ regua: e.target.checked })} style={{ width: 22, height: 22 }} />Régua de leitura: destaca a linha onde você está</label>
              <label className="row"><input type="checkbox" checked={leitura.contagem} onChange={(e) => mudar({ contagem: e.target.checked })} style={{ width: 22, height: 22 }} />Mostrar quantas tarefas faltam (desligado deixa a tela mais leve)</label>
            </div>
          </Bloco>

          <Bloco id="icones" aberto={blocoVisual} abrir={setBlocoVisual} titulo="Ícones, botões e slogan" resumo={`Ícone ${corNome} · ${sloganAnimado ? 'Slogan animado' : 'Slogan fixo'}`}>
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
            <div className="ajuste-item">
              <b>Formato dos botões</b>
              <Seg k="botoes" op={[['suave', 'Suave'], ['redondo', 'Redondo'], ['quadrado', 'Quadrado']]} />
            </div>
            <div className="ajuste-item">
              <b>Tamanho dos botões</b>
              <Seg k="tamanhoBotao" op={[['normal', 'Normal'], ['grande', 'Grande (mais fácil de tocar)']]} />
            </div>
            <div className="ajuste-item">
              <b>Slogan abaixo da logo</b>
              <div className="segmentos">
                <button type="button" className={sloganAnimado ? 'on' : ''} onClick={() => mudarSlogan(true)}>Animado</button>
                <button type="button" className={!sloganAnimado ? 'on' : ''} onClick={() => mudarSlogan(false)}>Sempre visível</button>
              </div>
            </div>
          </Bloco>

          <Bloco id="sons" aberto={blocoVisual} abrir={setBlocoVisual} titulo="Sons ao concluir" resumo={settings.sounds ? comIcone(somNome) : 'Desligado'}>
            <label className="row"><input type="checkbox" checked={settings.sounds} onChange={(e) => saveSettings({ sounds: e.target.checked })} style={{ width: 22, height: 22 }} />Tocar som suave ao concluir tarefa</label>
            {settings.sounds && <div className="segmentos">{SONS_CONCLUIR.map((x) => <button key={x.id} type="button" className={som === x.id ? 'on' : ''} onClick={() => { mudarSom(x.id); setSom(x.id); }}>{comIcone(x.nome)}</button>)}</div>}
          </Bloco>

          <Bloco id="menu" aberto={blocoVisual} abrir={setBlocoVisual} titulo="Menu e início" resumo={`${nav.favoritos.length} telas no menu principal`}>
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
          </Bloco>
        </div>
      )}

      {aba === 'rotina' && (
        <div className="col" style={{ gap: 12 }}>
          <Bloco id="ritmo" aberto={blocoRotina} abrir={setBlocoRotina} titulo="Ritmo do dia" resumo={`Até ${settings.daily_limit} tarefas · hiperfoco ${settings.hyperfocus_min} min`}>
            <label className="row">Limite de tarefas por dia <input className="input" style={{ width: 90 }} type="number" min={1} value={settings.daily_limit} onChange={(e) => saveSettings({ daily_limit: num(e.target.value, 1) })} /></label>
            <label className="row">Avisar de hiperfoco depois de <input className="input" style={{ width: 90 }} type="number" min={15} step={15} value={settings.hyperfocus_min} onChange={(e) => saveSettings({ hyperfocus_min: num(e.target.value, 15) })} /> min</label>
          </Bloco>

          <AjustesAgua aberto={blocoRotina} abrir={setBlocoRotina} />

          <Bloco id="remedios" aberto={blocoRotina} abrir={setBlocoRotina} titulo="Remédios" resumo={(settings.remedios || []).length ? `${settings.remedios.length} cadastrado(s)` : 'Nenhum cadastrado'}>
            <div className="row" style={{ gap: 8 }}><span className="small muted grow">Aparecem separados em Hoje, com o botão Tomei.</span><Help label="Como funcionam os remédios?">Cadastre cada remédio com a dose e os horários. O Dito avisa na hora e pode repetir até você marcar Tomei.</Help></div>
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
          </Bloco>

          <Bloco id="comida" aberto={blocoRotina} abrir={setBlocoRotina} titulo="Comida" resumo={comidas.length ? comidas.join(', ') : 'Desligado'}>
            <div className="row" style={{ gap: 8 }}><span className="small muted grow">Toque em + horário para adicionar e no × para tirar.</span><Help label="Lembrete de comer">Sem horários, o lembrete fica desligado.</Help></div>
            <HorariosPicker value={comidas} onChange={(v) => saveSettings({ meal_times: v.join(', ') })} />
          </Bloco>
        </div>
      )}

      {aba === 'avisos' && (
        <div className="col" style={{ gap: 12 }}>
          <section className="card col">
            <div className="row" style={{ gap: 8 }}><h2 className="h2 grow">Notificações</h2><Help label="Como recebo notificações?">No Mac: no Safari, use Arquivo e depois Adicionar ao Dock. No iPhone: no Safari, toque em Compartilhar e depois em Adicionar à Tela de Início. Abra o Dito por esse ícone e ative aqui.</Help></div>
            <div>{ios ? (perm ? <span className="ok">● Ativas pelo app de iPhone: tarefas com horário, remédios e comida chegam mesmo com o Dito fechado</span> : <span className="warn">Desligadas. Toque em Ativar e depois em Permitir.</span>) : push && desk ? <span className="ok">● Ativas pelo app de Mac, mesmo com a janela fechada</span> : push ? <span className="ok">● Ativas neste aparelho, mesmo com o Dito fechado</span> : perm ? <span className="warn">Só com o Dito aberto. Toque em Ativar para receber com ele fechado.</span> : <span className="muted">Desligadas neste aparelho.</span>}</div>
            {!installed && <div className="small muted">Dica: no iPhone, as notificações só funcionam com o Dito na Tela de Início.</div>}
            <div className="row">
              <button className="btn primary" onClick={async () => { if (ios) { const ok = (await askPermission()) === 'granted'; setPerm(ok); toast(ok ? 'Notificações ativas!' : 'O iPhone bloqueou. Libere em Ajustes > Notificações > Dito.'); return; } setBusy('p'); const r = desk ? ((await registerDesktop(async (endpoint) => !(await supabase.from('push_subscriptions').upsert({ endpoint, p256dh: '-', auth: '-', tz: Intl.DateTimeFormat().resolvedOptions().timeZone }, { onConflict: 'endpoint' })).error)) ? 'ok' : 'Não consegui ativar. Confira a internet.') : await enablePush(); setBusy(''); setPerm(canNotify()); setPush(desk ? localStorage.getItem('tempus.push') === '1' : await pushActive()); toast(r === 'ok' ? 'Notificações ativas!' : r); }} disabled={busy === 'p'}>{(ios ? perm : push) ? 'Ativar de novo' : 'Ativar notificações'}</button>
              <button className="btn" onClick={async () => { if (ios && ntfyLigado()) { notify('Dito', 'Teste: está funcionando!'); toast(await testPush()); } else if (push && !ios) toast(await testPush()); else { await askPermission(); notify('Dito', 'Teste: está funcionando!'); setPerm(canNotify()); } }}>Enviar teste</button>
            </div>
          </section>

          {ios && (
            <section className="card col">
              <div className="row" style={{ gap: 8 }}><h2 className="h2 grow">Coach e resumos no iPhone</h2><Help label="Por que outro app?">Sem a conta paga da Apple, o servidor não consegue mandar avisos direto para o Dito. O app grátis ntfy faz essa ponte: coach, bom dia, fim do dia, água e revisão chegam por ele, mesmo com tudo fechado. Tocar no aviso abre o Dito.</Help></div>
              <div>{ntfyLigado() ? <span className="ok">● Ligado. Os avisos do servidor chegam pelo app ntfy.</span> : <span className="muted">Desligado: coach e resumos chegam só no Mac.</span>}</div>
              <ol className="small" style={{ margin: 0, paddingLeft: 18, lineHeight: 1.6 }}>
                <li><a href="https://apps.apple.com/app/id1625396347" target="_blank" rel="noreferrer">Instale o app ntfy</a> (grátis) e permita notificações.</li>
                <li>Toque em <b>Copiar meu código</b> aqui embaixo.</li>
                <li>No ntfy, toque em <b>+</b>, cole o código e toque em <b>Subscribe</b>.</li>
                <li>Volte aqui e toque em <b>Enviar teste</b> lá em cima.</li>
              </ol>
              <div className="small muted" style={{ userSelect: 'all', wordBreak: 'break-all' }}>{topicoNtfy()}</div>
              <div className="row">
                <button className="btn" onClick={async () => { try { await navigator.clipboard.writeText(topicoNtfy()); } catch { /* o código está visível acima */ } const ok = await ligarNtfy(async (endpoint) => !(await supabase.from('push_subscriptions').upsert({ endpoint, p256dh: '-', auth: '-', tz: Intl.DateTimeFormat().resolvedOptions().timeZone }, { onConflict: 'endpoint' })).error); setPush(ok); toast(ok ? 'Código copiado! Agora cole no app ntfy.' : 'Não consegui ligar. Confira a internet.'); }}>Copiar meu código</button>
              </div>
            </section>
          )}

          <AjustesAvisos />
        </div>
      )}

      {aba === 'ia' && (
        <div className="col" style={{ gap: 12 }}>
          <Bloco id="jeito" aberto={blocoIA} abrir={setBlocoIA} titulo="Jeito da IA" resumo={`${PERSONALIDADES.find((p) => p.id === ia.personalidade)?.nome.replace(/^[^\wÀ-ú]+\s*/, '') || 'Calma'} · voz ${ia.voz}`}>
            <div className="ajuste-item">
              <b>Personalidade</b>
              <div className="grid3">
                {PERSONALIDADES.map((p) => (
                  <button key={p.id} type="button" className={`fonte-op ${ia.personalidade === p.id ? 'on' : ''}`} aria-pressed={ia.personalidade === p.id} onClick={() => mudarIA({ personalidade: p.id })}><b>{comIcone(p.nome)}</b><span className="small muted">{p.desc}</span></button>
                ))}
              </div>
            </div>
            <div className="ajuste-item">
              <b>Voz</b>
              <div className="segmentos">
                {VOZES.map((v) => <button key={v.id} type="button" className={ia.voz === v.id ? 'on' : ''} onClick={() => { mudarIA({ voz: v.id }); setTimeout(() => falar('Oi! É assim que eu vou falar com você.'), 50); }}>{comIcone(v.nome)}</button>)}
              </div>
            </div>
            <div className="ajuste-item">
              <b>Seu jeito de falar</b>
              <div className="small muted">Ensine expressões suas, uma por linha. Ex.: "aquele negócio do Carisma = artes do Instagram do cliente Carisma".</div>
              <textarea className="input" rows={4} value={glos} onChange={(e) => setGlos(e.target.value)} placeholder="expressão = o que significa" />
              <button className="btn" style={{ alignSelf: 'flex-start' }} onClick={() => { mudarIA({ glossario: glos.trim() }); toast('Guardei. A IA vai usar isso.'); }}>Salvar</button>
            </div>
          </Bloco>

          <Bloco id="agenda" aberto={blocoIA} abrir={setBlocoIA} titulo="Google Agenda" resumo={google.connected ? (google.error ? 'Com problema' : `Conectado${google.email ? ` (${google.email})` : ''}`) : 'Ainda não conectado'}>
            <div className="row" style={{ gap: 8 }}><span className="small muted grow">Seus eventos do Google aparecem no Hoje e na Agenda.</span><Help label="Como funciona o Google Agenda?">Tarefas com horário vão para uma agenda chamada Dito no seu Google. Assim, o que o Gemini marcar no Google também aparece aqui.</Help></div>
            {google.connected ? (
              <>
                <div>{google.error ? <span className="warn">Conectado, mas com problema: {google.error}</span> : <span className="ok">● Conectado{google.email ? ` como ${google.email}` : ''}</span>}</div>
                {!google.error && <div className="small muted">{todayEvents} {todayEvents === 1 ? 'evento' : 'eventos'} hoje · {events.length} nos próximos 7 dias{google.syncedAt ? ` · atualizado às ${new Date(google.syncedAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}` : ''}</div>}
                <div className="row">
                  <button className="btn" onClick={async () => { setBusy('g'); await reloadGoogle(); setBusy(''); toast('Agenda atualizada'); }} disabled={busy === 'g'}>Atualizar agora</button>
                  <button className="btn ghost" onClick={() => connectGoogle().catch((e) => toast(e.message))}>Conectar de novo</button>
                  <button className="btn link" onClick={disconnectGoogle}>Desconectar</button>
                </div>
              </>
            ) : (
              <button className="btn primary" style={{ alignSelf: 'flex-start' }} onClick={() => connectGoogle().catch((e) => toast(`Não deu: ${e.message}`))}>Conectar Google Agenda</button>
            )}
          </Bloco>

          <Bloco id="outras-ias" aberto={blocoIA} abrir={setBlocoIA} titulo="Conectar Siri, Claude ou ChatGPT" resumo="Só precisa configurar uma vez">
            <IAs />
          </Bloco>
        </div>
      )}

      <div className="conta-rodape">
        <div className="row" style={{ gap: 10 }}>
          <span className="small muted grow">Conta: {session?.user.email}</span>
          <button type="button" className="btn link" onClick={() => setVerConta(!verConta)}>{verConta ? 'Fechar diagnóstico' : 'Diagnóstico do aparelho'}</button>
          <button type="button" className="btn ghost" onClick={() => supabase.auth.signOut()}>Sair</button>
        </div>
        {verConta && (
          <section className="card col">
            <div className="row" style={{ gap: 8 }}><h2 className="h2 grow">Está tudo funcionando?</h2><Help label="O que é este painel?">Um raio-x do Dito neste aparelho. Se algo tiver um ponto de exclamação, a linha diz o que fazer.</Help></div>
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
