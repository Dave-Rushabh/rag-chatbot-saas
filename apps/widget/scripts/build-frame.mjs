import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

const path = (/** @type {string} */ name) => fileURLToPath(new URL(`../${name}`, import.meta.url));
await build({
  entryPoints: { frame: path('src/frame/main.ts'), 'frame-style': path('src/frame/frame.css') },
  outdir: path('dist/public'),
  bundle: true,
  minify: true,
  format: 'iife',
  target: 'es2022',
});
