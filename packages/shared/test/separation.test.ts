import pg from 'pg';
import { afterAll, beforeAll, expect, test } from 'vitest';
import {
  FakeEmbedder,
  migrate,
  PgVectorStore,
  toVector,
  withOwner,
  withOwnerId,
} from '../src/index.js';
import { createTestDatabase } from './database.js';

let db: Awaited<ReturnType<typeof createTestDatabase>>;
let admin: pg.Client;
const asha = { clerkId: 'user_asha', id: '', botId: '' };
const ravi = { clerkId: 'user_ravi', id: '', botId: '' };

const CUSTOMER_TABLES = [
  'allowed_sites',
  'audit_log',
  'blocked_sites',
  'bots',
  'contact_messages',
  'credit_batches',
  'credit_ledger',
  'document_versions',
  'documents',
  'owner_answers',
  'passages',
  'payments',
  'replies',
  'widget_keys',
];
const [VECTOR = []] = await new FakeEmbedder().embed(['price list']);

beforeAll(async () => {
  db = await createTestDatabase();
  admin = new pg.Client({ connectionString: db.migrationUrl });
  await admin.connect();

  for (const person of [asha, ravi]) {
    await withOwner(db.pool, person.clerkId, async (client, owner) => {
      person.id = owner.id;
      const bot = await client.query<{ id: string }>(
        'INSERT INTO bots (owner_id, name) VALUES ($1, $2) RETURNING id',
        [owner.id, person.clerkId],
      );
      person.botId = bot.rows[0]?.id ?? '';
      await client.query(
        "INSERT INTO allowed_sites (owner_id, bot_id, origin) VALUES ($1, $2, 'https://example.com')",
        [owner.id, person.botId],
      );
      await client.query(
        'INSERT INTO widget_keys (owner_id, bot_id, public_key) VALUES ($1, $2, $3)',
        [owner.id, person.botId, `pub_${person === asha ? 'A' : 'R'}${'x'.repeat(31)}`],
      );
      const document = await client.query<{ id: string }>(
        "INSERT INTO documents (owner_id, bot_id, title) VALUES ($1, $2, 'Price list') RETURNING id",
        [owner.id, person.botId],
      );
      const version = await client.query<{ id: string }>(
        `INSERT INTO document_versions (owner_id, document_id, version, sha256)
         VALUES ($1, $2, 1, $3) RETURNING id`,
        [owner.id, document.rows[0]?.id, 'a'.repeat(64)],
      );
      await client.query(
        `INSERT INTO passages
           (owner_id, bot_id, document_id, version_id, page, content, embedding_model, embedding)
         VALUES ($1, $2, $3, $4, 1, $5, 'fake', $6)`,
        [
          owner.id,
          person.botId,
          document.rows[0]?.id,
          version.rows[0]?.id,
          `Prices of ${person.clerkId}`,
          toVector(VECTOR),
        ],
      );
    });
    await withOwner(db.pool, person.clerkId, async (client, owner) => {
      const ids = [owner.id, person.botId];
      await client.query(
        "INSERT INTO replies (owner_id, bot_id, session_id, question) VALUES ($1, $2, $2, 'Hi?')",
        ids,
      );
      await client.query(
        "INSERT INTO contact_messages (owner_id, bot_id, email, message) VALUES ($1, $2, 'a@b.c', 'x')",
        ids,
      );
      await client.query(
        `INSERT INTO owner_answers (owner_id, bot_id, question, answer, embedding_model, embedding)
         VALUES ($1, $2, 'Question?', $3, 'other', $4)`,
        [...ids, person.clerkId, toVector(VECTOR)],
      );
      await client.query(
        "INSERT INTO blocked_sites (owner_id, bot_id, origin) VALUES ($1, $2, 'https://copy.example')",
        ids,
      );
      await client.query("SELECT * FROM start_payment('starter', 'fake')");
    });
    // The app may not create credits, so the test uses the database owner for this part.
    await admin.query(
      `WITH batch AS (
         INSERT INTO credit_batches (owner_id, source, credits, remaining, expires_at)
         VALUES ($1, 'free', 100, 100, now() + interval '14 days') RETURNING id
       )
       INSERT INTO credit_ledger (owner_id, batch_id, kind, amount, idempotency_key)
       SELECT $1, id, 'grant', 100, 'welcome' FROM batch`,
      [person.id],
    );
  }
});

