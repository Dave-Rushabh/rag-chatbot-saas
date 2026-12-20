import { LIMITS, type DocumentFailure } from '@rag/shared';
import { extname } from 'node:path';
import { Worker } from 'node:worker_threads';

/** The file itself is the problem, so trying again does not help. */
export class DocumentError extends Error {
  override name = 'DocumentError';
  constructor(readonly failure: DocumentFailure) {
    super(failure);
  }
}

type Reply = { pages: string[] } | { failure: DocumentFailure };

// The tests run the .ts file, the production build runs the .js file.
const THREAD = new URL(`./extract-thread${extname(import.meta.url)}`, import.meta.url);

/** Returns the text of each page. Stops a file that needs too much time or memory. */
export function extractPages(
  bytes: Uint8Array,
  options: { timeoutMs?: number; maxPages?: number; maxCharacters?: number } = {},
): Promise<string[]> {
  const { timeoutMs = 60_000, maxPages = LIMITS.pages } = options;
  const { maxCharacters = LIMITS.characters } = options;
  return new Promise((resolve, reject) => {
    const thread = new Worker(THREAD, {
      workerData: { bytes, maxPages, maxCharacters },
      env: {}, // the thread that reads untrusted files does not get the database password
      resourceLimits: { maxOldGenerationSizeMb: 512 },
    });
    const timer = setTimeout(() => {
      finish(() => {
        reject(new DocumentError('too_slow'));
      });
    }, timeoutMs);
    const finish = (settle: () => void) => {
      clearTimeout(timer);
      void thread.terminate();
      settle();
    };
    thread.once('message', (reply: Reply) => {
      finish(() => {
        if ('pages' in reply) resolve(reply.pages);
        else reject(new DocumentError(reply.failure));
      });
    });
    // For example: out of memory.
    thread.once('error', () => {
      finish(() => {
        reject(new DocumentError('unreadable'));
      });
    });
  });
}
