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
export async function withOwner<T>(
  pool: Pool,
  clerkUserId: string,
  work: (client: DbClient, owner: Owner) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT set_config('app.clerk_user_id', $1, true)", [clerkUserId]);
    const owner = await findOrCreateOwner(client, clerkUserId);
    await client.query("SELECT set_config('app.owner_id', $1, true)", [owner.id]);
    if (owner.isNew) {
      await client.query("INSERT INTO audit_log (owner_id, action) VALUES ($1, 'owner.created')", [
        owner.id,
      ]);
    }
    const result = await work(client, { id: owner.id, createdAt: owner.createdAt });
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