afterAll(async () => {
  await admin.end();
  await db.drop();
});

test.each(CUSTOMER_TABLES)('%s: an owner sees only their own rows', async (table) => {
  for (const person of [asha, ravi]) {
    const { rows } = await withOwner(db.pool, person.clerkId, (client) =>
      client.query<{ owner_id: string }>(`SELECT owner_id FROM ${table}`),
    );
    expect(rows.length).toBeGreaterThan(0);
    expect(new Set(rows.map((row) => row.owner_id))).toEqual(new Set([person.id]));
  }
});

test('an owner sees only their own row in owners', async () => {
  const { rows } = await withOwner(db.pool, asha.clerkId, (client) =>
    client.query<{ id: string }>('SELECT id FROM owners'),
  );
  expect(rows).toEqual([{ id: asha.id }]);
});

test('a search finds only passages of the owner and bot that ask', async () => {
  const store = new PgVectorStore(db.pool);
  const search = (ownerId: string, botId: string) =>
    store.search({
      ownerId,
      botId,
      vector: VECTOR,
      embeddingModel: 'fake',
      limit: 10,
      minSimilarity: -1,
    });
  expect((await search(asha.id, asha.botId)).map((item) => item.text)).toEqual([
    'Prices of user_asha',
  ]);
  expect(await search(asha.id, ravi.botId)).toEqual([]);
  expect(await search(ravi.id, asha.botId)).toEqual([]);
});

test('a background job for one owner cannot see or change another owner', async () => {
  await withOwnerId(db.pool, asha.id, async (client) => {
    const { rows } = await client.query<{ owner_id: string }>('SELECT owner_id FROM passages');
    expect(rows).toEqual([{ owner_id: asha.id }]);
    const update = await client.query("UPDATE bots SET name = 'x' WHERE id = $1", [ravi.botId]);
    expect(update.rowCount).toBe(0);
  });
});

test('no owner set means no rows at all', async () => {
  for (const table of ['owners', ...CUSTOMER_TABLES]) {
    expect((await db.pool.query(`SELECT * FROM ${table}`)).rows).toEqual([]);
  }
});

test('an owner cannot change, delete or create rows for another owner', async () => {
  await withOwner(db.pool, asha.clerkId, async (client) => {
    const update = await client.query("UPDATE bots SET name = 'hacked' WHERE id = $1", [
      ravi.botId,
    ]);
    const remove = await client.query('DELETE FROM bots WHERE id = $1', [ravi.botId]);
    expect([update.rowCount, remove.rowCount]).toEqual([0, 0]);
  });
  await expect(
    withOwner(db.pool, asha.clerkId, (client) =>
      client.query("INSERT INTO bots (owner_id, name) VALUES ($1, 'x')", [ravi.id]),
    ),
  ).rejects.toThrow(/row-level security/);
});

test("an owner cannot attach their own document to another owner's bot", async () => {
  await expect(
    withOwner(db.pool, asha.clerkId, (client) =>
      client.query("INSERT INTO documents (owner_id, bot_id, title) VALUES ($1, $2, 'x')", [
        asha.id,
        ravi.botId,
      ]),
    ),
  ).rejects.toThrow(/foreign key/);
});

test.each([
  ['give itself credits', 'UPDATE credit_batches SET remaining = credits'],
  ['mark a payment as paid', 'UPDATE payments SET paid_at = now()'],
  ['change a price', 'UPDATE plans SET price_paise = 1'],
  ['change what a visitor asked', "UPDATE replies SET question = 'x'"],
  ['rewrite the credit history', 'DELETE FROM credit_ledger'],
  ['rewrite the audit log', 'DELETE FROM audit_log'],
  ['move a website to another address', "UPDATE allowed_sites SET origin = 'https://evil.example'"],
  ['change the text of a key', 'UPDATE widget_keys SET public_key = public_key'],
])('the app cannot %s', async (_name, sql) => {
  await expect(withOwner(db.pool, asha.clerkId, (client) => client.query(sql))).rejects.toThrow(
    /permission denied/,
  );
});

