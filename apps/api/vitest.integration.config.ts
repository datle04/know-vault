import { defineConfig, configDefaults } from 'vitest/config';
import path from 'path';

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    include: ['src/**/*.int-spec.ts', 'test/**/*.int-spec.ts'],
    globalSetup: ['./test/integration-setup.ts'],
    // One container, one database: parallel files would see each other's rows.
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 120_000,
    reporters: ['verbose'],
    // The benchmark rewrites the committed reports in docs/explorations/data,
    // so it is opt-in: pnpm benchmark:search.
    exclude: [...configDefaults.exclude, 'test/benchmark/**'],
  },
  resolve: {
    alias: { '@': path.resolve(__dirname, './src') },
  },
});
