import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { writeRelease } from './release.mjs';

// Run this after raising "version" in package.json: npm run release -w apps/widget
const root = new URL('../', import.meta.url);
const { version } = JSON.parse(await readFile(new URL('package.json', root), 'utf8'));
const release = await writeRelease({ version, folder: fileURLToPath(new URL('releases/', root)) });
console.log(`widget ${version}: ${release.bytes} bytes, ${release.integrity}`);
