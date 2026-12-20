import { appendFileSync, readFileSync } from 'node:fs';
import pg from 'pg';

/** After the load test: were the credits counted exactly? Prints the result. */
const read = (name: string): unknown =>
  JSON.parse(readFileSync(new URL(name, import.meta.url), 'utf8'));
const target = read('./.target.json') as { ownerId: string; credits: number };
const result = read('./.result.json') as Record<string, string | number>;

const admin = new pg.Client({ connectionString: process.env['LOAD_ADMIN_DATABASE_URL'] });
await admin.connect();
const { rows } = await admin.query<{ remaining: number; history: number; spent: number }>(
  `SELECT (SELECT sum(remaining)::int FROM credit_batches WHERE owner_id = $1) AS remaining,
          (SELECT sum(amount)::int FROM credit_ledger WHERE owner_id = $1) AS history,
          (SELECT count(*)::int FROM credit_ledger WHERE owner_id = $1 AND kind = 'spend') AS spent`,
  [target.ownerId],
);
await admin.end();
const [credits] = rows;
if (!credits) throw new Error('No credits found');
const used = target.credits - credits.remaining;
// A visitor who leaves during the last answer does not see it, but it was still answered.
const difference = credits.spent - Number(result['answered']);
const exact =
  used === credits.spent &&
  credits.history === credits.remaining &&
  difference >= 0 &&
  difference <= 100;

const report = [
  '## Load test',
  '',
  '| Measure | Result |',
  '| --- | --- |',
  ...Object.entries(result).map(([name, value]) => `| ${name} | ${value} |`),
  `| credits used | ${used} |`,
  `| answers stored as spent | ${credits.spent} |`,
  `| credits are exact | ${exact ? 'yes' : 'NO'} |`,
  '',
].join('\n');
console.log(report);
const summary = process.env['GITHUB_STEP_SUMMARY'];
if (summary) appendFileSync(summary, report);
if (!exact) process.exitCode = 1;
