import { useEffect, useState } from 'react';
import { useAssistente } from './ia';

// Frase do mascote na tela Agora: a IA escreve uma nova a cada visita, sem repetir as anteriores.
const CHAVE = 'tempus.frases.agora';
const antigas = (): string[] => { try { return JSON.parse(localStorage.getItem(CHAVE) || '[]'); } catch { return []; } };
let pedido: { em: number; p: Promise<string> } | null = null;

export function useFraseAgora(contexto: string) {
  const pedir = useAssistente();
  const [frase, setFrase] = useState(() => antigas().slice(-1)[0] || '');
  useEffect(() => {
    let vivo = true;
    // Um pedido por visita (o modo de desenvolvimento monta a tela duas vezes seguidas).
    if (!pedido || Date.now() - pedido.em > 4000) {
      const a = antigas();
      pedido = {
        em: Date.now(),
        p: pedir('frase_agora', `${contexto}\nFrases que já apareceram (não repita nem se pareça com nenhuma): ${a.slice(-15).join(' | ') || '(nenhuma)'}`)
          .then((r) => {
            // Só aceita uma frase curta e bem montada; senão fica a frase de antes.
            let t = (r.texto || '').replace(/["“”]/g, '').replace(/\s+/g, ' ').trim();
            const primeira = t.match(/^.+?[.!?](?=\s|$)/);
            if (primeira) t = primeira[0];
            if (t.length < 12 || t.length > 110 || /\.\.\.|…/.test(t)) t = '';
            else if (!/[.!?]$/.test(t)) t += '.';
            if (t) localStorage.setItem(CHAVE, JSON.stringify([...a, t].slice(-30)));
            return t;
          })
          .catch(() => ''),
      };
    }
    pedido.p.then((t) => { if (vivo && t) setFrase(t); });
    return () => { vivo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return frase;
}
