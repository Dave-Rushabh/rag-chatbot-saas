import { isAlive } from './heartbeat.js';

// Run by the Docker health check.
process.exit((await isAlive(process.env['REDIS_URL'] ?? '')) ? 0 : 1);
