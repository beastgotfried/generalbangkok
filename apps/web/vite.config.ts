import { copyFileSync, mkdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

const repoRoot = new URL('../../', import.meta.url);

/**
 * ODbL 1.0 requires the attribution notice to travel with the data. The
 * workspace links it at `<base>data/NOTICE.md`, and without this the built
 * artifact answered that link with a 404 while still shipping the
 * OpenStreetMap extract. Serve it in development and copy it into the build.
 */
function odblNotice(): Plugin {
  const source = fileURLToPath(new URL('data/NOTICE.md', repoRoot));
  return {
    name: 'sitelens-odbl-notice',
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        if (!request.url || !request.url.split('?')[0]?.endsWith('/data/NOTICE.md')) return next();
        response.setHeader('Content-Type', 'text/markdown; charset=utf-8');
        response.end(readFileSync(source, 'utf8'));
      });
    },
    closeBundle() {
      const target = fileURLToPath(new URL('dist/data/', repoRoot));
      mkdirSync(target, { recursive: true });
      copyFileSync(source, `${target}NOTICE.md`);
    },
  };
}

export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  /*
   * Relative asset paths, so the built site runs wherever it is served from.
   * The default emits absolute "/assets/..." URLs, which 404 under any path
   * prefix: a project page at /<repo>/, a reviewer opening the folder behind
   * a static server, or a preview deploy on a generated subdomain path. The
   * deliverable is the site itself, so it has to survive its own hosting.
   */
  base: './',
  plugins: [react(), odblNotice()],
  server: { host: '127.0.0.1', port: 5173, strictPort: true },
  preview: { host: '127.0.0.1', port: 4173, strictPort: true },
  build: { outDir: '../../dist', emptyOutDir: true },
});
