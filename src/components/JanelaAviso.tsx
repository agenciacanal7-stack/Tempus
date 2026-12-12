// Janelinha de aviso dentro do app: aparece sempre que chega uma notificação e fica até a pessoa fechar.
import { useEffect, useState } from 'react';
import { comIcone } from './Ic';
import { ding } from './Confetti';

type Aviso = { id: number; title: string; body: string; url?: string };

export function JanelaAviso() {
  const [lista, setLista] = useState<Aviso[]>([]);
  useEffect(() => {
    const novo = (a: { title?: string; body?: string; url?: string }) => {
      setLista((l) => (l.some((x) => x.title === a.title && x.body === a.body) ? l : [...l, { id: Date.now() + Math.random(), title: a.title || 'Tempus', body: a.body || '', url: a.url }].slice(-3)));
      try { ding(); } catch { /* sem som */ }
    };
    const doApp = (e: Event) => novo((e as CustomEvent).detail || {});
    const doSW = (e: MessageEvent) => { if (e.data?.tipo === 'aviso') novo(e.data); };
    window.addEventListener('tempus-aviso', doApp);
    navigator.serviceWorker?.addEventListener('message', doSW);
    return () => { window.removeEventListener('tempus-aviso', doApp); navigator.serviceWorker?.removeEventListener('message', doSW); };
  }, []);
  if (!lista.length) return null;
  const fechar = (id: number) => setLista((l) => l.filter((x) => x.id !== id));
  return (
    <div className="avisos" aria-live="assertive">
      {lista.map((a) => (
        <div key={a.id} className="aviso" role="alertdialog" aria-label={a.title}>
          <b>{comIcone(a.title)}</b>
          {a.body && <p>{comIcone(a.body)}</p>}
          <div className="row" style={{ gap: 8, justifyContent: 'flex-end' }}>
            {a.url && a.url !== '/' && <button type="button" className="btn primary" onClick={() => { location.hash = a.url!.replace(/^\/?#?/, ''); fechar(a.id); }}>Abrir</button>}
            <button type="button" className="btn ghost" onClick={() => fechar(a.id)}>Ok, entendi</button>
          </div>
        </div>
      ))}
    </div>
  );
}
