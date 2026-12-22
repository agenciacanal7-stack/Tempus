import { useEffect, useState } from 'react';
import { useTempus } from '../store';
import { useAlertas, destaque, relogio, type Destaque } from '../alertas';
import { CANAL_MINI_CONTAGEM, CHAVE_MINI_DESTAQUE, fecharJanelaContagem } from '../desktop';
import { salvarItemConta } from '../storageConta';

type PayloadMini = {
  chave: string;
  titulo: string;
  hora: string;
  inicio: number;
  fim: number;
  foco: boolean;
  atualizadoEm?: number;
};

function lerDestaqueSalvo(): PayloadMini | null {
  try {
    const bruto = localStorage.getItem(CHAVE_MINI_DESTAQUE);
    if (!bruto) return null;
    const p = JSON.parse(bruto) as Partial<PayloadMini>;
    if (!p || typeof p.chave !== 'string' || typeof p.inicio !== 'number' || typeof p.fim !== 'number') return null;
    return {
      chave: p.chave,
      titulo: typeof p.titulo === 'string' ? p.titulo : 'Foco',
      hora: typeof p.hora === 'string' ? p.hora : '',
      inicio: p.inicio,
      fim: p.fim,
      foco: Boolean(p.foco),
      atualizadoEm: typeof p.atualizadoEm === 'number' ? p.atualizadoEm : undefined,
    };
  } catch {
    return null;
  }
}

// Janelinha flutuante do Mac (#contagem-mini): lê direto o estado publicado pela janela principal
// (funciona mesmo sem sessão em memória na 2ª WebView), com opções de minimizar e fechar.
export function ContagemMini() {
  const { tasks, session, loading } = useTempus();
  const alertas = useAlertas();
  const [agora, setAgora] = useState(Date.now());
  const [remoto, setRemoto] = useState<PayloadMini | null>(() => lerDestaqueSalvo());
  const [minimizada, setMinimizada] = useState(false);
  const [demorou, setDemorou] = useState(false);

  useEffect(() => {
    document.documentElement.classList.add('modo-mini');
    const id = setInterval(() => setAgora(Date.now()), 1000);
    const timeoutDemora = setTimeout(() => setDemorou(true), 3000);

    const onStorage = (e: StorageEvent) => {
      if (e.key === CHAVE_MINI_DESTAQUE) setRemoto(lerDestaqueSalvo());
    };
    window.addEventListener('storage', onStorage);

    let bc: BroadcastChannel | null = null;
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        bc = new BroadcastChannel(CANAL_MINI_CONTAGEM);
        bc.onmessage = (ev) => {
          const d = ev.data as PayloadMini | null;
          if (!d) { setRemoto(null); return; }
          if (typeof d.chave === 'string' && typeof d.inicio === 'number' && typeof d.fim === 'number') {
            setRemoto(d);
          }
        };
      }
    } catch { /* ignora */ }

    return () => {
      clearInterval(id);
      clearTimeout(timeoutDemora);
      window.removeEventListener('storage', onStorage);
      try { bc?.close(); } catch { /* ignora */ }
    };
  }, []);

  const direto: Destaque | null = session ? destaque(tasks, alertas, agora) : null;
  const c: Destaque | null = remoto
    ? {
        chave: remoto.chave,
        titulo: remoto.titulo,
        hora: remoto.hora,
        inicio: remoto.inicio,
        fim: remoto.fim,
        foco: remoto.foco,
        falta: remoto.fim - agora,
      }
    : direto;

  // Sem contagem por um tempo (tarefa feita, apagada ou passou): fecha sozinha.
  useEffect(() => {
    if ((loading && !remoto) || c) return;
    const id = setTimeout(() => fecharJanelaContagem(), 15000);
    return () => clearTimeout(id);
  }, [loading, !!c, !!remoto]); // eslint-disable-line react-hooks/exhaustive-deps

  const fechar = () => {
    if (c) salvarItemConta('tempus.mini.fechada', c.chave);
    fecharJanelaContagem();
  };

  if (!c) {
    return (
      <div className="mini-contagem calmo" data-tauri-drag-region>
        <div className="mini-linha" data-tauri-drag-region>
          <span className="mini-ponto" aria-hidden="true" data-tauri-drag-region />
          <span className="mini-titulo" data-tauri-drag-region>
            {demorou ? 'Aguardando contagem ativa…' : 'Carregando a contagem…'}
          </span>
          <button
            type="button"
            className="mini-fechar"
            aria-label="Fechar a janelinha"
            title="Fechar (a contagem continua no app)"
            onClick={fechar}
          >
            ✕
          </button>
        </div>
      </div>
    );
  }

  const min = c.falta / 60000;
  const nivel = c.foco ? 'calmo' : c.falta <= 0 ? 'agora' : min <= 10 ? 'urgente' : min <= 30 ? 'perto' : 'calmo';
  const duracao = Math.max(1, c.fim - c.inicio);
  const pct = Math.min(100, Math.max(0, ((agora - c.inicio) / duracao) * 100));
  const textoRelogio = c.falta > 0 ? relogio(c.falta) : c.foco ? 'Tempo!' : 'Agora!';

  if (minimizada) {
    return (
      <div className={`mini-contagem minimizada ${nivel}`} data-tauri-drag-region>
        <div className="mini-linha" data-tauri-drag-region>
          <span className="mini-ponto" aria-hidden="true" data-tauri-drag-region />
          <span className="mini-relogio-compacto" data-tauri-drag-region>{textoRelogio}</span>
          <span className="mini-acoes">
            <button
              type="button"
              className="mini-fechar"
              aria-label="Expandir a janelinha"
              title="Expandir contagem"
              onClick={() => setMinimizada(false)}
            >
              □
            </button>
            <button
              type="button"
              className="mini-fechar"
              aria-label="Fechar a janelinha"
              title="Fechar (a contagem continua no app e na barra de menus)"
              onClick={fechar}
            >
              ✕
            </button>
          </span>
        </div>
      </div>
    );
  }

  return (
    <div className={`mini-contagem ${nivel}`} data-tauri-drag-region>
      <div className="mini-linha" data-tauri-drag-region>
        <span className="mini-ponto" aria-hidden="true" data-tauri-drag-region />
        <span className="mini-titulo" data-tauri-drag-region>{c.titulo}{c.hora ? ` · ${c.foco ? 'até ' : ''}${c.hora}` : ''}</span>
        <span className="mini-acoes">
          <button
            type="button"
            className="mini-fechar"
            aria-label="Minimizar a janelinha"
            title="Minimizar (a contagem continua ativa)"
            onClick={() => setMinimizada(true)}
          >
            —
          </button>
          <button
            type="button"
            className="mini-fechar"
            aria-label="Fechar a janelinha"
            title="Fechar (a contagem continua no app e na barra de menus)"
            onClick={fechar}
          >
            ✕
          </button>
        </span>
      </div>
      <div className="mini-relogio" data-tauri-drag-region>{textoRelogio}</div>
      <span className="contagem-barra mini-barra-progresso" data-tauri-drag-region><span style={{ width: `${pct}%` }} /></span>
    </div>
  );
}
