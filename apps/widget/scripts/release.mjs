import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** The value for the "integrity" attribute. The browser refuses a file that differs. */
export function integrityOf(/** @type {Uint8Array} */ file) {
  return `sha384-${createHash('sha384').update(file).digest('base64')}`;
}

/** Builds the loader in memory. The same source and version always give the same bytes. */
export async function buildLoader(
  /** @type {string} */ version,
  entry = fileURLToPath(new URL('../src/loader.ts', import.meta.url)),
) {
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error(`Bad version: ${version}`);
  const result = await build({
    entryPoints: [entry],
    bundle: true,
    minify: true,
    format: 'iife',
    target: 'es2020',
    define: { __VERSION__: JSON.stringify(version) },
    write: false,
  });
  return result.outputFiles[0]?.contents ?? new Uint8Array();
}

/**
 * Writes one release into <folder>/<version>/loader.js. The releases are committed to Git, so
 * a change to a released file is visible in review, and CI refuses it.
 */
export async function writeRelease(
  /** @type {{ version: string, folder: string, entry?: string }} */ { version, folder, entry },
) {
  const file = await buildLoader(version, entry);
  const integrity = integrityOf(file);
  const path = join(folder, version, 'loader.js');
  const existing = await readFile(path).catch(() => null);
  if (existing && integrityOf(existing) !== integrity) {
    throw new Error(`Version ${version} already exists with different content. Raise the version.`);
  }
  await mkdir(join(folder, version), { recursive: true });
  await writeFile(path, file);
  const current = { version, integrity, bytes: file.length };
  await writeFile(join(folder, 'current.json'), `${JSON.stringify(current, null, 2)}\n`);
  return { path, ...current };
}
