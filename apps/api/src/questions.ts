import { LANGUAGE_CODES, LIMITS } from '@rag/shared';
import { z } from 'zod';

/** The same rules for the owner's test chat and for visitors. */
export const questionBody = z.strictObject({
  question: z.string().trim().min(3).max(LIMITS.questionCharacters),
  language: z.enum(LANGUAGE_CODES).default('en'),
  // In English, from our earlier replies. Sent by the browser, so it is only a hint for understanding the question. The answer
  // still comes from the documents, and still has to match them.
  history: z
    .array(
      z.strictObject({
        question: z.string().max(LIMITS.questionCharacters),
        answer: z.string().max(LIMITS.historyAnswerCharacters).nullable(),
      }),
    )
    .max(LIMITS.historyTurns)
    .default([]),
});
