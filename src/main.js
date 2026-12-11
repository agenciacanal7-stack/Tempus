import { jsx as _jsx } from "react/jsx-runtime";
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { TempusProvider } from './store';
import { App } from './App';
import './styles.css';
createRoot(document.getElementById('root')).render(_jsx(StrictMode, { children: _jsx(TempusProvider, { children: _jsx(App, {}) }) }));
// Liga o modo offline e as notificações. A cada abertura, o navegador busca a versão nova.
if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => { }));
}
