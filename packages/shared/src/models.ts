import { z } from 'zod';
import { FakeChatModel, FakeEmbedder } from './fake-model.js';
import { OllamaChatModel, OllamaEmbedder } from './ollama.js';

/** Settings that the API and the worker share. Both must use the same embedding model. */
export const modelEnv = z.object({
  MODEL_PROVIDER: z.enum(['ollama', 'fake']).default('ollama'),
  FAKE_MODEL_DELAY_MS: z.coerce.number().int().min(0).max(10_000).default(0),
  OLLAMA_URL: z.url().default('http://ollama:11434'),
  CHAT_MODEL: z.string().default('llama3.2:3b'),
  EMBED_MODEL: z.string().default('nomic-embed-text'),
});

export function createModels(env: z.infer<typeof modelEnv>) {
  if (env.MODEL_PROVIDER === 'fake') {
    return { model: new FakeChatModel(env.FAKE_MODEL_DELAY_MS), embedder: new FakeEmbedder() };
  }
  return {
    model: new OllamaChatModel(env.OLLAMA_URL, env.CHAT_MODEL),
    embedder: new OllamaEmbedder(env.OLLAMA_URL, env.EMBED_MODEL),
  };
}
