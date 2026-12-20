import { toVector, withOwner, withOwnerId, type Embedder, type Pool } from '@rag/shared';
import { ApiError } from './errors.js';
import type { Visitor } from './visitor.js';

/** What needs the owner's attention: open questions, bad replies, messages and copied tags. */
export async function readInbox(pool: Pool, clerkUserId: string) {
  return withOwner(pool, clerkUserId, async (client) => {
    const replies = await client.query<{ answer: string | null }>(
      `SELECT id, question, answer, language, original_question AS "originalQuestion",
              created_at AS "createdAt"
       FROM replies
       WHERE NOT done AND (answer IS NULL OR helpful = false)
       ORDER BY created_at DESC, id LIMIT 100`,
    );
    const messages = await client.query(
      `SELECT id, email, message, created_at AS "createdAt" FROM contact_messages
       ORDER BY created_at DESC, id LIMIT 100`,
    );
    const ownAnswers = await client.query(
      'SELECT id, question, answer FROM owner_answers ORDER BY created_at DESC, id LIMIT 100',
    );
    const blocked = await client.query(
      `SELECT id, origin, tries, last_seen AS "lastSeen" FROM blocked_sites
       ORDER BY last_seen DESC, id`,
    );
    return {
      unanswered: replies.rows.filter((reply) => reply.answer === null),
      unhelpful: replies.rows.filter((reply) => reply.answer !== null),
      messages: messages.rows as unknown[],
      ownAnswers: ownAnswers.rows as unknown[],
      blocked: blocked.rows as unknown[],
    };
  });
}

const MAX_OWN_ANSWERS = 200;

/** Saves the owner's answer, so that the bot finds it next time, and closes the reply. */
export async function answerReply(
  { pool, embedder }: { pool: Pool; embedder: Embedder },
  clerkUserId: string,
  replyId: string,
  answer: string,
): Promise<void> {
  const reply = await withOwner(pool, clerkUserId, async (client, owner) => {
    const { rows } = await client.query<{ question: string; botId: string; count: number }>(
      `SELECT question, bot_id AS "botId", (SELECT count(*)::int FROM owner_answers) AS count
       FROM replies WHERE id = $1`,
      [replyId],
    );
    if (!rows[0]) throw new ApiError(404, 'not_found');
    return { ...rows[0], ownerId: owner.id };
  });
  if (reply.count >= MAX_OWN_ANSWERS) throw new ApiError(409, 'too_many_answers');
  const [vector] = await embedder.embed([`${reply.question}\n${answer}`], 'passage');
  if (!vector) throw new Error('No vector');
  await withOwnerId(pool, reply.ownerId, async (client) => {
    await client.query(
      `INSERT INTO owner_answers (owner_id, bot_id, question, answer, embedding_model, embedding)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [reply.ownerId, reply.botId, reply.question, answer, embedder.name, toVector(vector)],
    );
    await client.query('UPDATE replies SET done = true WHERE id = $1', [replyId]);
  });
}

async function changeOne(pool: Pool, clerkUserId: string, sql: string, id: string) {
  const { rowCount } = await withOwner(pool, clerkUserId, (client) => client.query(sql, [id]));
  if (rowCount === 0) throw new ApiError(404, 'not_found');
}
export const closeReply = (pool: Pool, clerkUserId: string, id: string) =>
  changeOne(pool, clerkUserId, 'UPDATE replies SET done = true WHERE id = $1', id);
export const deleteMessage = (pool: Pool, clerkUserId: string, id: string) =>
  changeOne(pool, clerkUserId, 'DELETE FROM contact_messages WHERE id = $1', id);
/** Hides a website from the list. It comes back when it tries again. */
export const deleteBlockedSite = (pool: Pool, clerkUserId: string, id: string) =>
  changeOne(pool, clerkUserId, 'DELETE FROM blocked_sites WHERE id = $1', id);
export const deleteOwnAnswer = (pool: Pool, clerkUserId: string, id: string) =>
  changeOne(pool, clerkUserId, 'DELETE FROM owner_answers WHERE id = $1', id);

/** A visitor can rate only replies of their own session. */
export async function rateReply(pool: Pool, visitor: Visitor, id: string, helpful: boolean) {
  const { rowCount } = await withOwnerId(pool, visitor.ownerId, (client) =>
    client.query(
      'UPDATE replies SET helpful = $3 WHERE id = $1 AND bot_id = $2 AND session_id = $4',
      [id, visitor.botId, helpful, visitor.sessionId],
    ),
  );
  if (rowCount === 0) throw new ApiError(404, 'not_found');
}

export async function leaveMessage(
  pool: Pool,
  visitor: Visitor,
  { email, message }: { email: string; message: string },
) {
  await withOwnerId(pool, visitor.ownerId, (client) =>
    client.query(
      'INSERT INTO contact_messages (owner_id, bot_id, email, message) VALUES ($1, $2, $3, $4)',
      [visitor.ownerId, visitor.botId, email, message],
    ),
  );
}
