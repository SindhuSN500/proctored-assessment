import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/unit/**/*.test.js', 'tests/integration/**/*.test.js'],
    environment: 'node',
    coverage: {
      provider: 'v8',
      // Business logic only. Browser glue (fetch wrapper, canvas/webcam, localStorage)
      // is exercised by the Playwright suite instead.
      include: ['server/**', 'shared/**', 'client/src/lib/**'],
      exclude: ['server/index.js', 'client/src/lib/api.js', 'client/src/lib/snapshot.js', 'client/src/lib/storage.js'],
      reporter: ['text-summary', 'text'],
    },
  },
});
