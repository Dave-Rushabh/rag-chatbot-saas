import { defineConfig } from 'vitest/config';

// The first start of Chrome on a fresh machine can take more than 10 seconds.
export default defineConfig({
  test: { include: ['test/**/*.test.ts'], testTimeout: 30_000, hookTimeout: 60_000 },
});
