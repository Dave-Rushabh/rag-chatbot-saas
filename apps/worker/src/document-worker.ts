import { DOCUMENT_QUEUE, type DocumentJob, type Logger } from '@rag/shared';
import { UnrecoverableError, Worker, type WorkerOptions } from 'bullmq';
import type { Redis } from 'ioredis';
import { DocumentError } from './extract.js';
import { markFailed, processDocument, type ProcessOptions } from './process-document.js';

/** Takes document jobs from the queue, one at a time, because the model uses all the CPU. */
export function startDocumentWorker(
  options: ProcessOptions & {
    connection: Redis;
    log: Logger;
    queueName?: string;
    settings?: Pick<WorkerOptions, 'stalledInterval' | 'maxStalledCount'>;
  },
) {
  const { pool, log, connection, queueName = DOCUMENT_QUEUE } = options;
  const worker = new Worker<DocumentJob>(
    queueName,
    async (job) => {
      try {
        await processDocument(options, job.data);
        log.info({ versionId: job.data.versionId }, 'document processed');
      } catch (error) {
        const lastTry = job.attemptsMade + 1 >= (job.opts.attempts ?? 1);
        if (error instanceof DocumentError) {
          await markFailed(pool, job.data, error.failure);
          throw new UnrecoverableError(error.failure);
        }
        if (lastTry) await markFailed(pool, job.data, 'internal');
        throw error; // BullMQ tries again later
      }
    },
    { connection, concurrency: 1, ...options.settings },
  );
  worker.on('failed', (job, error) => {
    log.warn({ versionId: job?.data.versionId, reason: error.name }, 'document job failed');
    // A file that crashes the whole worker never reaches the catch block above. BullMQ gives
    // up after the second crash, and the owner must not see "Reading" for ever.
    if (job && error instanceof UnrecoverableError) {
      markFailed(pool, job.data, 'internal').catch((cause: unknown) => {
        log.error({ err: cause }, 'document could not be marked as failed');
      });
    }
  });
  worker.on('error', (error) => {
    log.error({ err: error }, 'worker error');
  });
  return worker;
}
