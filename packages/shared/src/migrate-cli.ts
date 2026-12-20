import { z } from 'zod';
import { EnvError, readEnv } from './env.js';
import { createLogger } from './logger.js';
import { migrate } from './migrate.js';

const log = createLogger('migrate');
try {
  const env = readEnv(z.object({ MIGRATION_DATABASE_URL: z.url() }));
  const applied = await migrate(env.MIGRATION_DATABASE_URL);
  log.info({ applied }, applied.length ? 'migrations applied' : 'database is up to date');
} catch (error) {
  if (error instanceof EnvError) console.error(error.message);
  else log.error({ err: error }, 'migration failed');
  process.exitCode = 1;
}
