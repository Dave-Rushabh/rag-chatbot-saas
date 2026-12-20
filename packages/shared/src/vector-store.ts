import { withOwnerId, type Pool } from './db.js';
import type { Passage, VectorStore } from './ports.js';

/** pgvector reads a vector from text such as [0.1,0.2]. */
export const toVector = (values: number[]) => `[${values.join(',')}]`;

/** Shown as the source when the owner wrote the answer. */
const OWN_ANSWER = 'Answer from the owner';

export class PgVectorStore implements VectorStore {
  constructor(private readonly pool: Pool) {}

  async search(input: Parameters<VectorStore['search']>[0]): Promise<Passage[]> {
    // "<=>" is the cosine distance: 0 means the same direction. Similarity is 1 - distance.
    const { rows } = await withOwnerId(this.pool, input.ownerId, (client) =>
      client.query<Passage>(
        `SELECT "documentId", title, page, text FROM (
           SELECT p.document_id AS "documentId", d.title, p.page, p.content AS text,
                  p.embedding <=> $4::vector AS distance
           FROM passages p JOIN documents d ON d.id = p.document_id
           WHERE p.owner_id = $1 AND p.bot_id = $2 AND p.embedding_model = $3
           UNION ALL
           SELECT id, $7, 0, 'Question: ' || question || ' Answer: ' || answer,
                  embedding <=> $4::vector
           FROM owner_answers
           WHERE owner_id = $1 AND bot_id = $2 AND embedding_model = $3
         ) AS found
         WHERE 1 - distance >= $5
         ORDER BY distance
         LIMIT $6`,
        [
          input.ownerId,
          input.botId,
          input.embeddingModel,
          toVector(input.vector),
          input.minSimilarity,
          input.limit,
          OWN_ANSWER,
        ],
      ),
    );
    return rows;
  }
}
