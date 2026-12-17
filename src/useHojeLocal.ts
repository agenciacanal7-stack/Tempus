import { useEffect, useState } from 'react';
import { today } from './dates';

// Mantém o dia local atualizado automaticamente na virada da meia-noite e ao voltar ao app.
export function useHojeLocal(): string {
  const [hoje, setHoje] = useState(() => today());
  useEffect(() => {
    const conferir = () => {
      const atual = today();
      setHoje((prev) => (prev === atual ? prev : atual));
    };
    const agendarMeiaNoite = () => {
      const agora = new Date();
      const prox = new Date(agora.getFullYear(), agora.getMonth(), agora.getDate() + 1, 0, 0, 0, 150);
      return setTimeout(() => {
        conferir();
      }, Math.max(1000, prox.getTime() - agora.getTime()));
    };
    const tId = agendarMeiaNoite();
    const intId = setInterval(conferir, 30000);
    window.addEventListener('focus', conferir);
    document.addEventListener('visibilitychange', conferir);
    return () => {
      clearTimeout(tId);
      clearInterval(intId);
      window.removeEventListener('focus', conferir);
      document.removeEventListener('visibilitychange', conferir);
    };
  }, [hoje]);
  return hoje;
}
