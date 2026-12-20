/**
 * Small interfaces ("ports") around every outside part, so each one can be swapped
 * without touching the rest of the code.
 */

export interface Passage {
  documentId: string;
  title: string;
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

/** Not built yet. Stage 4: a fake provider first, then Razorpay test mode. */
export interface PaymentProvider {
  createOrder(input: { ownerId: string; planId: string }): Promise<{ orderId: string }>;
  /** Must check the signature on the raw body. Returns null when it does not match. */
  verifyWebhook(
    rawBody: Uint8Array,
    signature: string,
  ): { eventId: string; orderId: string } | null;
}
