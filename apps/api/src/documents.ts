import {
  audit,
  LIMITS,
  withOwner,
  withOwnerId,
  type DbClient,
  type DocumentJob,
  type FileStore,
  type JobQueue,
  type Pool,
} from '@rag/shared';
import { createHash, randomUUID } from 'node:crypto';
import { ApiError } from './errors.js';

export interface DocumentServices {
  pool: Pool;
  files: FileStore;
  queue: JobQueue<DocumentJob>;
}

/**
 * Every owner has one bot for now. It is created when it is first needed. The lock makes two
 * requests at the same moment wait for each other. It ends with the transaction.
 */
export async function getBotId(client: DbClient, ownerId: string): Promise<string> {
  await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [ownerId]);
  const found = await client.query<{ id: string }>(
    'SELECT id FROM bots ORDER BY created_at, id LIMIT 1',
  );
  if (found.rows[0]) return found.rows[0].id;
  const created = await client.query<{ id: string }>(
    "INSERT INTO bots (owner_id, name) VALUES ($1, 'My chatbot') RETURNING id",
    [ownerId],
  );
  if (!created.rows[0]) throw new Error('Bot could not be created');
  return created.rows[0].id;
}

export async function listDocuments(pool: Pool, clerkUserId: string) {
  return withOwner(pool, clerkUserId, async (client) => {
    const { rows } = await client.query(
      `SELECT d.id, d.title, v.status, v.failure, v.page_count AS "pageCount",
              d.created_at AS "createdAt"
       FROM documents d JOIN document_versions v ON v.document_id = d.id
       ORDER BY d.created_at DESC, d.id`,
    );
    return rows as unknown[];
  });
}

/** The name is only shown as text. It is never used as a path. */
export function cleanTitle(header: string | undefined): string {
  let name = '';
  try {
    name = decodeURIComponent(header ?? '');
  } catch {
    // Not valid text. The default below is used.
  }
  const title = name
    .replace(/[\p{Cc}\p{Cf}]/gu, '')
    .replace(/^.*[\\/]/, '')
    .replace(/\.pdf$/i, '')
    .trim();
  return Array.from(title).slice(0, 200).join('') || 'Untitled document';
}

export async function addDocument(
  { pool, files, queue }: DocumentServices,
  clerkUserId: string,
  { title, data }: { title: string; data: Uint8Array },
) {
  // The browser's file type can be wrong or false, so look at the first bytes as well.
  // The worker does the full check when it opens the file.
  if (Buffer.from(data.subarray(0, 5)).toString('latin1') !== '%PDF-') {
    throw new ApiError(415, 'not_a_pdf');
  }

  const storageKey = randomUUID();
  await files.put(storageKey, data);
  let saved: { ownerId: string; documentId: string; versionId: string };
  try {
    saved = await withOwner(pool, clerkUserId, async (client, owner) => {
      const botId = await getBotId(client, owner.id); // also locks, so the count is safe
      const { rows: counts } = await client.query<{ count: number }>(
        'SELECT count(*)::int AS count FROM documents',
      );
      if ((counts[0]?.count ?? 0) >= LIMITS.documentsPerOwner) {
        throw new ApiError(409, 'too_many_documents');
      }
      const { rows } = await client.query<{ documentId: string; versionId: string }>(
        `WITH document AS (
           INSERT INTO documents (owner_id, bot_id, title) VALUES ($1, $2, $3) RETURNING id
         )
         INSERT INTO document_versions (owner_id, document_id, version, storage_key, sha256)
         SELECT $1, id, 1, $4, $5 FROM document
         RETURNING document_id AS "documentId", id AS "versionId"`,
        [owner.id, botId, title, storageKey, createHash('sha256').update(data).digest('hex')],
      );
      if (!rows[0]) throw new Error('Document could not be saved');
      await audit(client, owner.id, 'document.uploaded', { documentId: rows[0].documentId });
      return { ownerId: owner.id, ...rows[0] };
    });
  } catch (error) {
    await files.remove(storageKey);
    throw error;
  }

  const { ownerId, documentId, versionId } = saved;
  try {
    await queue.add({ ownerId, versionId });
  } catch (error) {
    // Without a job the document would wait for ever, so show it as failed.
    await withOwnerId(pool, ownerId, (client) =>
      client.query(
        "UPDATE document_versions SET status = 'failed', failure = 'internal' WHERE id = $1",
        [versionId],
      ),
    );
    throw error;
  }
  return { id: documentId, title, status: 'uploaded' };
}

/** Deletes the document, its passages and its file. */
export async function deleteDocument(
  { pool, files }: DocumentServices,
  clerkUserId: string,
  documentId: string,
): Promise<void> {
  const keys = await withOwner(pool, clerkUserId, async (client, owner) => {
    const versions = await client.query<{ key: string }>(
      'SELECT storage_key AS key FROM document_versions WHERE document_id = $1',
      [documentId],
    );
    const { rowCount } = await client.query('DELETE FROM documents WHERE id = $1', [documentId]);
    // Another owner's document looks exactly like one that does not exist.
    if (rowCount === 0) throw new ApiError(404, 'not_found');
    await audit(client, owner.id, 'document.deleted', { documentId });
    return versions.rows.map((row) => row.key);
  });
  for (const key of keys) await files.remove(key);
}
