import { useEffect, useState } from 'react';
import { useTempus } from '../store';
import { useAlertas, destaque, relogio } from '../alertas';
import { fecharJanelaContagem } from '../desktop';
import { salvarItemConta } from '../storageConta';

// Janelinha flutuante do Mac (#contagem-mini): só o relógio grande, por cima de tudo.
export function ContagemMini() {
  const { tasks, session, loading } = useTempus();
  const alertas = useAlertas();
  const [agora, setAgora] = useState(Date.now());
  useEffect(() => { document.documentElement.classList.add('modo-mini'); const id = setInterval(() => setAgora(Date.now()), 1000); return () => clearInterval(id); }, []);
  const c = session ? destaque(tasks, alertas, agora) : null;
  // Sem contagem por um tempo (tarefa feita, apagada ou passou): fecha sozinha.
  useEffect(() => {
    if (loading || c) return;
    const id = setTimeout(() => fecharJanelaContagem(), 15000);
    return () => clearTimeout(id);
  }, [loading, !!c]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!c) return <div className="mini-contagem calmo" data-tauri-drag-region><span className="mini-titulo">Carregando a contagem…</span></div>;
  const min = c.falta / 60000;
  const nivel = c.foco ? 'calmo' : c.falta <= 0 ? 'agora' : min <= 10 ? 'urgente' : min <= 30 ? 'perto' : 'calmo';
  const pct = Math.min(100, Math.max(0, ((agora - c.inicio) / (c.fim - c.inicio)) * 100));
  return (
    <div className={`mini-contagem ${nivel}`} data-tauri-drag-region>
      <div className="mini-linha" data-tauri-drag-region>
        <span className="mini-ponto" aria-hidden="true" data-tauri-drag-region />
        <span className="mini-titulo" data-tauri-drag-region>{c.titulo}{c.hora ? ` · ${c.foco ? 'até ' : ''}${c.hora}` : ''}</span>
        <button type="button" className="mini-fechar" aria-label="Fechar a janelinha" title="Fechar (a contagem continua no app e na barra de menus)" onClick={() => { salvarItemConta('tempus.mini.fechada', c.chave); fecharJanelaContagem(); }}>✕</button>
      </div>
      <div className="mini-relogio" data-tauri-drag-region>{c.falta > 0 ? relogio(c.falta) : c.foco ? 'Tempo!' : 'Agora!'}</div>
      <span className="contagem-barra mini-barra-progresso" data-tauri-drag-region><span style={{ width: `${pct}%` }} /></span>
    </div>
  );
}
