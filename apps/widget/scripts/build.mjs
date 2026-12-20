import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { buildRelease } from './release.mjs';

const root = new URL('../', import.meta.url);
const { version } = JSON.parse(await readFile(new URL('package.json', root), 'utf8'));
const release = await buildRelease({
  version,
  frameOrigin: process.env.WIDGET_FRAME_ORIGIN || 'http://localhost:3002',
  outDir: fileURLToPath(new URL('dist/', root)),
});
console.log(`widget ${version}: ${release.bytes} bytes, ${release.integrity}`);
