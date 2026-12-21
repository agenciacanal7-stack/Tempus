import { StrictMode, Suspense, lazy } from 'react';
import { createRoot } from 'react-dom/client';
import { ErroAbertura } from './components/ErroAbertura';
import { TelaAbertura } from './components/TelaAbertura';
import { TempusProvider } from './store';
import { App } from './App';
import { ContagemMini } from './components/ContagemMini';
import './styles.css';
import { aplicarLeitura, lerLeitura } from './leitura';
import { aplicarHumor, lerHumor } from './humor';
import { aplicarFavicon, lerCorIcone } from './iconeApp';
import { tratarRetornoPopupGoogle } from './google';

const ehPopupOAuth = tratarRetornoPopupGoogle();

const Admin = lazy(() => import('./screens/Admin').then((m) => ({ default: m.Admin })));
const ehAdmin = window.location.pathname.startsWith('/admin');

if (!ehPopupOAuth) {
  aplicarLeitura(lerLeitura());
  aplicarHumor(lerHumor());
  aplicarFavicon(lerCorIcone());
}

if (!ehPopupOAuth) {
  createRoot(document.getElementById('root') as HTMLElement).render(
    <StrictMode>
      <ErroAbertura>
      {ehAdmin ? (
        <Suspense fallback={<TelaAbertura />}>
          <Admin />
        </Suspense>
      ) : (
        <TempusProvider>
          {window.location.hash.startsWith('#contagem-mini') ? <ContagemMini /> : <App />}
        </TempusProvider>
      )}
      </ErroAbertura>
    </StrictMode>
  );
}

// Liga o modo offline e as notificações. A cada abertura, o navegador busca a versão nova e aquece o cache.
if ('serviceWorker' in navigator && !window.location.hash.startsWith('#contagem-mini') && !ehAdmin) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').then((reg) => {
      if (navigator.onLine !== false) {
        (reg.active || navigator.serviceWorker.controller)?.postMessage({ tipo: 'aquecer' });
      }
    }).catch(() => {});
  });
}
