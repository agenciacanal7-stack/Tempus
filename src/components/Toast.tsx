import { useEffect, useState } from 'react';

export function toast(msg: string) { window.dispatchEvent(new CustomEvent('tempus-toast', { detail: msg })); }

export function Toaster() {
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    let id: ReturnType<typeof setTimeout>;
    const on = (e: Event) => { setMsg((e as CustomEvent).detail); clearTimeout(id); id = setTimeout(() => setMsg(null), 2600); };
    window.addEventListener('tempus-toast', on);
    return () => window.removeEventListener('tempus-toast', on);
  }, []);
  return msg ? <div className="toast" role="status">{msg}</div> : null;
}
