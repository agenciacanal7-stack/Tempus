import { useCallback, useEffect, useState } from 'react';
import { supabase } from './supabase';
import { useTempus, openTasks, doneToday, type Task } from './store';
import { addDays, today, ymd } from './dates';
import { reacoesTexto } from './components/FimDoDia';
import { ansiedadeTexto } from './components/Ansiedade';
import { lerItemConta, salvarItemConta, obterUidStorageConta, obterGeracaoStorageConta } from './storageConta';
import { resumoDiaLocal, suportaResumoLocal } from './resumoDiaLocal';

// Tudo o que é "IA do Dito" no app: preferências, retrato do dia, chamada ao assistente e voz.

export type Personalidade = 'calma' | 'animada' | 'direta';
export type IAConfig = { personalidade: Personalidade; glossario: string; voz: string; vozNatural: boolean };
const PADRAO: IAConfig = { personalidade: 'calma', glossario: '', voz: 'Sulafat', vozNatural: true };
export const PERSONALIDADES: { id: Personalidade; nome: string; desc: string }[] = [
  { id: 'calma', nome: '🌿 Calma', desc: 'Acolhedora e tranquila' },
  { id: 'animada', nome: '☀️ Animada', desc: 'Calorosa, com energia' },
  { id: 'direta', nome: '🎯 Direta', desc: 'Curta e prática' },
];
const ESTILO_VOZ: Record<string, string> = {
  calma: 'acolhedora, calma e próxima, conversando com naturalidade e pausas suaves',
  animada: 'calorosa, animada e sorridente, próxima e com energia boa',
  direta: 'clara, amigável e segura, em ritmo firme e sem pressa',
};
export const VOZES: { id: string; nome: string; genero: 'feminina' | 'masculina' }[] = [
  { id: 'Sulafat', nome: 'Calorosa', genero: 'feminina' },
  { id: 'Vindemiatrix', nome: 'Gentil', genero: 'feminina' },
  { id: 'Aoede', nome: 'Leve', genero: 'feminina' },
  { id: 'Achird', nome: 'Amigável', genero: 'masculina' },
  { id: 'Puck', nome: 'Animada', genero: 'masculina' },
  { id: 'Charon', nome: 'Informativa', genero: 'masculina' },
];

export function lerIA(): IAConfig {
  try { return { ...PADRAO, ...JSON.parse(lerItemConta('tempus.ia') || '{}') }; } catch { return PADRAO; }
}
export function useIAConfig() {
  const [c, setC] = useState<IAConfig>(lerIA);
  useEffect(() => {
    const on = () => setC(lerIA());
    window.addEventListener('tempus-ia', on);
    window.addEventListener('tempus-conta-mudou', on);
    return () => {
      window.removeEventListener('tempus-ia', on);
      window.removeEventListener('tempus-conta-mudou', on);
    };
  }, []);
  const mudar = (p: Partial<IAConfig>) => { salvarItemConta('tempus.ia', JSON.stringify({ ...lerIA(), ...p })); window.dispatchEvent(new Event('tempus-ia')); };
  return { ia: c, mudar };
}

// Retrato curto do que está acontecendo, para a IA entender o contexto.
export function retrato(tasks: Task[], events: { date: string; time?: string | null; end?: string | null; title: string }[]) {
  const d0 = today();
  const d7 = ymd(addDays(new Date(), 7));
  const linha = (t: Task) => `[${t.id}] ${t.title}${t.due_date ? ` · ${t.due_date}${t.due_time ? ' ' + t.due_time.slice(0, 5) : ''}` : ' · sem data'}${t.minutes ? ` · ${t.minutes}min` : ''}${t.priority && t.priority !== 'normal' ? ` · ${t.priority}` : ''}${t.list && t.list !== 'Geral' ? ` · lista ${t.list}` : ''}${t.postponed ? ` · adiada ${t.postponed}x` : ''}${t.repeat ? ` · repete ${t.repeat}` : ''}${t.notes ? ` · notas: ${t.notes.slice(0, 120)}` : ''}`;
  const abertas = openTasks(tasks).filter((t) => !t.due_date || t.due_date <= d7).slice(0, 120).map(linha);
  const feitas = doneToday(tasks).map((t) => `✓ ${t.title}`);
  const semana = tasks.filter((t) => t.done_at && t.done_at.slice(0, 10) >= ymd(addDays(new Date(), -7))).map((t) => `✓ ${t.done_at?.slice(0, 10)} ${t.title}`).slice(0, 60);
  const agenda = events.filter((e) => e.date >= d0 && e.date <= d7).map((e) => `${e.date} ${e.time || 'dia todo'}${e.end ? '-' + e.end : ''} compromisso: ${e.title}`).slice(0, 80);
  return `TAREFAS ABERTAS:\n${abertas.join('\n') || '(nenhuma)'}\n\nFEITAS HOJE:\n${feitas.join('\n') || '(nada ainda)'}\n\nFEITAS NOS ÚLTIMOS 7 DIAS:\n${semana.join('\n') || '(nada)'}\n\nAGENDA (próximos 7 dias):\n${agenda.join('\n') || '(nada)'}`;
}

