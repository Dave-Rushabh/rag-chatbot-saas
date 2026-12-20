import { createHash } from 'node:crypto';
import type { Language } from './languages.js';
import type { ChatModel, ChatReply, Embedder, Passage, Turn } from './ports.js';

const COMMON = new Set(
  'the and for are you your our with what when where who how does can'.split(' '),
);

const words = (text: string) =>
  new Set(
    (text.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? []).filter((word) => !COMMON.has(word)),
  );

/**
 * Not AI. It always gives the same output for the same input, so tests and CI need no
 * model download. It returns the passage that shares the most words with the question.
 */
export class FakeChatModel implements ChatModel {
  readonly name = 'fake';

  /** The load test waits here as long as a real model would, without using the processor. */
  constructor(private readonly delayMs = 0) {}

  async reply(question: string, passages: Passage[]): Promise<ChatReply> {
    if (this.delayMs > 0) await new Promise((resolve) => setTimeout(resolve, this.delayMs));
    const asked = words(question);
    let best: { passage: Passage; score: number } | undefined;
    for (const passage of passages) {
      const score = [...words(passage.text)].filter((word) => asked.has(word)).length;
      if (score > (best?.score ?? 0)) best = { passage, score };
    }
    return best
      ? { answer: best.passage.text, sources: [best.passage] }
      : { answer: null, sources: [] };
  }

  rewrite(question: string, history: Turn[]): Promise<string> {
    return Promise.resolve([history.at(-1)?.question, question].join(' ').trim());
  }

  /** Only marks the text: "[ar] Hello" stands for Hello in Arabic. */
  translate(text: string, _from: Language, to: Language): Promise<string | null> {
    const plain = text.replace(/^\[[a-z]{2}\] /, '');
    return Promise.resolve(to === 'en' ? plain : `[${to}] ${plain}`);
  }
}

/** Gives each word a fixed position in the vector, then scales the vector to length 1. */
export class FakeEmbedder implements Embedder {
  readonly name = 'fake';
  readonly minSimilarity = 0.05;

  embed(texts: string[]): Promise<number[][]> {
    return Promise.resolve(
      texts.map((text) => {
        const vector = new Array<number>(768).fill(0);
        // Keeps a text without known words valid: a vector of zeros has no direction.
        vector[0] = 0.01;
        for (const word of words(text)) {
          const hash = createHash('sha256').update(word).digest().readUInt32BE(0);
          const index = 1 + (hash % 767);
          vector[index] = (vector[index] ?? 0) + 1;
        }
        const length = Math.hypot(...vector);
        return vector.map((value) => value / length);
      }),
    );
  }
}
