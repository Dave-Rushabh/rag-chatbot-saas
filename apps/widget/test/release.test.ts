import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { buildRelease, integrityOf } from '../scripts/release.mjs';
import { parseFrameMessage } from '../src/messages';

let outDir: string;
const release = { version: '1.0.0', frameOrigin: 'https://chat.example.com' };

beforeAll(async () => {
  outDir = await mkdtemp(join(tmpdir(), 'widget-'));
});
afterAll(() => rm(outDir, { recursive: true }));

test('a changed file no longer matches its integrity hash', async () => {
  const { path, integrity, bytes } = await buildRelease({ ...release, outDir });
  const file = await readFile(path);
  expect(integrityOf(file)).toBe(integrity);
  expect(integrityOf(Buffer.concat([file, Buffer.from(' ')]))).not.toBe(integrity);
  expect(bytes).toBeLessThan(3_000); // the loader must stay tiny
});

test('a released version cannot be replaced', async () => {
  await buildRelease({ ...release, outDir }); // the same content is fine
  const entry = join(outDir, 'evil.ts');
  await writeFile(entry, 'console.log("changed")');
  await expect(buildRelease({ ...release, outDir, entry })).rejects.toThrow(/already exists/);
});

test('a release needs an https chat address and a plain version', async () => {
  const build = (changes: object) => buildRelease({ ...release, outDir, ...changes });
  await expect(build({ frameOrigin: 'http://chat.example.com' })).rejects.toThrow(/https/);
  await expect(build({ version: '../1.0.0' })).rejects.toThrow(/version/);
});

test('only exact known messages are accepted', () => {
  expect(parseFrameMessage({ v: 1, type: 'ready' })).toEqual({ v: 1, type: 'ready' });
  expect(parseFrameMessage({ v: 1, type: 'resize', height: 400 })).not.toBeNull();
  for (const bad of [
    null,
    'ready',
    [],
    { type: 'ready' },
    { v: 1, type: 'ready', extra: true },
    { v: 1, type: 'open', url: 'https://evil.example' },
    { v: 1, type: 'resize', height: '400' },
    { v: 1, type: 'resize', height: 999_999 },
    { v: 1, type: 'resize', height: Number.NaN },
  ]) {
    expect(parseFrameMessage(bad)).toBeNull();
  }
});
