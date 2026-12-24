import { defineConfig } from 'vitest/config';
import path from 'path';

/**
 * Separate from vitest.integration.config.ts because the benchmark writes the
 * reports under docs/explorations/data that ADR-0018 cites as evidence.
 */
export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    include: ['test/benchmark/**/*.int-spec.ts'],
    globalSetup: ['./test/integration-setup.ts'],
    fileParallelism: false,
    // The full 48-query corpus across four retrievers, with real embeddings.
    testTimeout: 600_000,
    hookTimeout: 120_000,
    reporters: ['verbose'],
  },
  resolve: {
    alias: { '@': path.resolve(__dirname, './src') },
  },
});
