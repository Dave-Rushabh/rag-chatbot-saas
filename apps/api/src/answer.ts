import type { ChatModel, ChatReply, Embedder, Passage, Tone, Turn, VectorStore } from '@rag/shared';

export interface AnswerServices {
  store: VectorStore;
  embedder: Embedder;
  model: ChatModel;
}

const DO_NOT_KNOW: ChatReply = { answer: null, sources: [] };

export interface Question {
  ownerId: string;
  botId: string;
  question: string;
  history?: Turn[];
  tone?: Tone;
}

/**
 * Answers one question of a chat. A follow-up is first written as a full question, so that the
 * search and all checks work on one question without the earlier ones.
 */
export async function answerInChat(
  services: AnswerServices,
  { question, history = [], ...bot }: Question,
): Promise<ChatReply & { searchedFor: string }> {
  const searchedFor =
    history.length > 0 ? await services.model.rewrite(question, history) : question;
  const reply = await answerQuestion(services, { ...bot, question: searchedFor });
  return { ...reply, searchedFor };
}

/**
 * Finds passages, asks the model, then checks the answer. There are three ways to end with
 * "I don't know":
 *   1. No passage is close enough to the question. The model is not called at all.
 *   2. The model says that the passages do not contain the answer.
 *   3. The answer does not match the passages it names.
 */
export async function answerQuestion(
  { store, embedder, model }: AnswerServices,
  { ownerId, botId, question, tone }: Omit<Question, 'history'>,
): Promise<ChatReply> {
  const [vector] = await embedder.embed([question], 'question');
  if (!vector) return DO_NOT_KNOW;
  const passages = await store.search({
    ownerId,
    botId,
    vector,
    embeddingModel: embedder.name,
    minSimilarity: embedder.minSimilarity,
    limit: 5,
  });
  if (passages.length === 0) return DO_NOT_KNOW;

  const reply = await model.reply(question, passages, tone);
  if (reply.answer === null || !isSupported(reply.answer, question, reply.sources)) {
    return DO_NOT_KNOW;
  }
  return reply;
}

const numbersIn = (text: string) =>
  (text.match(/\d+(?:[.,:]\d+)*/g) ?? []).map((number) => number.replaceAll(',', ''));

/** The first five letters, so that "refund" and "refunds" count as the same word. */
const stemsIn = (text: string) =>
  (text.toLowerCase().match(/\p{L}{4,}/gu) ?? []).map((word) => word.slice(0, 5));

/**
 * A simple check against the source passages, without AI:
 *   - every number in the answer must be in the passages
 *   - at least half of its longer words must be in the passages or the question
 *
 * It catches invented prices, dates and topics. It cannot catch an answer that uses the
 * right words with the wrong meaning, such as a missing "not".
 */
export function isSupported(answer: string, question: string, sources: Passage[]): boolean {
  const text = sources.map((source) => source.text).join(' ');
  const numbers = new Set(numbersIn(text));
  if (!numbersIn(answer).every((number) => numbers.has(number))) return false;

  const stems = stemsIn(answer);
  const known = new Set([...stemsIn(text), ...stemsIn(question)]);
  return stems.filter((stem) => known.has(stem)).length >= stems.length / 2;
}
