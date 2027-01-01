import { defineConfig } from 'vitest/config';
import { ByLength } from './tests/by-length.ts';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts', 'tests/**/*.test.tsx', 'bot/tests/**/*.test.ts'],
    // Many tests load the whole game data; on a busy machine 5 s isn't always enough.
    testTimeout: 20000,
    // The slow files first, and spread evenly when the tests run in parts (--shard, .github/workflows/tests.yml).
    sequence: { sequencer: ByLength },
  },
});
