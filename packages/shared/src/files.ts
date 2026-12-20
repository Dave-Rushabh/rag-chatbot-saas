import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { FileStore } from './ports.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Keeps files in one folder, which is a Docker volume. */
export class LocalFileStore implements FileStore {
  constructor(private readonly folder: string) {}

  /** Only a random id is accepted, so a key can never point outside the folder. */
  private path(key: string): string {
    if (!UUID.test(key)) throw new Error('Bad file key');
    return join(this.folder, key);
  }

  async put(key: string, data: Uint8Array): Promise<void> {
    const path = this.path(key);
    await mkdir(this.folder, { recursive: true });
    await writeFile(path, data, { flag: 'wx', mode: 0o600 }); // "wx" never replaces a file
  }

  async get(key: string): Promise<Uint8Array> {
    return new Uint8Array(await readFile(this.path(key)));
  }

  async remove(key: string): Promise<void> {
    await rm(this.path(key), { force: true });
  }
}
