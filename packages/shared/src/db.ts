import pg from 'pg';

export type Pool = pg.Pool;
export type DbClient = pg.PoolClient;

export interface Owner {
  id: string;
  createdAt: Date;
}

export function createPool(connectionString: string): Pool {
  return new pg.Pool({
    connectionString,
    max: 10,
    connectionTimeoutMillis: 5_000,
    statement_timeout: 15_000,
  });
}

/**
 * Runs `work` inside one transaction as one owner.
 *
 * PostgreSQL row-level security compares every row with `app.owner_id`, so a query
 * that forgets its WHERE clause still cannot see another owner's rows.
 *
 * `clerkUserId` must come from a verified token, never from the request.
 * The settings are local to the transaction (third argument `true`), so they cannot
 * leak to the next request that uses the same pooled connection.
 */
export function withOwner<T>(
  pool: Pool,
  clerkUserId: string,
  work: (client: DbClient, owner: Owner) => Promise<T>,
): Promise<T> {
  return inTransaction(pool, async (client) => {
    await client.query("SELECT set_config('app.clerk_user_id', $1, true)", [clerkUserId]);
    const owner = await findOrCreateOwner(client, clerkUserId);
    await setOwner(client, owner.id);
    if (owner.isNew) await audit(client, owner.id, 'owner.created');
    return work(client, { id: owner.id, createdAt: owner.createdAt });
  });
}

/**
 * The same protection, for code that already knows the owner's id: background jobs, and
 * steps that follow withOwner. Never pass an id that came from a request.
 */
export function withOwnerId<T>(
  pool: Pool,
  ownerId: string,
  work: (client: DbClient) => Promise<T>,
): Promise<T> {
  return inTransaction(pool, async (client) => {
    await setOwner(client, ownerId);
    return work(client);
  });
}

/** Adds a line to the history. Details must not contain personal data. */
export async function audit(
  client: DbClient,
  ownerId: string,
  action: string,
  details: Record<string, string | number> = {},
): Promise<void> {
  await client.query('INSERT INTO audit_log (owner_id, action, details) VALUES ($1, $2, $3)', [
    ownerId,
    action,
    details,
  ]);
}

/**
 * Deletes an owner and everything that belongs to them, once per message id. Returns the
 * files to remove afterwards.
 */
export function deleteOwnerOnce(
  pool: Pool,
  event: { provider: 'clerk'; id: string },
  clerkUserId: string,
): Promise<string[]> {
  return inTransaction(pool, async (client) => {
    if (!(await isNewEvent(client, event))) return [];
    await client.query("SELECT set_config('app.clerk_user_id', $1, true)", [clerkUserId]);
    const { rows } = await client.query<{ id: string }>(
      'SELECT id FROM owners WHERE clerk_user_id = $1',
      [clerkUserId],
    );
    if (!rows[0]) return [];
    await setOwner(client, rows[0].id);
    const files = await client.query<{ key: string }>(
      `SELECT storage_key AS key FROM document_versions
       UNION ALL SELECT logo_key FROM bots WHERE logo_key IS NOT NULL`,
    );
    await client.query('DELETE FROM owners WHERE id = $1', [rows[0].id]);
    return files.rows.map((row) => row.key);
  });
}

/** Stores the message id in the same transaction as its effect: both happen, or neither. */
async function isNewEvent(client: DbClient, event: { provider: string; id: string }) {
  const { rowCount } = await client.query(
    `INSERT INTO webhook_events (provider, event_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
    [event.provider, event.id],
  );
  return rowCount === 1;
}

async function setOwner(client: DbClient, ownerId: string) {
  await client.query("SELECT set_config('app.owner_id', $1, true)", [ownerId]);
}

async function inTransaction<T>(pool: Pool, work: (client: DbClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await work(client);
    await client.query('COMMIT');
    client.release();
    return result;
  } catch (error) {
    try {
      await client.query('ROLLBACK');
      client.release();
    } catch {
      // The connection is in an unknown state, so close it instead of reusing it.
      client.release(true);
    }
    throw error;
  }
}

async function findOrCreateOwner(
  client: DbClient,
  clerkUserId: string,
): Promise<Owner & { isNew: boolean }> {
  const select = 'SELECT id, created_at AS "createdAt" FROM owners WHERE clerk_user_id = $1';
  const found = await client.query<Owner>(select, [clerkUserId]);
  if (found.rows[0]) return { ...found.rows[0], isNew: false };

  // Two first requests can arrive together. Only one inserts; the other reads that row.
  const inserted = await client.query<Owner>(
    `INSERT INTO owners (clerk_user_id) VALUES ($1)
     ON CONFLICT (clerk_user_id) DO NOTHING
     RETURNING id, created_at AS "createdAt"`,
    [clerkUserId],
  );
  if (inserted.rows[0]) return { ...inserted.rows[0], isNew: true };

  const again = await client.query<Owner>(select, [clerkUserId]);
  if (again.rows[0]) return { ...again.rows[0], isNew: false };
  throw new Error('Owner row could not be read or created');
}
