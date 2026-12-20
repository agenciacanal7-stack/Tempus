import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

// Gera dist/precache.json no build para o Service Worker guardar todas as telas e fontes offline.
function precacheManifest(): Plugin {
  return {
    name: 'dito-precache-manifest',
    apply: 'build',
    closeBundle() {
      const dist = resolve(process.cwd(), 'dist');
      const arquivos = new Set<string>(['/', '/index.html', '/manifest.webmanifest']);
      const coletar = (dir: string, prefixo: string) => {
        for (const nome of readdirSync(dir)) {
          const full = join(dir, nome);
          const rel = `${prefixo}/${nome}`;
          if (statSync(full).isDirectory()) {
            coletar(full, rel);
          } else if (
            !/\.map$/i.test(nome) &&
            nome !== 'sw.js' &&
            nome !== 'precache.json' &&
            /\.(js|css|woff2?|png|svg|ico|webmanifest)$/i.test(nome)
          ) {
            arquivos.add(rel);
          }
        }
      };
      try {
        coletar(dist, '');
        writeFileSync(join(dist, 'precache.json'), JSON.stringify({ versao: Date.now(), arquivos: [...arquivos] }));
      } catch {
        /* não bloqueia o build */
      }
    },
  };
}

export default defineConfig({
  plugins: [react(), precacheManifest()],
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: 'vendor-react',
              test: /[\\/]node_modules[\\/](react|react-dom|scheduler)[\\/]/,
              priority: 30,
            },
            {
              name: 'vendor-supabase',
              test: /[\\/]node_modules[\\/]@supabase[\\/]/,
              priority: 25,
            },
            {
              name: 'vendor-deps',
              test: /[\\/]node_modules[\\/]/,
              priority: 10,
            },
          ],
        },
      },
    },
  },
});
