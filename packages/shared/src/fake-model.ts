import { createHash } from 'node:crypto';
import type { ChatModel, ChatReply, Embedder, Passage } from './ports.js';

const words = (text: string) => new Set(text.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? []);

/**
 * Not AI. It always gives the same output for the same input, so tests and CI need no
 * model download. It returns the passage that shares the most words with the question.
 */
export class FakeChatModel implements ChatModel {
  reply(question: string, passages: Passage[]): Promise<ChatReply> {
    const asked = words(question);
    let best: { passage: Passage; score: number } | undefined;
    for (const passage of passages) {
      const score = [...words(passage.text)].filter((word) => asked.has(word)).length;
      if (score > (best?.score ?? 0)) best = { passage, score };
    }
    return Promise.resolve(
      best ? { answer: best.passage.text, sources: [best.passage] } : { answer: null, sources: [] },
    );
  }
}

/** Turns each word into a fixed position, then scales the vector to length 1. */
export class FakeEmbedder implements Embedder {
  readonly dimensions = 64;

  embed(text: string): Promise<number[]> {
    const vector = new Array<number>(this.dimensions).fill(0);
    for (const word of words(text)) {
      const index = createHash('sha256').update(word).digest().readUInt32BE(0) % this.dimensions;
      vector[index] = (vector[index] ?? 0) + 1;
    }
    const length = Math.hypot(...vector) || 1;
    return Promise.resolve(vector.map((value) => value / length));
  }
}
