import { createLogger, FakeEmbedder, LocalFileStore, withOwner, withOwnerId } from '@rag/shared';
import { Queue, Worker } from 'bullmq';
import { Redis } from 'ioredis';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import { createTestDatabase } from '../../../packages/shared/test/database.js';
import { makePdf } from '../../../packages/shared/test/pdf.js';
import { startDocumentWorker } from '../src/document-worker.js';
import { extractPages } from '../src/extract.js';
import { processDocument } from '../src/process-document.js';
import { splitPages } from '../src/split.js';

process.env['LOG_LEVEL'] = 'silent';

let db: Awaited<ReturnType<typeof createTestDatabase>>;
let folder: string;
let files: LocalFileStore;
const embedder = new FakeEmbedder();

beforeAll(async () => {
  db = await createTestDatabase();
  folder = await mkdtemp(join(tmpdir(), 'worker-'));
  files = new LocalFileStore(folder);
});
afterAll(async () => {
  await db.drop();
  await rm(folder, { recursive: true });
});

async function addVersion(data: Uint8Array) {
  const storageKey = randomUUID();
  await files.put(storageKey, data);
  return withOwner(db.pool, 'user_asha', async (client, owner) => {
    const { rows } = await client.query<{ versionId: string }>(
      `WITH bot AS (INSERT INTO bots (owner_id, name) VALUES ($1, 'x') RETURNING id),
       document AS (
         INSERT INTO documents (owner_id, bot_id, title) SELECT $1, id, 'x' FROM bot RETURNING id
       )
       INSERT INTO document_versions (owner_id, document_id, version, storage_key, sha256)
       SELECT $1, id, 1, $2, $3 FROM document RETURNING id AS "versionId"`,
      [owner.id, storageKey, 'a'.repeat(64)],
    );
    return { ownerId: owner.id, versionId: rows[0]?.versionId ?? '' };
  });
}

const state = (job: { ownerId: string; versionId: string }) =>
  withOwnerId(db.pool, job.ownerId, async (client) => {
    const version = await client.query<{ status: string; failure: string | null }>(
      'SELECT status, failure FROM document_versions WHERE id = $1',
      [job.versionId],
    );
    const passages = await client.query<{ page: number; content: string }>(
      'SELECT page, content FROM passages WHERE version_id = $1 ORDER BY page',
      [job.versionId],
    );
    return { ...version.rows[0], passages: passages.rows };
  });

test('text keeps its page, and long text is split between sentences', () => {
  const long = Array.from({ length: 60 }, (_, i) => `Sentence number ${i} is here.`).join(' ');
  const passages = splitPages(['Short page.', '', long]);
  expect(passages[0]).toEqual({ page: 1, text: 'Short page.' });
  const third = passages.slice(1);
  expect(third.length).toBeGreaterThan(1);
  for (const { page, text } of third) {
    expect(page).toBe(3);
    expect(text.length).toBeLessThanOrEqual(800);
    expect(text).toMatch(/^Sentence.*\.$/);
  }
  const all = third.map((passage) => passage.text).join(' ');
  for (let i = 0; i < 60; i += 1) expect(all).toContain(`number ${i} is`);
});

test('text without sentences or spaces is still split', () => {
  for (const text of ['word '.repeat(1000), 'x'.repeat(5000)]) {
    const passages = splitPages([text]);
    expect(passages.length).toBeGreaterThan(5);
    expect(Math.max(...passages.map((passage) => passage.text.length))).toBeLessThanOrEqual(800);
  }
  expect(splitPages(['a\u0000b'])).toEqual([{ page: 1, text: 'a b' }]);
});

test('bad files are refused with a reason', async () => {
  const good = makePdf([['One'], ['Two'], ['Three']]);
  expect(await extractPages(good.slice())).toEqual([
    expect.stringContaining('One'),
    expect.stringContaining('Two'),
    expect.stringContaining('Three'),
  ]);
  const failure = (failure: string) => expect.objectContaining({ failure }) as unknown;
  await expect(extractPages(good.slice(), { maxPages: 2 })).rejects.toEqual(
    failure('too_many_pages'),
  );
  await expect(extractPages(good.slice(), { maxCharacters: 4 })).rejects.toEqual(
    failure('too_much_text'),
  );
  await expect(extractPages(good.slice(), { timeoutMs: 1 })).rejects.toEqual(failure('too_slow'));
  await expect(extractPages(Buffer.from('%PDF-1.4 nonsense'))).rejects.toEqual(
    failure('unreadable'),
  );
});

