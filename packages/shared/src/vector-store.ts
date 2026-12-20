import { withOwnerId, type Pool } from './db.js';
import type { Passage, VectorStore } from './ports.js';

/** pgvector reads a vector from text such as [0.1,0.2]. */
export const toVector = (values: number[]) => `[${values.join(',')}]`;

export class PgVectorStore implements VectorStore {
  constructor(private readonly pool: Pool) {}

  async search(input: Parameters<VectorStore['search']>[0]): Promise<Passage[]> {
    // "<=>" is the cosine distance: 0 means the same direction. Similarity is 1 - distance.
    const { rows } = await withOwnerId(this.pool, input.ownerId, (client) =>
      client.query<Passage>(
        `SELECT p.document_id AS "documentId", d.title, p.page, p.content AS text
         FROM passages p JOIN documents d ON d.id = p.document_id
         WHERE p.owner_id = $1 AND p.bot_id = $2 AND p.embedding_model = $3
           AND 1 - (p.embedding <=> $4::vector) >= $5
         ORDER BY p.embedding <=> $4::vector
         LIMIT $6`,
        [
          input.ownerId,
          input.botId,
          input.embeddingModel,
          toVector(input.vector),
          input.minSimilarity,
          input.limit,
        ],
      ),
    );
    return rows;
  }
}
