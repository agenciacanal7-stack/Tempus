import { comIcone } from './Ic';
import { useEffect, useState } from 'react';

type Acao = { label: string; run: () => void };
type Msg = { text: string; acao?: Acao };

export function toast(text: string, acao?: Acao) { window.dispatchEvent(new CustomEvent('tempus-toast', { detail: { text, acao } })); }

export function Toaster() {
  const [msg, setMsg] = useState<Msg | null>(null);
  useEffect(() => {
    let id: ReturnType<typeof setTimeout>;
    const on = (e: Event) => {
      const m = (e as CustomEvent).detail as Msg;
      setMsg(m); clearTimeout(id); id = setTimeout(() => setMsg(null), m.acao ? 6000 : 2600);
    };
    window.addEventListener('tempus-toast', on);
    return () => window.removeEventListener('tempus-toast', on);
  }, []);
  if (!msg) return null;
  return (
    <div className="toast" role="status">
      {comIcone(msg.text)}
      {msg.acao && (
        <button type="button" className="toast-acao" onClick={() => { msg.acao?.run(); setMsg(null); }}>{msg.acao.label}</button>
      )}
    </div>
  );
}