test('the owner setting does not stay on a pooled connection', async () => {
  const client = await db.pool.connect();
  client.release();
  await withOwner(db.pool, asha.clerkId, () => Promise.resolve());
  const { rows } = await db.pool.query<{ owner: string | null }>(
    'SELECT current_owner_id()::text AS owner',
  );
  expect(rows[0]?.owner).toBeNull();
});

test('two first requests at the same time create one owner and one audit entry', async () => {
  const ids = await Promise.all(
    Array.from({ length: 5 }, () =>
      withOwner(db.pool, 'user_new', (_client, owner) => Promise.resolve(owner.id)),
    ),
  );
  expect(new Set(ids).size).toBe(1);
  const { rows } = await withOwner(db.pool, 'user_new', (client) =>
    client.query<{ action: string }>('SELECT action FROM audit_log'),
  );
  expect(rows).toEqual([{ action: 'owner.created' }]);
});

test('every table with an owner_id has forced row-level security', async () => {
  const { rows } = await admin.query<{ name: string; forced: boolean }>(`
    SELECT c.relname AS name, c.relrowsecurity AND c.relforcerowsecurity AS forced
    FROM pg_class c JOIN pg_attribute a ON a.attrelid = c.oid
    WHERE a.attname = 'owner_id' AND c.relkind = 'r' AND c.relnamespace = 'public'::regnamespace
    ORDER BY c.relname`);
  expect(rows).toEqual(CUSTOMER_TABLES.map((name) => ({ name, forced: true })));
});

test('only exact https origins are accepted', async () => {
  for (const origin of [
    'http://example.com',
    'https://*.example.com',
    'https://example.com/path',
    'https://user@example.com',
    'https://EXAMPLE.com',
  ]) {
    await expect(
      withOwner(db.pool, asha.clerkId, (client) =>
        client.query('INSERT INTO allowed_sites (owner_id, bot_id, origin) VALUES ($1, $2, $3)', [
          asha.id,
          asha.botId,
          origin,
        ]),
      ),
    ).rejects.toThrow(/check constraint/);
  }
});

test('running the migrations again changes nothing', async () => {
  expect(await migrate(db.migrationUrl)).toEqual([]);
});

test('an owner can delete only themselves, and all their rows go with them', async () => {
  await withOwner(db.pool, 'user_leaving', (client, owner) =>
    client.query("INSERT INTO bots (owner_id, name) VALUES ($1, 'x')", [owner.id]),
  );
  const { rowCount } = await withOwner(db.pool, 'user_leaving', (client) =>
    client.query('DELETE FROM owners'),
  );
  expect(rowCount).toBe(1); // a DELETE without WHERE still removed one owner only
  const { rows } = await admin.query<{ count: number }>(
    'SELECT count(*)::int AS count FROM bots WHERE owner_id NOT IN (SELECT id FROM owners)',
  );
  expect(rows[0]?.count).toBe(0);
  const others = await admin.query('SELECT id FROM owners WHERE id = ANY($1)', [
    [asha.id, ravi.id],
  ]);
  expect(others.rows).toHaveLength(2);
});

test('a public key leads to its own bot only, and never after it is cancelled', async () => {
  const find = async (key: string) =>
    (
      await db.pool.query<{ owner_id: string; bot_id: string }>('SELECT * FROM find_widget($1)', [
        key,
      ])
    ).rows;
  const key = `pub_R${'x'.repeat(31)}`;
  expect(await find(key)).toEqual([{ owner_id: ravi.id, bot_id: ravi.botId }]);
  for (const bad of ['', '%', `pub_${'x'.repeat(32)}`, key.toLowerCase()]) {
    expect(await find(bad)).toEqual([]);
  }
  await withOwner(db.pool, ravi.clerkId, (client) =>
    client.query('UPDATE widget_keys SET revoked_at = now()'),
  );
  expect(await find(key)).toEqual([]);
  expect(await find(`pub_A${'x'.repeat(31)}`)).toHaveLength(1);
});
