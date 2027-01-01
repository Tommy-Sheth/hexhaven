/** Static, serverless build (`bun run build:static`): the backend runs in the page. Output: dist-static/ */
import fs from 'fs';
import path from 'path';
import { defineConfig, mergeConfig, type UserConfig } from 'vite';
import base from './vite.config';

const here = (p: string) => path.resolve(__dirname, p);
const stubs = here('src/standalone/node-stubs.ts');

export default defineConfig((env) =>
  mergeConfig((base as (e: typeof env) => UserConfig)(env), {
    base: './',
    resolve: {
      alias: {
        express: here('src/standalone/shims.ts'),
        'dotenv/config': here('src/standalone/process.ts'),
        http: stubs,
        fs: stubs,
        path: stubs,
        url: stubs,
        crypto: stubs,
        ws: stubs,
        '@google/genai': stubs,
      },
    },
    build: { outDir: 'dist-static', emptyOutDir: true, assetsInlineLimit: (file: string) => file.endsWith('.woff2') },
    plugins: [
      {
        name: 'hexhaven-static',
        transformIndexHtml: { order: 'pre', handler: (html: string) => html.replace('/src/main.tsx', '/src/standalone/main.ts') },
        closeBundle() {
          fs.rmSync(here('dist-static/assets/aistudio'), { recursive: true, force: true });
          fs.rmSync(here('dist-static/src'), { recursive: true, force: true });
          for (const f of fs.readdirSync(here('dist-static/assets/tiles'))) if (f.endsWith('.png')) fs.rmSync(here(`dist-static/assets/tiles/${f}`));
        },
      },
    ],
  } satisfies UserConfig),
);
