import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

// Gera precache-manifest.json no build para o Service Worker guardar todas as telas
// e fontes antes mesmo de a pessoa ficar sem internet.
function precacheManifest(): Plugin {
  return {
    name: 'dito-precache-manifest',
    apply: 'build',
    generateBundle(_options, bundle) {
      const arquivos = new Set<string>([
        '/',
        '/index.html',
        '/manifest.webmanifest',
        '/icon-192.png',
        '/icon-512.png',
        '/favicon.png',
        '/logo-claro.png',
        '/logo-escuro.png',
      ]);
      for (const fileName of Object.keys(bundle)) {
        if (fileName.endsWith('.map')) continue;
        arquivos.add(`/${fileName}`);
      }
      this.emitFile({
        type: 'asset',
        fileName: 'precache-manifest.json',
        source: JSON.stringify({ version: Date.now(), files: Array.from(arquivos) }),
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), precacheManifest()],
});
