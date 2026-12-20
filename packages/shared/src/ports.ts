/**
 * Small interfaces ("ports") around every outside part, so each one can be swapped
 * without touching the rest of the code.
 */

import type { Language } from './languages.js';

export interface Passage {
  /** The document, or the owner's own answer. */
  documentId: string;
  title: string;
  /** 0 for an answer that the owner wrote. */
  page: number;
  text: string;
}

/** How the bot writes. A fixed list, so that nobody can add rules for the model here. */
export type Tone = 'friendly' | 'formal' | 'brief';

export interface ChatReply {
  /** null means "I don't know". */
  answer: string | null;
  /** The passages that the answer came from. */
  sources: Passage[];
}

/** An earlier question in the same chat, with its answer. */
export interface Turn {
  question: string;
  answer: string | null;
}

/** Ollama (ollama.ts), or the fake one for tests (fake-model.ts). Later: Amazon Bedrock. */
export interface ChatModel {
  readonly name: string;
  reply(question: string, passages: Passage[], tone?: Tone): Promise<ChatReply>;
  /** Turns "And on Sunday?" into a question that makes sense without the earlier ones. */
  rewrite(question: string, history: Turn[]): Promise<string>;
  /** null when the model gave nothing that can be used. The caller checks the meaning. */
  translate(text: string, from: Language, to: Language): Promise<string | null>;
}

/** Ollama, or the fake one for tests. */
export interface Embedder {
  readonly name: string;
  /** Passages less similar to the question than this are ignored. It differs per model. */
  readonly minSimilarity: number;
  embed(texts: string[], kind: 'question' | 'passage'): Promise<number[][]>;
}

/** pgvector (vector-store.ts). Every call names the owner, and row-level security checks it. */
export interface VectorStore {
  search(input: {
    ownerId: string;
    botId: string;
    embeddingModel: string;
    vector: number[];
    limit: number;
    minSimilarity: number;
  }): Promise<Passage[]>;
}

/** A folder on disk (files.ts). Keys are random and never use the uploaded file name. */
export interface FileStore {
  put(key: string, data: Uint8Array): Promise<void>;
  get(key: string): Promise<Uint8Array>;
  remove(key: string): Promise<void>;
}

/** BullMQ on Redis (created in apps/api/src/main.ts). */
export interface JobQueue<Job> {
  add(job: Job): Promise<void>;
}