test('a PDF becomes passages, and running the job twice does not double them', async () => {
  const job = await addVersion(
    makePdf([['Opening hours: nine to five.'], ['Refunds take a week.']]),
  );
  await processDocument({ pool: db.pool, files, embedder }, job);
  await processDocument({ pool: db.pool, files, embedder }, job);
  expect(await state(job)).toEqual({
    status: 'ready',
    failure: null,
    passages: [
      { page: 1, content: 'Opening hours: nine to five.' },
      { page: 2, content: 'Refunds take a week.' },
    ],
  });
});

test('a document that is deleted while it is processed leaves nothing behind', async () => {
  const job = await addVersion(makePdf([['Some text.']]));
  const slow = {
    name: 'fake',
    minSimilarity: 0,
    embed: async (texts: string[]) => {
      await withOwnerId(db.pool, job.ownerId, (client) =>
        client.query(
          'DELETE FROM documents WHERE id = (SELECT document_id FROM document_versions WHERE id = $1)',
          [job.versionId],
        ),
      );
      return embedder.embed(texts);
    },
  };
  await processDocument({ pool: db.pool, files, embedder: slow }, job);
  expect(await state(job)).toEqual({ passages: [] });
});

test('through the queue: a scan fails at once, and a broken model is tried again', async () => {
  const connection = new Redis(process.env['TEST_REDIS_URL'] ?? '', { maxRetriesPerRequest: null });
  const queueName = `test-${randomUUID()}`;
  const queue = new Queue(queueName, { connection });
  let calls = 0;
  const broken = {
    name: 'fake',
    minSimilarity: 0,
    embed: () => {
      calls += 1;
      return Promise.reject(new Error('model is not ready'));
    },
  };
  const worker = startDocumentWorker({
    pool: db.pool,
    files,
    embedder: broken,
    connection,
    queueName,
    log: createLogger('test'),
  });
  const scan = await addVersion(makePdf([[]]));
  const normal = await addVersion(makePdf([['Some text.']]));
  for (const job of [scan, normal]) {
    await queue.add('process', job, { attempts: 2, backoff: { type: 'fixed', delay: 50 } });
  }
  await vi.waitFor(async () => {
    expect(await state(scan)).toMatchObject({ status: 'failed', failure: 'no_text' });
    expect(await state(normal)).toMatchObject({ status: 'failed', failure: 'internal' });
  }, 15_000);
  expect(calls).toBe(2);
  await worker.close();
  await queue.obliterate({ force: true });
  await queue.close();
  connection.disconnect();
}, 20_000);

test('a file that crashes the worker is shown as failed', async () => {
  const connection = new Redis(process.env['TEST_REDIS_URL'] ?? '', { maxRetriesPerRequest: null });
  const queueName = `test-${randomUUID()}`;
  const queue = new Queue(queueName, { connection });
  const job = await addVersion(makePdf([['Some text.']]));
  await queue.add('process', job, { attempts: 6 });

  // This worker takes the job and disappears, as after a crash.
  const crashed = new Worker(queueName, null, { connection, lockDuration: 200 });
  expect(await crashed.getNextJob('token')).toBeDefined();

  const worker = startDocumentWorker({
    pool: db.pool,
    files,
    embedder,
    connection,
    queueName,
    log: createLogger('test'),
    settings: { stalledInterval: 300, maxStalledCount: 0 },
  });
  await vi.waitFor(async () => {
    expect(await state(job)).toMatchObject({ status: 'failed', failure: 'internal' });
  }, 10_000);
  await worker.close();
  await crashed.close();
  await queue.obliterate({ force: true });
  await queue.close();
  connection.disconnect();
}, 20_000);
