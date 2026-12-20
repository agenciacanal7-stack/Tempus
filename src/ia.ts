import { useCallback, useEffect, useState } from 'react';
import { supabase } from './supabase';
import { useTempus, openTasks, doneToday, type Task } from './store';
import { addDays, today, ymd } from './dates';
import { reacoesTexto } from './components/FimDoDia';
import { ansiedadeTexto } from './components/Ansiedade';
import { lerItemConta, salvarItemConta } from './storageConta';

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
export type RespostaIA = { texto: string; carga: string; mudancas: Mudanca[]; novas: Nova[]; subtarefas: string[]; perguntas: { pergunta: string; opcoes: string[] }[]; escolha: string; titulo: string; sonhos?: { titulo: string; horizonte: string; porque: string }[]; sugestoes?: { titulo: string; categoria: string; quando: string; porque: string }[]; achados?: string[]; desenho?: string; imagem?: string; _ms?: number };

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
  const { tasks, events, settings, name, xpEvents } = useTempus();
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
    const r = await fetch('/api/assistente', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await token()}` },
      body: JSON.stringify(body),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.erro || `Erro ${r.status}`);
    return j as RespostaIA;
  }, [tasks, events, xpEvents, settings.daily_limit, name, ia.personalidade]);
}

// Voz: tenta a voz natural do Gemini; se não der, usa a voz do aparelho em português.
// O áudio continua tocando ao trocar de tela; o mini player (components/MiniPlayer) controla.
export type EstadoAudio = { titulo: string; texto: string; estado: 'preparando' | 'tocando' | 'pausado' | 'fim'; tipo: 'natural' | 'aparelho'; tempo: number; duracao: number } | null;
let tocando: HTMLAudioElement | null = null;
let audio: EstadoAudio = null;
const ouvintes = new Set<() => void>();
const avisar = (n: EstadoAudio) => { audio = n; ouvintes.forEach((f) => f()); };
export function useAudio() {
  const [, set] = useState(0);
  useEffect(() => { const f = () => set((x) => x + 1); ouvintes.add(f); return () => { ouvintes.delete(f); }; }, []);
  return audio;
}
export const audioAtual = () => audio;
export function pararVoz() { tocando?.pause(); tocando = null; window.speechSynthesis?.cancel(); avisar(null); }
export function pausarVoz() {
  if (!audio) return;
  if (audio.estado === 'fim') { if (tocando) { tocando.currentTime = 0; tocando.play(); avisar({ ...audio, estado: 'tocando', tempo: 0 }); } else falar(audio.texto, audio.titulo); return; }
  if (audio.tipo === 'natural' && tocando) { if (tocando.paused) tocando.play(); else tocando.pause(); }
  else if (speechSynthesis.paused) speechSynthesis.resume(); else speechSynthesis.pause();
  avisar({ ...audio, estado: audio.estado === 'pausado' ? 'tocando' : 'pausado' });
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
export async function falar(textoOriginal: string, titulo = 'Áudio do Dito'): Promise<'natural' | 'aparelho'> {
  pararVoz();
  const texto = textoParaFalar(textoOriginal) || textoOriginal;
  const c = lerIA();
  // Sempre a voz da IA (nunca a voz robótica do aparelho), no tom da personalidade escolhida.
  const estilo = ESTILO_VOZ[c.personalidade] || ESTILO_VOZ.calma;
  avisar({ titulo, texto, estado: 'preparando', tipo: 'natural', tempo: 0, duracao: 0 });
  let ultimoErro = '';
  for (let tentativa = 0; tentativa < 2; tentativa++) {
    let r: Response;
    let j: { audio?: string; mime?: string; erro?: string; detalhes?: string[] } = {};
    try {
      r = await fetch('/api/voz', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await token()}` }, body: JSON.stringify({ texto, voz: c.voz, estilo }) });
      j = await r.json().catch(() => ({}));
    } catch { continue; }
    if (!audio || audio.texto !== texto) return 'natural';
    if (r.ok && j.audio && audio.estado === 'preparando') {
      const el = new Audio(`data:${j.mime};base64,${j.audio}`);
      tocando = el;
      el.ontimeupdate = () => { if (tocando === el && audio) avisar({ ...audio, tempo: el.currentTime, duracao: el.duration || 0 }); };
      el.onloadedmetadata = () => { if (tocando === el && audio) avisar({ ...audio, duracao: el.duration || 0 }); };
      el.onended = () => { if (tocando === el && audio) avisar({ ...audio, estado: 'fim', tempo: el.duration || 0 }); };
      avisar({ titulo, texto, estado: 'tocando', tipo: 'natural', tempo: 0, duracao: 0 });
      try {
        await el.play();
      } catch {
        // Safari/iPhone pode bloquear autoplay depois da espera pela IA: deixa o play pronto no player.
        if (tocando === el && audio) avisar({ ...audio, estado: 'pausado' });
      }
      return 'natural';
    }
    ultimoErro = j.erro || '';
    if (r.status === 429 || r.status === 401) break;
  }
  if (audio?.texto === texto) avisar(null);
  window.dispatchEvent(new CustomEvent('tempus-toast', { detail: { text: ultimoErro || 'Nosso guia de voz está descansando agora. Depois ele volta.' } }));
  return 'natural';
}
