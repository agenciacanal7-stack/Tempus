import { useEffect, useState } from 'react';
import { useAssistente } from './ia';
import {
  lerItemConta,
  obterGeracaoStorageConta,
  obterUidStorageConta,
  salvarItemConta,
} from './storageConta';

// Frase do mascote na tela Agora: a IA escreve uma nova a cada visita, isolada por conta e geração (A1).
const CHAVE = 'tempus.frases.agora';
const antigas = (uid?: string | null): string[] => {
  try { return JSON.parse(lerItemConta(CHAVE, uid) || '[]'); } catch { return []; }
};

let pedido: { em: number; uid: string; geracao: number; p: Promise<string> } | null = null;

export function limparCacheFraseAgora() {
  pedido = null;
}

if (typeof window !== 'undefined') {
  window.addEventListener('tempus-conta-mudou', () => {
    pedido = null;
  });
}

export function useFraseAgora(contexto: string) {
  const pedir = useAssistente();
  const [frase, setFrase] = useState(() => antigas().slice(-1)[0] || '');

  useEffect(() => {
    const onConta = () => {
      pedido = null;
      setFrase(antigas().slice(-1)[0] || '');
    };
    window.addEventListener('tempus-conta-mudou', onConta);
    return () => window.removeEventListener('tempus-conta-mudou', onConta);
  }, []);

  useEffect(() => {
    const uid = obterUidStorageConta();
    const geracao = obterGeracaoStorageConta();
    if (!uid) {
      setFrase('');
      return;
    }
    let vivo = true;
    const mesmoPedidoValido = Boolean(
      pedido
      && pedido.uid === uid
      && pedido.geracao === geracao
      && Date.now() - pedido.em <= 4000,
    );
    // Um pedido por visita (evita duplicação no StrictMode, respeitando uid e geração).
    if (!mesmoPedidoValido) {
      const a = antigas(uid);
      pedido = {
        em: Date.now(),
        uid,
        geracao,
        p: pedir('frase_agora', `${contexto}\nFrases que já apareceram (não repita nem se pareça com nenhuma): ${a.slice(-15).join(' | ') || '(nenhuma)'}`)
          .then((r) => {
            if (obterUidStorageConta() !== uid || obterGeracaoStorageConta() !== geracao) return '';
            // Só aceita uma frase curta e bem montada; senão fica a frase de antes.
            let t = (r.texto || '').replace(/["“”]/g, '').replace(/\s+/g, ' ').trim();
            const primeira = t.match(/^.+?[.!?](?=\s|$)/);
            if (primeira) t = primeira[0];
            if (t.length < 12 || t.length > 110 || /\.\.\.|…/.test(t)) t = '';
            else if (!/[.!?]$/.test(t)) t += '.';
            if (t && obterUidStorageConta() === uid && obterGeracaoStorageConta() === geracao) {
              salvarItemConta(CHAVE, JSON.stringify([...a, t].slice(-30)), uid);
            }
            return t;
          })
          .catch(() => ''),
      };
    }
    pedido!.p.then((t) => {
      if (vivo && t && obterUidStorageConta() === uid && obterGeracaoStorageConta() === geracao) {
        setFrase(t);
      }
    });
    return () => { vivo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return frase;
}