export type Mudanca = { id: string; data: string; hora: string; titulo: string; motivo: string };
export type Nova = { titulo: string; data: string; hora: string; duracao_min: number; repetir: string };
export type RespostaIA = { origem?: 'local'; vozPublica?: boolean; texto: string; carga: string; mudancas: Mudanca[]; novas: Nova[]; subtarefas: string[]; perguntas: { pergunta: string; opcoes: string[] }[]; escolha: string; titulo: string; sonhos?: { titulo: string; horizonte: string; porque: string }[]; sugestoes?: { titulo: string; categoria: string; quando: string; porque: string }[]; achados?: string[]; desenho?: string; imagem?: string; _ms?: number };

export async function token() { const { data } = await supabase.auth.getSession(); return data.session?.access_token || ''; }

// Memória privada local do Dito: preservada integralmente no aparelho e separada do envio a fornecedores externos.
export function lerMemoriaPrivada() {
  return {
    glossario: lerIA().glossario,
    reacoes: reacoesTexto(),
    ansiedade: ansiedadeTexto(),
  };
}

export function useAssistente() {
  const { tasks, events, settings, name, xpEvents, session, tasksLoaded } = useTempus();
  const { ia } = useIAConfig();
  // Contexto operacional mínimo do dia para o assistente, sem enviar dados sensíveis/pessoais extras (como nascimento, ansiedade ou memória privada).
  const aguaTexto = () => { try { const a = JSON.parse(lerItemConta('tempus.agua.hoje') || 'null'); if (!a || a.dia !== today() || !a.meta) return ''; return `\nÁGUA HOJE: bebeu ${a.ml} ml de uma meta de ${a.meta} ml (bebe em recipiente de ${a.recipiente} ml)${a.ultimo ? `, último gole às ${new Date(a.ultimo).toTimeString().slice(0, 5)}` : ', nada registrado ainda'}. Se fizer sentido, lembre com leveza e realismo.`; } catch { return ''; } };
  const hojeExtra = () => {
    const d0 = today(); const agoraHM = new Date().toTimeString().slice(0, 5);
    const passou = events.filter((e) => e.date === d0 && (!e.time || e.time <= agoraHM)).map((e) => `${e.time || 'dia todo'} ${e.title}`);
    const vem = events.filter((e) => e.date === d0 && e.time && e.time > agoraHM).map((e) => `${e.time} ${e.title}`);
    const pts = xpEvents.filter((e) => new Date(e.created_at).toDateString() === new Date().toDateString()).map((e) => `${new Date(e.created_at).toTimeString().slice(0, 5)} ${e.reason} (+${e.points})`);
    return `\n\nAGORA SÃO ${agoraHM}.\nCOMPROMISSOS DE HOJE QUE JÁ ACONTECERAM (conte como vividos/feitos):\n${passou.join('\n') || '(nenhum)'}\nCOMPROMISSOS DE HOJE QUE AINDA VÃO ACONTECER:\n${vem.join('\n') || '(nenhum)'}\nTUDO QUE DEU PONTOS HOJE (tarefas, foco, cuidados, pausas, coisas fora do plano):\n${pts.slice(0, 60).join('\n') || '(nada)'}${aguaTexto()}`;
  };
  return useCallback(async (acao: string, entrada = '', audioBlob?: Blob | null): Promise<RespostaIA> => {
    const agora = new Date();
    const uid = obterUidStorageConta();
    const geracao = obterGeracaoStorageConta();
    const valido = () => !!uid && session?.user.id === uid && obterUidStorageConta() === uid && obterGeracaoStorageConta() === geracao;
    if (!valido()) throw new Error('Sessão indisponível.');
    const accessToken = await token();
    if (!accessToken || !valido()) throw new Error('Sessão indisponível.');
    const respostaLocal = (vozPublica = false): RespostaIA => {
      if (!valido() || !suportaResumoLocal(acao)) throw new Error('Sessão indisponível.');
      if (!tasksLoaded && acao !== 'frase_agora') throw new Error('Seus itens ainda estão carregando. Tente novamente em instantes.');
      return { origem: 'local', vozPublica, texto: resumoDiaLocal(acao, tasks, events, agora, entrada), carga: 'nao_se_aplica', mudancas: [], novas: [], subtarefas: [], perguntas: [], escolha: '', titulo: '' };
    };
    if (suportaResumoLocal(acao) && !audioBlob) {
      const consulta = await fetch('/api/assistente', {
        method: 'POST', cache: 'no-store',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
        body: JSON.stringify({ acao: 'disponibilidade_resumo' }),
      });
      const modo = await consulta.json().catch(() => ({}));
      if (!valido()) throw new Error('Sessão indisponível.');
      if (!consulta.ok) throw new Error(modo.erro || 'Não foi possível verificar a disponibilidade do resumo.');
      if (modo.modo === 'local') return respostaLocal(modo.vozPublica === true);
      if (modo.modo !== 'externo') throw new Error('Não foi possível verificar a privacidade do resumo.');
    }
    const body: Record<string, unknown> = {
      acao,
      entrada,
      contexto: retrato(tasks, events) + hojeExtra(),
      nome: name,
      personalidade: ia.personalidade,
      limite: settings.daily_limit,
      hoje_local: today(),
      hora_local: `${String(agora.getHours()).padStart(2, '0')}:${String(agora.getMinutes()).padStart(2, '0')}`,
      fuso: Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/Sao_Paulo',
    };
    if (audioBlob && audioBlob.size > 200 && audioBlob.size <= 3_200_000) {
      const buf = new Uint8Array(await audioBlob.arrayBuffer());
      let s = '';
      for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
      body.audio = btoa(s);
      body.mime = audioBlob.type || 'audio/webm';
    }
    if (!valido()) throw new Error('Sessão indisponível.');
    const r = await fetch('/api/assistente', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
      body: JSON.stringify(body),
    });
    const j = await r.json().catch(() => ({}));
    if (!valido()) throw new Error('Sessão indisponível.');
    if (!r.ok && r.status === 403 && j.codigo === 'ia_privacidade_bloqueada' && suportaResumoLocal(acao) && !audioBlob) return respostaLocal();
    if (!r.ok) throw new Error(j.codigo === 'ia_privacidade_bloqueada' ? 'Este recurso precisa de IA externa com privacidade verificada. Seus dados não foram enviados ao provedor.' : j.erro || `Erro ${r.status}`);
    return j as RespostaIA;
  }, [tasks, events, xpEvents, settings.daily_limit, name, ia.personalidade, session?.user.id, tasksLoaded]);
}

