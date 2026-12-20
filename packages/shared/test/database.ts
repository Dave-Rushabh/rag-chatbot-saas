import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { createPool, migrate } from '../src/index.js';

/**
 * Makes a new, empty database for one test file and removes it afterwards.
 * Needs a PostgreSQL where TEST_DATABASE_URL can create databases and roles.
 */
export async function createTestDatabase() {
  const adminUrl = process.env['TEST_DATABASE_URL'];
  if (!adminUrl) throw new Error('Set TEST_DATABASE_URL. See "Run the tests" in README.md.');

  const name = `test_${randomBytes(6).toString('hex')}`;
  const password = randomBytes(12).toString('hex');
  const admin = new pg.Client({ connectionString: adminUrl });
  await admin.connect();
  // Test files run one after another (see vitest.config.ts), so sharing one role is safe.
  await admin.query(`DO $$ BEGIN
    IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'app_user') THEN CREATE ROLE app_user; END IF;
  END $$`);
  await admin.query(`CREATE ROLE ${name} LOGIN PASSWORD '${password}' IN ROLE app_user`);
  await admin.query(`CREATE DATABASE ${name}`);

  const migrationUrl = new URL(adminUrl);
  migrationUrl.pathname = `/${name}`;
  await migrate(migrationUrl.href);

  // The app's own connection: a login with exactly the permissions of app_user.
  const appUrl = new URL(migrationUrl);
  appUrl.username = name;
  appUrl.password = password;
  const pool = createPool(appUrl.href);

  return {
    pool,
    appUrl: appUrl.href,
    migrationUrl: migrationUrl.href,
    async drop() {
      await pool.end();
      // Without FORCE, PostgreSQL waits a few seconds for closing connections, and a test
      // that forgets to close one fails here.
      await admin.query(`DROP DATABASE ${name}`);
      await admin.query(`DROP ROLE ${name}`);
      await admin.end();
    },
  };
}
