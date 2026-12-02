import { existsSync, readdirSync } from 'node:fs';
import { cp } from 'node:fs/promises';
import path from 'node:path';
import { defineConfig } from 'vite';

const root = path.join(import.meta.dirname, 'public');
const outDir = path.join(import.meta.dirname, 'dist');
const assetsDir = '_vite';
const pages = [root, path.join(root, 'admin')].flatMap((directory) =>
  readdirSync(directory, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.html'))
    .map((entry) => path.join(directory, entry.name)),
);

export default defineConfig({
  root,
  publicDir: false,
  appType: 'custom',
  server: { fs: { allow: [root] } },
  build: {
    outDir,
    emptyOutDir: true,
    assetsDir,
    rolldownOptions: {
      input: pages,
      output: {
        assetFileNames({ originalFileNames }) {
          return originalFileNames.find((file) => file.startsWith('assets/') || file === 'favicon.svg')
            ?? `${assetsDir}/[name]-[hash][extname]`;
        },
      },
    },
  },
  plugins: [
    {
      name: 'reload-routed-html',
      apply: 'serve',
      hotUpdate({ file }) {
        // A page may be open at /play/<id> or /terminal instead of its file URL.
        if (this.environment.name === 'client' && file.endsWith('.html')) {
          this.environment.hot.send({ type: 'full-reload', path: '*' });
          return [];
        }
      },
    },
    {
      name: 'copy-runtime-assets',
      apply: 'build',
      async writeBundle({ dir }) {
        // The API, CSS and game clients use stable paths for artwork and models.
        const files = ['assets', 'favicon.svg', 'vendor/three/LICENSE'];
        if (existsSync(path.join(root, 'video'))) files.push('video');
        await Promise.all(files.map((file) =>
          cp(path.join(root, file), path.join(dir, file), { recursive: true, force: false }),
        ));
      },
    },
  ],
});
