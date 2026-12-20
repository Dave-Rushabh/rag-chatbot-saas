import { expect, test } from 'vitest';
import { FakeChatModel, FakeEmbedder } from '../src/index.js';

const passages = [
  { documentId: 'a', page: 1, text: 'Our shop opens at nine in the morning.' },
  { documentId: 'a', page: 4, text: 'Refunds are paid within seven days.' },
];

test('the fake model answers from a passage and names its page', async () => {
  const reply = await new FakeChatModel().reply('When are refunds paid?', passages);
  expect(reply.answer).toBe('Refunds are paid within seven days.');
  expect(reply.sources[0]?.page).toBe(4);
});

test('the fake model does not answer when nothing matches', async () => {
  const reply = await new FakeChatModel().reply('Do you sell bicycles?', passages);
  expect(reply).toEqual({ answer: null, sources: [] });
});

test('the fake embedder gives the same vector every time', async () => {
  const embedder = new FakeEmbedder();
  const first = await embedder.embed('refund policy');
  expect(first).toHaveLength(embedder.dimensions);
  expect(await embedder.embed('refund policy')).toEqual(first);
});
