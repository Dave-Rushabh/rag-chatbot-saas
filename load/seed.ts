import { createPool, FakeEmbedder, LIMITS, toVector, withOwner, withOwnerId } from '@rag/shared';
import { randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import pg from 'pg';
import { getBotId } from '../apps/api/src/documents.js';
import {
  addKey,
  addSite,
  readWidget,
  saveBot,
  verifySite,
} from '../apps/api/src/widget-settings.js';

/**
 * Prepares one owner for the load test: 20 documents with 2,000 passages, a verified website, a
 * key and many credits. It writes directly to the database, because the test has no Clerk login.
 * Use it only with the containers on your own machine.
 */
const SITE = 'http://localhost:3003';
const PASSAGES_PER_DOCUMENT = 100;
const CREDITS = 1_000_000;

const url = (name: string) => {
  const value = process.env[name];
  if (!value || new URL(value).hostname !== '127.0.0.1') throw new Error(`${name} must be local`);
  return value;
};
const pool = createPool(url('LOAD_DATABASE_URL'));
const admin = new pg.Client({ connectionString: url('LOAD_ADMIN_DATABASE_URL') });
await admin.connect();

const user = `user_load_${randomUUID()}`;
const { ownerId, botId } = await withOwner(pool, user, async (client, owner) => ({
  ownerId: owner.id,
  botId: await getBotId(client, owner.id),
}));
const embedder = new FakeEmbedder();
for (let number = 1; number <= LIMITS.documentsPerOwner; number += 1) {
  const texts = Array.from(
    { length: PASSAGES_PER_DOCUMENT },
    (_, i) =>
      // Two unusual words, because the fake search has few positions for words.
      `Product item${number}x${i} code${i}y${number} costs ${100 + i} rupees and arrives after ${(i % 9) + 1} days. ` +
      'It can be returned in its box, and the shop answers questions about it by email.',
  );
  const vectors = (await embedder.embed(texts)).map(toVector);
  await withOwnerId(pool, ownerId, async (client) => {
    const { rows } = await client.query<{ documentId: string; versionId: string }>(
      `WITH document AS (
         INSERT INTO documents (owner_id, bot_id, title) VALUES ($1, $2, $3) RETURNING id
       )
       INSERT INTO document_versions (owner_id, document_id, version, sha256, status, page_count)
       SELECT $1, id, 1, $4, 'ready', 1 FROM document
       RETURNING document_id AS "documentId", id AS "versionId"`,
      [ownerId, botId, `Price list ${number}`, '0'.repeat(64)],
    );
    await client.query(
      `INSERT INTO passages
         (owner_id, bot_id, document_id, version_id, page, embedding_model, content, embedding)
       SELECT $1, $2, $3, $4, 1, $5, content, embedding::vector
       FROM unnest($6::text[], $7::text[]) AS t (content, embedding)`,
      [ownerId, botId, rows[0]?.documentId, rows[0]?.versionId, embedder.name, texts, vectors],
    );
  });
}
const services = {
  pool,
  devSites: [SITE],
  files: {
    put: () => Promise.reject(new Error('unused')),
    get: () => Promise.reject(new Error('unused')),
    remove: () => Promise.resolve(),
  },
};
await saveBot(pool, user, {
  name: 'Load test',
  color: '#0b6b4a',
  greeting: 'Hi',
  tone: 'friendly',
  dailyReplies: 10_000,
  languages: [],
});
await addSite(services, user, SITE);
await addKey(pool, user);
const widget = await readWidget(pool, user);
await verifySite(services, user, widget.sites[0]?.id ?? '');
await admin.query(
  `WITH batch AS (
     INSERT INTO credit_batches (owner_id, source, credits, remaining, expires_at)
     VALUES ($1, 'purchase', $2, $2, now() + interval '1 day') RETURNING id
   )
   INSERT INTO credit_ledger (owner_id, batch_id, kind, amount, idempotency_key)
   SELECT $1, id, 'grant', $2, 'load' FROM batch`,
  [ownerId, CREDITS],
);
await admin.query('ANALYZE');
await admin.end();
await pool.end();
const { publicKey } = widget.keys[0] as { publicKey: string };
writeFileSync(
  new URL('./.target.json', import.meta.url),
  JSON.stringify({ key: publicKey, site: SITE, ownerId, credits: CREDITS }),
);
console.log(`Ready: ${LIMITS.documentsPerOwner * PASSAGES_PER_DOCUMENT} passages`);
