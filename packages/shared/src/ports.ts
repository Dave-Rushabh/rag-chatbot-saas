/**
 * Small interfaces ("ports") around every outside part, so each one can be swapped
 * without touching the rest of the code.
 *
 * Stage 0 has a real implementation of ChatModel and Embedder only: the fake ones used
 * in tests (fake-model.ts). The others describe the shape that later stages fill in.
 */

export interface Passage {
  documentId: string;
  page: number;
  text: string;
}

export interface ChatReply {
  /** null means "I don't know". */
  answer: string | null;
  sources: Passage[];
}

/** Stage 1: Ollama. Later: Amazon Bedrock. */
export interface ChatModel {
  reply(question: string, passages: Passage[]): Promise<ChatReply>;
}

/** Stage 1: Ollama. */
export interface Embedder {
  readonly dimensions: number;
  embed(text: string): Promise<number[]>;
}

/** Stage 1: pgvector. Every call names the owner, and row-level security checks it again. */
export interface VectorStore {
  add(
    ownerId: string,
    botId: string,
    items: { passage: Passage; vector: number[] }[],
  ): Promise<void>;
  search(ownerId: string, botId: string, vector: number[], limit: number): Promise<Passage[]>;
  removeDocument(ownerId: string, documentId: string): Promise<void>;
}

/** Stage 1: a local Docker volume. Keys are random and never use the uploaded file name. */
export interface FileStore {
  put(key: string, data: Uint8Array): Promise<void>;
  get(key: string): Promise<Uint8Array>;
  remove(key: string): Promise<void>;
}

/** Stage 1: BullMQ on Redis. */
export interface JobQueue<Job> {
  add(job: Job): Promise<void>;
}

/** Stage 4: a fake provider first, then Razorpay test mode. */
export interface PaymentProvider {
  createOrder(input: { ownerId: string; planId: string }): Promise<{ orderId: string }>;
  /** Must check the signature on the raw body. Returns null when it does not match. */
  verifyWebhook(
    rawBody: Uint8Array,
    signature: string,
  ): { eventId: string; orderId: string } | null;
}
