import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** The value for the "integrity" attribute. The browser refuses a file that differs. */
export function integrityOf(/** @type {Uint8Array} */ file) {
  return `sha384-${createHash('sha384').update(file).digest('base64')}`;
}

/** The exact tag that a customer copies. */
export function scriptTag(
  /** @type {{ scriptOrigin: string, version: string, integrity: string, botKey: string }} */ options,
) {
  const { scriptOrigin, version, integrity, botKey } = options;
  return `<script src="${scriptOrigin}/widget/${version}/loader.js" integrity="${integrity}" crossorigin="anonymous" data-bot="${botKey}" defer></script>`;
}

/**
 * Builds one release into <outDir>/widget/<version>/. A released version is never replaced:
 * a changed file under the same version stops the build. "-dev" versions may change.
 */
export async function buildRelease(
  /** @type {{ version: string, frameOrigin: string, outDir: string, entry?: string }} */ options,
) {
  const { version, frameOrigin, outDir } = options;
  if (!/^\d+\.\d+\.\d+(-dev)?$/.test(version)) throw new Error(`Bad version: ${version}`);
  const url = new URL(frameOrigin);
  const isDev = version.endsWith('-dev');
  if (url.origin !== frameOrigin || (url.protocol !== 'https:' && !isDev)) {
    throw new Error('WIDGET_FRAME_ORIGIN must be an exact https origin for a release');
  }

  const result = await build({
    entryPoints: [options.entry ?? fileURLToPath(new URL('../src/loader.ts', import.meta.url))],
    bundle: true,
    minify: true,
    format: 'iife',
    target: 'es2020',
    define: { __FRAME_ORIGIN__: JSON.stringify(frameOrigin) },
    write: false,
  });
  const file = result.outputFiles[0]?.contents ?? new Uint8Array();
  const integrity = integrityOf(file);

  const folder = join(outDir, 'widget', version);
  const path = join(folder, 'loader.js');
  const existing = await readFile(path).catch(() => null);
  if (existing && !isDev && integrityOf(existing) !== integrity) {
    throw new Error(`Version ${version} already exists with different content. Raise the version.`);
  }
  await mkdir(folder, { recursive: true });
  await writeFile(path, file);
  await writeFile(
    join(folder, 'release.json'),
    `${JSON.stringify({ version, integrity, bytes: file.length }, null, 2)}\n`,
  );
  return { path, integrity, bytes: file.length };
}
