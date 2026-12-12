import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { TempusProvider } from './store';
import { App } from './App';
import { ContagemMini } from './components/ContagemMini';
import './styles.css';
import { aplicarLeitura, lerLeitura } from './leitura';
import { aplicarHumor, lerHumor } from './humor';
import { aplicarFavicon, lerCorIcone } from './iconeApp';

aplicarLeitura(lerLeitura());
aplicarHumor(lerHumor());
aplicarFavicon(lerCorIcone());

createRoot(document.getElementById('root') as HTMLElement).render(
  <StrictMode>
    <TempusProvider>
      {window.location.hash.startsWith('#contagem-mini') ? <ContagemMini /> : <App />}
    </TempusProvider>
  </StrictMode>
);

// Liga o modo offline e as notificações. A cada abertura, o navegador busca a versão nova.
if ('serviceWorker' in navigator && !window.location.hash.startsWith('#contagem-mini')) {
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
}
