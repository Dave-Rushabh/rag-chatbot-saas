import {
  LIMITS,
  type ChatModel,
  type ChatReply,
  type Embedder,
  type Language,
  type Passage,
  type Tone,
  type Turn,
  type VectorStore,
} from '@rag/shared';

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
  /** The language of the question and the answer. The earlier turns are always in English. */
  language?: Language;
}

export interface InChat extends ChatReply {
  /** What the search used, in English. */
  searchedFor: string;
  /** The question and the checked answer before translation. */
  english: Turn;
}

/**
 * Answers one question of a chat. A follow-up is first written as a full question, so that the
 * search and all checks work on one question without the earlier ones.
 *
 * Another language is translated at the two ends only. The search, the model's answer and every
 * check stay in English, so they are exactly as strict in every language.
 */
export async function answerInChat(
  services: AnswerServices,
  { question, history = [], language = 'en', ...bot }: Question,
): Promise<InChat> {
  const { model } = services;
  const translated = language === 'en' ? null : await model.translate(question, language, 'en');
  const english = (translated ?? question).slice(0, LIMITS.questionCharacters);
  const searchedFor = history.length > 0 ? await model.rewrite(english, history) : english;
  const reply = await answerQuestion(services, { ...bot, question: searchedFor });
  return {
    answer: await translateAnswer(model, reply.answer, language),
    sources: reply.sources,
    searchedFor,
    english: { question: english, answer: reply.answer },
  };
}

/**
 * A wrong price in another language is worse than an answer in English. So when a number, time
 * or address is missing from the translation or new in it, the visitor gets the English answer.
 */
async function translateAnswer(model: ChatModel, answer: string | null, language: Language) {
  if (answer === null || language === 'en') return answer;
  const translation = await model.translate(answer, 'en', language);
  return translation && hasSameFacts(answer, translation) ? translation : answer;
}

/** Languages write 1,200 also as 1.200, 1 200 or ١٢٠٠, so only the digits are compared. */
const digitsIn = (text: string) =>
  (
    text
      .replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x660))
      .replace(/[०-९]/g, (digit) => String(digit.charCodeAt(0) - 0x966))
      .match(/\d+(?:[.,:٬٫\u00a0\u202f' h]\d+)*/g) ?? []
  )
    .map((number) => number.replace(/\D/g, ''))
    .sort();
const addressesIn = (text: string) =>
  (text.match(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+|https?:\/\/[\w./?=&%-]+/g) ?? []).sort();

export function hasSameFacts(answer: string, translation: string): boolean {
  const same = (one: string[], two: string[]) => one.join('|') === two.join('|');
  return (
    same(digitsIn(answer), digitsIn(translation)) &&
    same(addressesIn(answer), addressesIn(translation))
  );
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
  { ownerId, botId, question, tone }: Omit<Question, 'history' | 'language'>,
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
