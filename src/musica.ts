// Player de música do foco: usa o player oficial do YouTube (funciona com links do YouTube e do YouTube Music).
// O player fica num cantinho da tela e continua tocando quando você troca de tela.
import { useEffect, useState } from 'react';

type YTPlayer = {
  playVideo(): void; pauseVideo(): void; nextVideo(): void; previousVideo(): void; stopVideo(): void;
  setVolume(v: number): void; getVolume(): number; seekTo(s: number, a: boolean): void;
  getCurrentTime(): number; getDuration(): number; getPlayerState(): number; setShuffle(b: boolean): void;
  getVideoData(): { title: string; author: string }; loadPlaylist(o: { list: string; listType: string; index?: number }): void;
  loadVideoById(id: string): void; destroy(): void;
};
declare global { interface Window { YT?: { Player: new (el: HTMLElement, o: unknown) => YTPlayer }; onYouTubeIframeAPIReady?: () => void } }

export type Playlist = { nome: string; list: string | null; v: string | null };
const KEY = 'tempus.musica';
export function lerMusica(): { playlists: Playlist[]; volume: number } {
  try { return { playlists: [], volume: 60, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { return { playlists: [], volume: 60 }; }
}
export function gravarMusica(p: Partial<ReturnType<typeof lerMusica>>) { localStorage.setItem(KEY, JSON.stringify({ ...lerMusica(), ...p })); window.dispatchEvent(new Event('tempus-musica')); }

// Aceita: music.youtube.com/playlist?list=…, youtube.com/watch?v=…&list=…, youtu.be/…
export function lerLink(txt: string): Playlist | null {
  try {
    const u = new URL(txt.trim());
    if (!/youtube\.com$|youtu\.be$/.test(u.hostname.replace(/^www\.|^m\./, '').replace(/^music\./, ''))) return null;
    const list = u.searchParams.get('list');
    const v = u.hostname.endsWith('youtu.be') ? u.pathname.slice(1) : u.searchParams.get('v');
    if (!list && !v) return null;
    return { nome: '', list, v };
  } catch { return null; }
}

let player: YTPlayer | null = null;
// Segundo plano (app do iPhone): o iOS pausa o vídeo quando o app fecha ou a tela bloqueia.
// Se a pessoa queria a música tocando, damos play de novo na hora (o app tem áudio em segundo plano ligado).
let querTocar = false;
let pausaMinha = 0;
let tentativas = 0;
function retomar() {
  if (!player || !querTocar || Date.now() - pausaMinha < 1500) return;
  if (player.getPlayerState?.() === 1) { tentativas = 0; return; }
  if (tentativas++ > 6) return;
  try { player.playVideo(); } catch { /* player ainda carregando */ }
  setTimeout(retomar, 700);
}
let escondeuEm = 0;
const aoEsconder = () => { if (document.hidden) escondeuEm = Date.now(); tentativas = 0; setTimeout(retomar, 250); };
document.addEventListener('visibilitychange', aoEsconder);
window.addEventListener('pagehide', aoEsconder);
// Pausa logo depois de fechar o app = foi o iOS: retoma. Pausa pela tela bloqueada depois disso = foi a pessoa: respeita.
function aoPausar() {
  if (!querTocar) return;
  if (document.hidden && Date.now() - escondeuEm < 4000) { tentativas = 0; setTimeout(retomar, 300); }
  else if (Date.now() - pausaMinha > 1500) querTocar = false;
}
let pronto: Promise<void> | null = null;
let erro = '';
function carregarApi() {
  if (pronto) return pronto;
  pronto = new Promise((ok) => {
    if (window.YT?.Player) return ok();
    window.onYouTubeIframeAPIReady = () => ok();
    const s = document.createElement('script'); s.src = 'https://www.youtube.com/iframe_api'; document.head.appendChild(s);
  });
  return pronto;
}
function caixa() {
  let el = document.getElementById('tempus-musica');
  if (!el) { el = document.createElement('div'); el.id = 'tempus-musica'; el.innerHTML = '<div id="tempus-musica-player"></div>'; document.body.appendChild(el); }
  return el;
}

export async function tocar(p: Playlist) {
  erro = '';
  querTocar = true;
  await carregarApi();
  const vol = lerMusica().volume;
  const carregar = () => {
    if (p.list) player!.loadPlaylist({ list: p.list, listType: 'playlist', index: 0 });
    else if (p.v) player!.loadVideoById(p.v);
    player!.setVolume(vol);
  };
  caixa().classList.add('ativo');
  if (player) { carregar(); return; }
  await new Promise<void>((ok) => {
    player = new window.YT!.Player(document.getElementById('tempus-musica-player')!, {
      width: 200, height: 112,
      playerVars: { autoplay: 1, playsinline: 1, rel: 0, modestbranding: 1 },
      events: {
        onReady: () => { carregar(); ok(); },
        onError: (e: { data: number }) => { erro = e.data === 101 || e.data === 150 ? 'Essa música não deixa tocar fora do YouTube. Pulei para a próxima.' : 'Não consegui tocar esse item.'; if (p.list) player?.nextVideo(); avisar(); },
        onStateChange: (e: { data: number }) => { if (e.data === 2) aoPausar(); if (e.data === 1) querTocar = true; avisar(); },
      },
    });
  });
}
const avisar = () => window.dispatchEvent(new Event('tempus-musica'));
export const controles = {
  play: () => { querTocar = true; player?.playVideo(); }, pausa: () => { querTocar = false; pausaMinha = Date.now(); player?.pauseVideo(); }, proxima: () => player?.nextVideo(), anterior: () => player?.previousVideo(),
  volume: (v: number) => { player?.setVolume(v); gravarMusica({ volume: v }); }, ir: (s: number) => player?.seekTo(s, true),
  aleatorio: (b: boolean) => player?.setShuffle(b),
  parar: () => { querTocar = false; pausaMinha = Date.now(); player?.stopVideo(); document.getElementById('tempus-musica')?.classList.remove('ativo'); avisar(); },
};

export type EstadoMusica = { ativo: boolean; tocando: boolean; titulo: string; autor: string; tempo: number; duracao: number; volume: number; erro: string };
function ler(): EstadoMusica {
  const ativo = Boolean(player) && Boolean(document.getElementById('tempus-musica')?.classList.contains('ativo'));
  if (!player || !ativo) return { ativo: false, tocando: false, titulo: '', autor: '', tempo: 0, duracao: 0, volume: lerMusica().volume, erro };
  let d = { title: '', author: '' }; try { d = player.getVideoData() || d; } catch { /* ainda carregando */ }
  return { ativo, tocando: player.getPlayerState?.() === 1, titulo: d.title, autor: d.author, tempo: player.getCurrentTime?.() || 0, duracao: player.getDuration?.() || 0, volume: player.getVolume?.() ?? lerMusica().volume, erro };
}
export function useMusica() {
  const [e, setE] = useState<EstadoMusica>(ler);
  useEffect(() => {
    const on = () => setE(ler());
    const i = setInterval(on, 500);
    window.addEventListener('tempus-musica', on);
    return () => { clearInterval(i); window.removeEventListener('tempus-musica', on); };
  }, []);
  return e;
}
