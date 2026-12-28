import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Vitest's own limit is 5 seconds. On AWS's two slow cores the longest ordinary tests already took
    // over 3 (2026-12-28), so a slow moment there could stop a push with nothing wrong. This is only
    // for a test that hangs; one that needs longer still says so itself.
    testTimeout: 20_000,
    include: ['packages/*/test/**/*.test.ts', 'deploy/**/*.test.ts', 'infra/test/**/*.test.ts'],
  },
});
