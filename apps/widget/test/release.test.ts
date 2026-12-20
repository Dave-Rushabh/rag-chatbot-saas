import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { buildLoader, integrityOf, writeRelease } from '../scripts/release.mjs';
import { textColorOn } from '../src/frame/color';
import { parseFrameMessage } from '../src/messages';

let folder: string;
const releases = fileURLToPath(new URL('../releases/', import.meta.url));

beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), 'widget-'));
});
afterAll(() => rm(folder, { recursive: true }));

test('a changed file no longer matches its integrity hash', async () => {
  const { path, integrity, bytes } = await writeRelease({ version: '1.0.0', folder });
  const file = await readFile(path);
  expect(integrityOf(file)).toBe(integrity);
  expect(integrityOf(Buffer.concat([file, Buffer.from(' ')]))).not.toBe(integrity);
  expect(bytes).toBeLessThan(3_000); // the loader must stay tiny
});

test('a released version cannot be replaced', async () => {
  await writeRelease({ version: '1.0.0', folder }); // the same content is fine
  const entry = join(folder, 'evil.ts');
  await writeFile(entry, 'console.log("changed")');
  await expect(writeRelease({ version: '1.0.0', folder, entry })).rejects.toThrow(/already exists/);
  await expect(writeRelease({ version: '../1.0.0', folder })).rejects.toThrow(/version/);
});

test('the committed release is exactly what the source code builds', async () => {
  const current = JSON.parse(await readFile(join(releases, 'current.json'), 'utf8')) as {
    version: string;
    integrity: string;
  };
  const packageFile = await readFile(new URL('../package.json', import.meta.url), 'utf8');
  expect(current.version).toBe((JSON.parse(packageFile) as { version: string }).version);
  const committed = await readFile(join(releases, current.version, 'loader.js'));
  expect(integrityOf(committed)).toBe(current.integrity);
  // If this fails, the source changed: raise the version and run "npm run release".
  expect(integrityOf(await buildLoader(current.version))).toBe(current.integrity);
  expect(await readdir(releases)).toContain(current.version);
});

test('only exact known messages are accepted', () => {
  const resize = { v: 1, type: 'resize', width: 380, height: 560 };
  expect(parseFrameMessage({ v: 1, type: 'ready' })).toEqual({ v: 1, type: 'ready' });
  expect(parseFrameMessage(resize)).toEqual(resize);
  for (const bad of [
    null,
    'ready',
    [],
    { type: 'ready' },
    { v: 1, type: 'ready', extra: true },
    { v: 1, type: 'ready', width: 100 },
    { v: 1, type: 'open', url: 'https://evil.example' },
    { ...resize, height: '560' },
    { ...resize, height: 999_999 },
    { ...resize, width: 999_999 },
    { ...resize, width: Number.NaN },
    { ...resize, width: 10.5 },
    { ...resize, style: 'x' },
  ]) {
    expect(parseFrameMessage(bad)).toBeNull();
  }
});

test('text on the brand color can be read', () => {
  expect(textColorOn('#ffffff')).toBe('#000000');
  expect(textColorOn('#ffd400')).toBe('#000000');
  expect(textColorOn('#000000')).toBe('#ffffff');
  expect(textColorOn('#0b6b4a')).toBe('#ffffff');
});
