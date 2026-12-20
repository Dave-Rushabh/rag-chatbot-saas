import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { LocalFileStore } from '../src/index.js';

test('files are kept under random ids only, and are never replaced', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'files-'));
  const files = new LocalFileStore(folder);
  const key = randomUUID();
  const data = new Uint8Array([1, 2, 3]);
  await files.put(key, data);
  expect(await files.get(key)).toEqual(data);
  await expect(files.put(key, new Uint8Array([9]))).rejects.toThrow(/EEXIST/);

  for (const bad of ['../secret', '/etc/passwd', `${key}/../x`, '']) {
    await expect(files.get(bad)).rejects.toThrow('Bad file key');
    await expect(files.put(bad, data)).rejects.toThrow('Bad file key');
    await expect(files.remove(bad)).rejects.toThrow('Bad file key');
  }
  await files.remove(key);
  await files.remove(key); // already gone is fine
  await expect(files.get(key)).rejects.toThrow(/ENOENT/);
  await rm(folder, { recursive: true });
});
