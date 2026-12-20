import { withOwner, withOwnerId, type DbClient, type Pool } from '@rag/shared';
import { randomUUID } from 'node:crypto';
import type { InChat } from './answer.js';
import { ApiError } from './errors.js';

/**
 * One reply to a visitor costs one credit. The credit is reserved before the model is called
 * and comes back when the reply is "I don't know" or fails, so the bot has no reason to guess.
 *
 * The database functions in migration 0005 do the counting. This code cannot write credits.
 */
export async function chargeForReply(
  pool: Pool,
  input: { ownerId: string; botId: string; sessionId: string; question: string; language: string },
  makeReply: () => Promise<InChat>,
): Promise<InChat & { replyId: string }> {
  const replyId = randomUUID();
  const reserved = await withOwnerId(pool, input.ownerId, (client) =>
    isTrue(client, 'SELECT reserve_credit($1) AS ok', [replyId]),
  );
  if (!reserved) throw new ApiError(402, 'no_credits');

  // No database connection is held while the model works. If this process stops here, the
  // database gives the credit back after 10 minutes.
  let reply: InChat;
  try {
    reply = await makeReply();
  } catch (error) {
    await withOwnerId(pool, input.ownerId, (client) => settle(client, replyId, false));
    throw error;
  }
  await withOwnerId(pool, input.ownerId, async (client) => {
    await settle(client, replyId, reply.answer !== null);
    await client.query(
      `INSERT INTO replies
         (id, owner_id, bot_id, session_id, question, answer, language, original_question)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        replyId,
        input.ownerId,
        input.botId,
        input.sessionId,
        reply.english.question,
        reply.english.answer?.slice(0, 4000) ?? null,
        input.language,
        input.language === 'en' ? null : input.question,
      ],
    );
  });
  return { ...reply, replyId };
}

const settle = (client: DbClient, replyId: string, spent: boolean) =>
  isTrue(client, 'SELECT settle_credit($1, $2) AS ok', [replyId, spent]);

async function isTrue(client: DbClient, sql: string, values: unknown[]): Promise<boolean> {
  const { rows } = await client.query<{ ok: boolean }>(sql, values);
  return rows[0]?.ok === true;
}

/** Numbers for the dashboard. Days are counted in UTC. */
export async function readCredits(pool: Pool, clerkUserId: string) {
  return withOwner(pool, clerkUserId, async (client) => {
    const batches = await client.query<{ remaining: number; credits: number; expiresAt: Date }>(
      `SELECT source, credits, remaining, expires_at AS "expiresAt" FROM credit_batches
       WHERE remaining > 0 AND expires_at > now() ORDER BY expires_at`,
    );
    const used = await client.query<{ today: number; month: number; week: number }>(
      `SELECT count(*) FILTER (WHERE created_at >= date_trunc('day', now(), 'UTC'))::int AS today,
              count(*) FILTER (WHERE created_at >= date_trunc('month', now(), 'UTC'))::int AS month,
              count(*) FILTER (WHERE created_at >= now() - interval '7 days')::int AS week
       FROM credit_ledger
       WHERE kind = 'spend' AND created_at >= now() - interval '32 days'`,
    );
    const payments = await client.query(
      `SELECT p.id, plans.name AS plan, p.credits, p.price_paise AS "pricePaise",
              p.provider, p.paid_at AS "paidAt"
       FROM payments p JOIN plans ON plans.id = p.plan_id
       WHERE p.paid_at IS NOT NULL ORDER BY p.paid_at DESC LIMIT 50`,
    );
    const plans = await client.query(
      `SELECT id, name, credits, price_paise AS "pricePaise", valid_days AS "validDays"
       FROM plans WHERE id <> 'free' ORDER BY price_paise`,
    );
    const available = batches.rows.reduce((sum, batch) => sum + batch.remaining, 0);
    const total = batches.rows.reduce((sum, batch) => sum + batch.credits, 0);
    const { today = 0, month = 0, week = 0 } = used.rows[0] ?? {};
    return {
      available,
      usedToday: today,
      usedThisMonth: month,
      /** A rough guess from the last 7 days. null when nothing was used. */
      daysLeft: week > 0 ? Math.floor(available / (week / 7)) : null,
      warnings: warningsFor(available, total, batches.rows),
      batches: batches.rows,
      payments: payments.rows as unknown[],
      plans: plans.rows as unknown[],
    };
  });
}

/** Shown in the dashboard. Sending them by email would need an email service. */
export function warningsFor(
  available: number,
  total: number,
  batches: { remaining: number; expiresAt: Date }[],
  now = Date.now(),
): string[] {
  if (available === 0) return ['empty'];
  const warnings: string[] = [];
  if (available <= total * 0.2) warnings.push('low');
  const week = 7 * 86_400_000;
  if (batches.some(({ expiresAt }) => expiresAt.getTime() - now < week)) warnings.push('expiring');
  return warnings;
}

/** Once per owner. The database remembers it. */
export const grantFreeCredits = (client: DbClient) =>
  isTrue(client, 'SELECT grant_free_credits() AS ok', []);
