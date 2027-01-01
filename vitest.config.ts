import { defineConfig } from 'vitest/config';
import { ByLength } from './tests/by-length.ts';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts', 'tests/**/*.test.tsx', 'bot/tests/**/*.test.ts'],
    // Only there to stop a test that hangs. GitHub's machines differ a lot in speed, and a limit close to what a test
    // needs stopped 6 of 9 deploys around 2026-12-31: a slow test belongs in tests/by-length.ts, not near its limit.
    testTimeout: 60_000,
    hookTimeout: 60_000,
    // The slow files first, and spread evenly when the tests run in parts (--shard, .github/workflows/tests.yml).
    sequence: { sequencer: ByLength },
  },
});
