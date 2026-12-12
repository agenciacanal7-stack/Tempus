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
import { intervaloAgua, DIAS_SEMANA, nomeDias } from '../cuidados';
import { usePrefs } from '../prefs';
import { Help } from '../components/Help';
import { askPermission, canNotify, notify } from '../notify';
import { supabase } from '../supabase';
import { toast } from '../components/Toast';
import { IAs } from '../components/IAs';
import { isDesktop, registerDesktop } from '../desktop';
import { FONTES, useLeitura, type Leitura } from '../leitura';
import { PERSONALIDADES, VOZES, useIAConfig, falar } from '../ia';
import { MASCOTES, MascoteSVG, useMascote } from '../components/Mascote';
import { useSloganAnimado } from '../components/SloganAnimado';
import { SONS_CONCLUIR, lerSom, mudarSom } from '../sons';
import { estiloIcone, ESTILOS_ICONE, Icon, type EstiloIcone } from '../components/Icon';
import { CORES_ICONE, lerCorIcone, mudarCorIcone, type CorIcone } from '../iconeApp';
import { TELAS, GRUPO_INFO, useNav } from '../navegacao';
import { abrirTour } from '../components/Tour';
import { HorariosPicker } from '../components/HoraPicker';
import { AjustesAgua, AjustesAvisos } from '../components/AjustesExtras';
import { abrirCheckIn } from '../components/CheckIn';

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
  const [aba, setAbaState] = useState<string>(() => localStorage.getItem('tempus.ajustes') || 'personalizar');
  const setAba = (a: string) => { setAbaState(a); localStorage.setItem('tempus.ajustes', a); window.scrollTo(0, 0); };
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
  const { mascote, mudar: mudarMascote } = useMascote();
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
  return (
    <>
      <Titulo id="ajustes" />

      <div className="pills" role="tablist">
        {[['personalizar', 'Personalizar'], ['rotina', 'Rotina e cuidados'], ['avisos', 'Notificações'], ['conexoes', 'Conexões e IAs'], ['conta', 'Conta e diagnóstico']].map(([id, n]) => (
          <button key={id} role="tab" aria-selected={aba === id} className={`btn ${aba === id ? 'primary' : 'ghost'}`} style={{ minHeight: 40, padding: '6px 14px', borderRadius: 999 }} onClick={() => setAba(id)}>{n}</button>
        ))}
      </div>

      {aba === 'personalizar' && (<>
      <section className="card col">
        <h2 className="h2">Você</h2>
        <form className="row" onSubmit={async (e) => { e.preventDefault(); await setName(nm); toast('Nome salvo'); }}>
          <label className="col grow">Como quer ser chamado<input className="input" value={nm} onChange={(e) => setNm(e.target.value)} placeholder="Seu nome" /></label>
          <button className="btn primary" style={{ alignSelf: 'flex-end' }}>Salvar</button>
        </form>
      </section>

      <section className="card col">
        <h2 className="h2">Menu</h2>
        <b>Quantas telas mostrar</b>
        <div className="segmentos">{([['simples', 'Simples (Mais telas fechado)'], ['completo', 'Completo (Mais telas aberto)']] as const).map(([m, n]) => <button key={m} type="button" className={nav.modo === m ? 'on' : ''} onClick={() => mudarNav({ modo: m })}>{n}</button>)}</div>
        <b>Menu principal (toque para pôr ou tirar, quantas quiser)</b>
        <div className="segmentos">
          {TELAS.filter((t) => t.id !== 'ajustes').map((t) => <button key={t.id} type="button" className={nav.favoritos.includes(t.id) ? 'on' : ''} style={{ borderColor: GRUPO_INFO[t.grupo].cor }} onClick={() => alternarFavorito(t.id)}>{nav.favoritos.includes(t.id) ? '★ ' : '☆ '}{t.name}</button>)}
        </div>
        <div className="small muted">As outras telas continuam em "Mais telas". No iPhone, as 4 primeiras do menu vão para a barra de baixo.</div>
        <div className="row" style={{ gap: 8 }}>
          <button className="btn ghost" onClick={abrirTour}><Ic e="🧭" /> Ver o tour de novo</button>
          <button className="btn ghost" onClick={abrirCheckIn}><Ic e="☀️" /> Fazer o check-in do dia</button>
        </div>
      </section>

      <section className="card col">
        <h2 className="h2">Aparência</h2>
        <div className="grid3">
          {(Object.keys(PALETTES) as ThemeId[]).filter((id) => !TEMAS_LOJA.some((x) => x.id === id) || comprados.includes(id)).flatMap((id) => (['claro', 'escuro'] as Mode[]).map((m) => {
            const p = PALETTES[id][m];
            const on = settings.theme === id && (settings.auto_mode || settings.mode === m);
            return (
              <button key={id + m} onClick={() => saveSettings({ theme: id, mode: m, auto_mode: false })} aria-pressed={on}
                style={{ background: p.bg, color: p.text, border: `2px solid ${on ? p.primary : p.line}`, borderRadius: 18, padding: 14, textAlign: 'left', display: 'flex', flexDirection: 'column', gap: 8 }}>
                <b>{THEME_NAMES[id]}</b><span style={{ fontSize: 14, color: p.muted }}>{m === 'claro' ? 'Claro' : 'Escuro'}</span>
                <span style={{ display: 'flex', gap: 6 }}>{[p.primary, p.accent, p.soft, p.card].map((c) => <i key={c} style={{ width: 22, height: 22, borderRadius: 99, background: c, border: `1px solid ${p.line}` }} />)}</span>
              </button>
            );
          }))}
        </div>
        <label className="row"><input type="checkbox" checked={settings.auto_mode} onChange={(e) => saveSettings({ auto_mode: e.target.checked })} style={{ width: 22, height: 22 }} />Escurecer sozinho à noite (das 19h às 6h)</label>
        <label className="row"><input type="checkbox" checked={settings.sounds} onChange={(e) => saveSettings({ sounds: e.target.checked })} style={{ width: 22, height: 22 }} />Sons suaves ao concluir</label>
        {settings.sounds && <div className="segmentos">{SONS_CONCLUIR.map((x) => <button key={x.id} type="button" className={som === x.id ? 'on' : ''} onClick={() => { mudarSom(x.id); setSom(x.id); }}>{x.nome}</button>)}</div>}
      </section>

      <section className="card col">
        <h2 className="h2">Mascote e ícones</h2>
        <div className="grid3">
          {MASCOTES.map((m) => (
            <button key={m.id} type="button" className={`fonte-op ${mascote === m.id ? 'on' : ''}`} aria-pressed={mascote === m.id} onClick={() => mudarMascote(m.id)} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              {m.id !== 'nenhum' ? <MascoteSVG id={m.id} size={44} /> : <span style={{ width: 44, textAlign: 'center', fontSize: 24 }}>∅</span>}
              <span className="col" style={{ gap: 2 }}><b>{m.nome}</b><span className="small muted">{m.desc}</span></span>
            </button>
          ))}
        </div>
        <b>Estilo dos ícones</b>
        <div className="segmentos">{ESTILOS_ICONE.map(([id, n]) => <button key={id} type="button" className={icones === id ? 'on' : ''} onClick={() => { localStorage.setItem('tempus.icones', id); setIcones(id); window.dispatchEvent(new Event('tempus-leitura')); window.dispatchEvent(new Event('tempus-nav')); }}><span style={{ display: 'inline-flex', gap: 4, alignItems: 'center' }}>{n}</span></button>)}</div>
        <div className="row" style={{ gap: 12 }}>{['hoje', 'tarefas', 'ia', 'foco', 'cuidados', 'arcade'].map((n) => <Icon key={n + icones} name={n} size={26} color="var(--primary)" />)}</div>
        <b>Cor do ícone do app</b>
        <span className="small muted">No iPhone, muda o ícone na tela inicial; no navegador, muda o ícone da aba.</span>
        <div className="row" style={{ gap: 10 }}>
          {CORES_ICONE.map((c) => (
            <button
              key={c.id}
              type="button"
              className={`fonte-op ${corIcone === c.id ? 'on' : ''}`}
              aria-pressed={corIcone === c.id}
              onClick={async () => {
                setCorIcone(c.id);
                const ok = await mudarCorIcone(c.id);
                toast(ok ? `Ícone: ${c.nome}` : 'Salvo na aba (atualize o app do iPhone para trocar na tela inicial)');
              }}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 8, padding: '8px 12px', width: 'auto' }}
            >
              <img src={`/icones/${c.id}.png`} alt="" width={28} height={28} style={{ borderRadius: 7, display: 'block', border: '1px solid var(--line)' }} />
              <span className="small" style={{ fontWeight: 700 }}>{c.nome}</span>
            </button>
          ))}
        </div>
        <b>Formato dos botões</b>
        <Seg k="botoes" op={[['suave', 'Suave'], ['redondo', 'Redondo'], ['quadrado', 'Quadrado']]} />
        <b>Tamanho dos botões</b>
        <Seg k="tamanhoBotao" op={[['normal', 'Normal'], ['grande', 'Grande (mais fácil de tocar)']]} />
      </section>

      <section className="card col">
        <h2 className="h2">Leitura</h2>
        <p className="small muted">Deixe o texto do jeito que fica mais fácil para você ler. Vale só para este aparelho.</p>
        <b>Fonte</b>
        <div className="grid2">
          {FONTES.map((f) => (
            <button key={f.id} type="button" className={`fonte-op ${leitura.fonte === f.id ? 'on' : ''}`} aria-pressed={leitura.fonte === f.id} onClick={() => mudar({ fonte: f.id })} style={{ fontFamily: f.css }}>
              <b>{f.nome}</b><span className="small muted">{f.desc}</span>
            </button>
          ))}
        </div>
        <b>Tamanho da letra</b>
        <Seg k="tamanho" op={[['p', 'Pequena'], ['m', 'Normal'], ['g', 'Grande'], ['gg', 'Bem grande']]} />
        <b>Espaço entre letras e linhas</b>
        <Seg k="espaco" op={[['normal', 'Normal'], ['amplo', 'Mais espaçado']]} />
        <b>Densidade das listas</b>
        <Seg k="densidade" op={[['arejado', 'Arejado'], ['normal', 'Normal'], ['compacto', 'Compacto']]} />
        <b>Movimento</b>
        <Seg k="movimento" op={[['normal', 'Transições suaves'], ['reduzido', 'Sem animação']]} />
        <b>Slogan abaixo da logo</b>
        <div className="segmentos">
          <button type="button" className={sloganAnimado ? 'on' : ''} onClick={() => mudarSlogan(true)}>Animado</button>
          <button type="button" className={!sloganAnimado ? 'on' : ''} onClick={() => mudarSlogan(false)}>Sempre visível</button>
        </div>
        <label className="row"><input type="checkbox" checked={leitura.regua} onChange={(e) => mudar({ regua: e.target.checked })} style={{ width: 22, height: 22 }} />Régua de leitura: destaca a linha onde você está</label>
        <label className="row"><input type="checkbox" checked={leitura.contagem} onChange={(e) => mudar({ contagem: e.target.checked })} style={{ width: 22, height: 22 }} />Mostrar quantas tarefas faltam (desligado deixa a tela mais leve)</label>
      </section>

      </>)}

      {aba === 'rotina' && (<>
      <section className="card col">
        <h2 className="h2">Ritmo do dia</h2>
        <label className="row">Limite de tarefas por dia <input className="input" style={{ width: 90 }} type="number" min={1} value={settings.daily_limit} onChange={(e) => saveSettings({ daily_limit: num(e.target.value, 1) })} /></label>
        <label className="row">Avisar de hiperfoco depois de <input className="input" style={{ width: 90 }} type="number" min={15} step={15} value={settings.hyperfocus_min} onChange={(e) => saveSettings({ hyperfocus_min: num(e.target.value, 15) })} /> min</label>
      </section>

      <AjustesAgua />

      <section className="card col">
        <div className="row" style={{ gap: 8 }}><h2 className="h2 grow">Remédios</h2><Help label="Como funcionam os remédios?">Cadastre cada remédio com a dose e os horários. Eles aparecem separados em Hoje, com o botão Tomei, e o Dito avisa na hora.</Help></div>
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
        <div className="small muted">{notifPrefs.remedio_lembrete ? `Avisa na hora e repete a cada ${notifPrefs.remedio_intervalo || 5} min até você tocar em Tomei, no Mac ou no iPhone. Marcou em um, para nos dois.` : 'Avisa só uma vez, na hora.'}</div>
      </section>

      <section className="card col">
        <div className="row" style={{ gap: 8 }}><h2 className="h2 grow">Comida</h2><Help label="Lembrete de comer">Toque em + horário para adicionar e no × para tirar. Sem horários, o lembrete fica desligado.</Help></div>
        <div className="col" style={{ gap: 6 }}>Comer nos horários<HorariosPicker value={settings.meal_times.split(',').map((x) => x.trim()).filter((x) => /^\d{1,2}:\d{2}$/.test(x))} onChange={(v) => saveSettings({ meal_times: v.join(', ') })} /></div>
      </section>

      </>)}

      {aba === 'avisos' && (<>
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
          <button className="btn primary" onClick={async () => { try { await navigator.clipboard.writeText(topicoNtfy()); } catch { /* o código está visível acima */ } const ok = await ligarNtfy(async (endpoint) => !(await supabase.from('push_subscriptions').upsert({ endpoint, p256dh: '-', auth: '-', tz: Intl.DateTimeFormat().resolvedOptions().timeZone }, { onConflict: 'endpoint' })).error); setPush(ok); toast(ok ? 'Código copiado! Agora cole no app ntfy.' : 'Não consegui ligar. Confira a internet.'); }}>Copiar meu código</button>
        </div>
      </section>
      )}

      <AjustesAvisos />
      </>)}

      {aba === 'conexoes' && (<>
      <section className="card col">
        <h2 className="h2">Jeito da IA</h2>
        <b>Personalidade</b>
        <div className="grid3">
          {PERSONALIDADES.map((p) => (
            <button key={p.id} type="button" className={`fonte-op ${ia.personalidade === p.id ? 'on' : ''}`} aria-pressed={ia.personalidade === p.id} onClick={() => mudarIA({ personalidade: p.id })}><b>{comIcone(p.nome)}</b><span className="small muted">{p.desc}</span></button>
          ))}
        </div>
        <b>Voz</b>
        <div className="segmentos">
          {VOZES.map((v) => <button key={v.id} type="button" className={ia.voz === v.id ? 'on' : ''} onClick={() => { mudarIA({ voz: v.id }); setTimeout(() => falar('Oi! É assim que eu vou falar com você.'), 50); }}>{comIcone(v.nome)}</button>)}
        </div>
        <b>Seu jeito de falar</b>
        <div className="small muted">Ensine expressões suas, uma por linha. Ex.: "aquele negócio do Carisma = artes do Instagram do cliente Carisma".</div>
        <textarea className="input" rows={4} value={glos} onChange={(e) => setGlos(e.target.value)} placeholder="expressão = o que significa" />
        <button className="btn" style={{ alignSelf: 'flex-start' }} onClick={() => { mudarIA({ glossario: glos.trim() }); toast('Guardei. A IA vai usar isso.'); }}>Salvar</button>
      </section>
      <section className="card col">
        <div className="row" style={{ gap: 8 }}><h2 className="h2 grow">Google Agenda</h2><Help label="Como funciona o Google Agenda?">Seus eventos do Google aparecem no Hoje, na Agenda e no aviso de próximo compromisso. Tarefas com horário vão para uma agenda chamada Dito no seu Google. Assim, o que o Gemini marcar no Google também aparece aqui.</Help></div>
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
          <>
            <div className="muted">Ainda não conectado.</div>
            <button className="btn primary" style={{ alignSelf: 'flex-start' }} onClick={() => connectGoogle().catch((e) => toast(`Não deu: ${e.message}`))}>Conectar Google Agenda</button>
          </>
        )}
      </section>

      <IAs />
      </>)}

      {aba === 'conta' && (<>
      <section className="card col">
        <div className="row" style={{ gap: 8 }}><h2 className="h2 grow">Está tudo funcionando?</h2><Help label="O que é este painel?">Um raio-x do Dito neste aparelho. Se algo tiver um ponto de exclamação, a linha diz o que fazer.</Help></div>
        <Line ok={dbOk} label="Banco de dados" detail={dbOk ? `Conectado. ${tasks.length} tarefas salvas.` : 'Sem conexão com o banco. Confira a internet.'} />
        <Line ok={realtime === 'ativo'} label="Sincronização ao vivo" detail={realtime === 'ativo' ? 'O que muda aqui aparece nos outros aparelhos na hora.' : `Estado: ${realtime}. Atualiza quando você volta ao app.`} />
        <Line ok={push} label="Notificações com o app fechado" detail={push ? (desk ? 'Ativas pelo app de Mac.' : 'Ativas neste aparelho.') : pushSupported() ? 'Toque em Ativar notificações acima.' : 'Este navegador não aceita. No Mac use o Safari pelo Dock; no iPhone, a Tela de Início.'} />
        <Line ok={google.connected && !google.error} label="Google Agenda" detail={google.connected ? (google.error || `${todayEvents} eventos hoje.`) : 'Não conectado.'} />
        <Line ok={dictationSupported} label="Ditado por voz" detail={dictationSupported ? 'Toque no microfone do despejo mental e fale.' : 'Este navegador não tem ditado. Use o microfone do teclado.'} />
        <Line ok={installed} label="Instalado como app" detail={desk ? 'App de Mac instalado.' : installed ? 'Aberto pelo ícone, como app.' : 'Aberto no navegador. Mac: Safari › Arquivo › Adicionar ao Dock. iPhone: Compartilhar › Adicionar à Tela de Início.'} />
      </section>

      <section className="card row">
        <span className="grow muted">Conta: {session?.user.email}</span>
        <button className="btn ghost" onClick={() => supabase.auth.signOut()}>Sair</button>
      </section>
      </>)}

    </>
  );
}
