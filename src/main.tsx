import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { TempusProvider } from './store';
import { App } from './App';
import './styles.css';
import { aplicarLeitura, lerLeitura } from './leitura';
import { aplicarHumor, lerHumor } from './humor';

aplicarLeitura(lerLeitura());
aplicarHumor(lerHumor());

createRoot(document.getElementById('root') as HTMLElement).render(
  <StrictMode>
    <TempusProvider>
      <App />
    </TempusProvider>
  </StrictMode>
);

// Liga o modo offline e as notificações. A cada abertura, o navegador busca a versão nova.
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
}
