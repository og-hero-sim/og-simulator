import { execSync } from 'node:child_process';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { fileApi } from './src/server/vite-plugin';
import { versionNumber } from './tools/discord-patch-notes';

const root = dirname(fileURLToPath(import.meta.url));

/** The date of the last change, shown in the sidebar so players can see how new their page is (without git: today). */
function lastChange(): string {
  try {
    return execSync('git log -1 --format=%cs', { cwd: root, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim() || new Date().toISOString().slice(0, 10);
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

export default defineConfig({
  define: { __LAST_CHANGE__: JSON.stringify(lastChange()), __VERSION_NUMBER__: JSON.stringify(versionNumber('HEAD', root)) },
  plugins: [react(), fileApi(root)],
  root: 'src/ui',
  // Relative asset paths: the built site works from any folder, e.g. https://<user>.github.io/<repo>/.
  base: './',
  // Files in src/ui/public are copied as-is to the site root (og-image.png, the link preview image).
  publicDir: 'public',
  server: { port: 5173, strictPort: false, host: '127.0.0.1' },
  preview: { port: 4173, strictPort: false, host: '127.0.0.1' },
  // The engine, React and the bundled game data make one ~900 kB script (~330 kB gzipped); that's expected.
  build: { outDir: '../../dist', emptyOutDir: true, chunkSizeWarningLimit: 1500 },
});
