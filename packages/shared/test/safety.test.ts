import { Writable } from 'node:stream';
import { expect, test } from 'vitest';
import { z } from 'zod';
import { createLogger, readEnv } from '../src/index.js';

test('a missing setting stops the app and the message does not show values', () => {
  const schema = z.object({ API_KEY: z.string().min(20), DATABASE_URL: z.string() });
  const read = () => readEnv(schema, { API_KEY: 'short-secret', DATABASE_URL: '' });
  expect(read).toThrow(/Refusing to start[\s\S]*API_KEY[\s\S]*DATABASE_URL/);
  expect(read).not.toThrow(/short-secret/);
});

test('logs hide tokens and emails', () => {
  let output = '';
  const sink = new Writable({
    write(chunk: Buffer, _encoding, done) {
      output += chunk.toString();
      done();
    },
  });
  createLogger('test', sink).warn(
    { email: 'a@example.com', req: { headers: { authorization: 'Bearer abc' } } },
    'hello',
  );
  expect(output).toContain('hello');
  expect(output).not.toMatch(/a@example\.com|Bearer abc/);
});
