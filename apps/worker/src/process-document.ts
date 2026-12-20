import {
  toVector,
  withOwnerId,
  type DocumentFailure,
  type DocumentJob,
  type Embedder,
  type FileStore,
  type Pool,
} from '@rag/shared';
import { DocumentError, extractPages } from './extract.js';
import { splitPages } from './split.js';

export interface ProcessOptions {
  pool: Pool;
  files: FileStore;
  embedder: Embedder;
}

interface Version {
  documentId: string;
  botId: string;
  storageKey: string;
}

const BATCH = 16;

/**
 * Turns one uploaded PDF into searchable passages. Safe to run twice for the same version:
 * the passages are written in one transaction that first removes the old ones.
 */
export async function processDocument(options: ProcessOptions, job: DocumentJob): Promise<void> {
  const { pool, files, embedder } = options;
  const version = await withOwnerId(pool, job.ownerId, async (client) => {
    const { rows } = await client.query<Version>(
      `UPDATE document_versions v SET status = 'processing'
       FROM documents d
       WHERE v.id = $1 AND d.id = v.document_id AND v.status IN ('uploaded', 'processing')
       RETURNING d.id AS "documentId", d.bot_id AS "botId", v.storage_key AS "storageKey"`,
      [job.versionId],
    );
    return rows[0];
  });
  if (!version) return; // deleted, or already finished

  const pages = await extractPages(await files.get(version.storageKey));
  const passages = splitPages(pages);
  if (passages.length === 0) throw new DocumentError('no_text'); // for example, a scan

  // The database is not locked while the model works, because that can take minutes.
  const vectors: string[] = [];
  for (let start = 0; start < passages.length; start += BATCH) {
    const texts = passages.slice(start, start + BATCH).map((passage) => passage.text);
    vectors.push(...(await embedder.embed(texts, 'passage')).map(toVector));
  }

  await withOwnerId(pool, job.ownerId, async (client) => {
    // Locks the row. If the owner deleted the document meanwhile, there is nothing to save.
    const { rowCount } = await client.query(
      `UPDATE document_versions SET status = 'ready', page_count = $2
       WHERE id = $1 AND status = 'processing'`,
      [job.versionId, pages.length],
    );
    if (rowCount === 0) return;
    await client.query('DELETE FROM passages WHERE version_id = $1', [job.versionId]);
    await client.query(
      `INSERT INTO passages
         (owner_id, bot_id, document_id, version_id, embedding_model, page, content, embedding)
       SELECT $1, $2, $3, $4, $5, page, content, embedding::vector
       FROM unnest($6::int[], $7::text[], $8::text[]) AS t (page, content, embedding)`,
      [
        job.ownerId,
        version.botId,
        version.documentId,
        job.versionId,
        embedder.name,
        passages.map((passage) => passage.page),
        passages.map((passage) => passage.text),
        vectors,
      ],
    );
  });
}

export async function markFailed(
  pool: Pool,
  job: DocumentJob,
  failure: DocumentFailure,
): Promise<void> {
  await withOwnerId(pool, job.ownerId, (client) =>
    client.query(
      `UPDATE document_versions SET status = 'failed', failure = $2
       WHERE id = $1 AND status IN ('uploaded', 'processing')`,
      [job.versionId, failure],
    ),
  );
}
