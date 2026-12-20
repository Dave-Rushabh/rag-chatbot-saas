import { z } from 'zod';

/**
 * Reads settings from the environment and stops with a clear message when one is
 * missing or wrong. The message names the setting but never prints its value.
 */
export function readEnv<T extends z.ZodType>(
  schema: T,
  source: Record<string, string | undefined> = process.env,
): z.infer<T> {
  // Docker Compose passes unset variables as empty strings. Treat those as missing.
  const cleaned = Object.fromEntries(Object.entries(source).filter(([, value]) => value !== ''));
  const result = schema.safeParse(cleaned);
  if (result.success) return result.data;

  const problems = result.error.issues.map(
    (issue) => `  - ${issue.path.join('.')}: ${issue.message}`,
  );
  throw new EnvError(`Refusing to start. Fix these settings:\n${problems.join('\n')}`);
}

export class EnvError extends Error {
  override name = 'EnvError';
}