// Voz exclusivamente natural do Gemini; não usa sintetizador do aparelho.
// O áudio continua tocando ao trocar de tela; o mini player (components/MiniPlayer) controla.
export type EstadoAudio = { titulo: string; texto: string; estado: 'preparando' | 'tocando' | 'pausado' | 'fim'; tipo: 'natural'; tempo: number; duracao: number } | null;
let tocando: HTMLAudioElement | null = null;
let geracaoAudio = 0;
let audio: EstadoAudio = null;
const ouvintes = new Set<() => void>();
const avisar = (n: EstadoAudio) => { audio = n; ouvintes.forEach((f) => f()); };
export function useAudio() {
  const [, set] = useState(0);
  useEffect(() => { const f = () => set((x) => x + 1); ouvintes.add(f); return () => { ouvintes.delete(f); }; }, []);
  return audio;
}
export const audioAtual = () => audio;
export function pararVoz() { geracaoAudio++; tocando?.pause(); tocando = null; avisar(null); }
if (typeof window !== 'undefined') window.addEventListener('tempus-conta-mudou', pararVoz);
export async function pausarVoz() {
  if (!audio || !tocando) return;
  const el = tocando;
  if (audio.estado === 'fim') el.currentTime = 0;
  if (el.paused || audio.estado === 'fim') {
    try {
      await el.play();
      if (tocando === el && audio) avisar({ ...audio, estado: 'tocando', tempo: el.currentTime });
    } catch {
      if (tocando === el && audio) avisar({ ...audio, estado: 'pausado' });
    }
  } else {
    el.pause();
    avisar({ ...audio, estado: 'pausado' });
  }
}
export function pularVoz(seg: number, absoluto = false) {
  if (!tocando || !audio) return;
  tocando.currentTime = Math.max(0, Math.min(tocando.duration || 0, absoluto ? seg : tocando.currentTime + seg));
  avisar({ ...audio, tempo: tocando.currentTime });
}
// Tira do texto qualquer indicação de cena ("(voz calma)", "[pausa]", "*sorrindo*", "Tom: ...") para a voz ler só o que importa.
export function textoParaFalar(t: string) {
  return t.replace(/\[[^\]]*\]/g, ' ').replace(/\*[^*]*\*/g, ' ')
    .replace(/\((?=[^)]*\b(voz|tom|fale|falando|pausa|sussurr|calm|suave|amig|animad|sorri|respira fundo\)))[^)]*\)/gi, ' ')
    .replace(/^\s*(tom|voz|estilo|narrador|locutor|instru[çc][ãa]o)\s*:[^\n]*\n?/gim, '')
    .replace(/\s{2,}/g, ' ').trim();
}
export type MomentoVoz = 'manha' | 'tarde' | 'noite' | 'amostra';
export function momentoVozAgora(): MomentoVoz {
  const h = new Date().getHours();
  return h >= 18 ? 'noite' : h >= 12 ? 'tarde' : 'manha';
}
export function falarRoteiroPublico(momento: MomentoVoz, titulo = 'Áudio motivacional do Dito') {
  return falarRequest('', titulo, momento);
}
export function falar(textoOriginal: string, titulo = 'Áudio do Dito') {
  return falarRequest(textoOriginal, titulo);
}
async function falarRequest(textoOriginal: string, titulo: string, momento?: MomentoVoz): Promise<boolean> {
  pararVoz();
  const minhaGeracao = geracaoAudio;
  const uid = obterUidStorageConta();
  const geracao = obterGeracaoStorageConta();
  const vigente = () => !!uid && geracaoAudio === minhaGeracao && obterUidStorageConta() === uid && obterGeracaoStorageConta() === geracao;
  if (!uid) return false;
  const texto = momento ? 'Mensagem motivacional do Dito' : textoParaFalar(textoOriginal) || textoOriginal;
  const c = lerIA();
  const estilo = ESTILO_VOZ[c.personalidade] || ESTILO_VOZ.calma;
  avisar({ titulo, texto, estado: 'preparando', tipo: 'natural', tempo: 0, duracao: 0 });
  let ultimoErro = '';
  try {
    const accessToken = await token();
    if (!vigente()) return false;
    if (!accessToken) throw new Error('Sessão indisponível.');
    const body = momento ? { roteiro_publico: momento, voz: c.voz } : { texto, voz: c.voz, estilo };
    const r = await fetch('/api/voz', { method: 'POST', cache: 'no-store', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (!vigente()) return false;
    if (r.ok && j.audio && j.mime === 'audio/wav' && (!momento || j.origem === 'publico')) {
      const el = new Audio(`data:${j.mime};base64,${j.audio}`);
      tocando = el;
      el.ontimeupdate = () => { if (vigente() && tocando === el && audio) avisar({ ...audio, tempo: el.currentTime, duracao: el.duration || 0 }); };
      el.onloadedmetadata = () => { if (vigente() && tocando === el && audio) avisar({ ...audio, duracao: el.duration || 0 }); };
      el.onended = () => { if (vigente() && tocando === el && audio) avisar({ ...audio, estado: 'fim', tempo: el.duration || 0 }); };
      el.onerror = () => { if (vigente() && tocando === el) { pararVoz(); window.dispatchEvent(new CustomEvent('tempus-toast', { detail: { text: 'Não foi possível reproduzir o áudio. Tente novamente.' } })); } };
      avisar({ titulo, texto: momento && typeof j.texto === 'string' ? j.texto : texto, estado: 'tocando', tipo: 'natural', tempo: 0, duracao: 0 });
      try { await el.play(); } catch {
        // Safari/iPhone pode exigir outro toque quando a geração termina.
        if (vigente() && tocando === el && audio) avisar({ ...audio, estado: 'pausado' });
      }
      return vigente();
    }
    ultimoErro = j.erro || '';
  } catch { /* não repetir automaticamente chamadas de voz ou consumir outra cota */ }
  if (!vigente()) return false;
  avisar(null);
  window.dispatchEvent(new CustomEvent('tempus-toast', { detail: { text: ultimoErro || 'Nosso guia de voz está descansando agora. Depois ele volta.' } }));
  return false;
}
