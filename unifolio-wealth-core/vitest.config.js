import path from 'path';
import { defineConfig } from 'vitest/config';

// Vitest config for the core holdings/transaction math unit tests.
// The `@` alias mirrors vite.config.js so modules under src/ that import
// `@/lib/...` resolve correctly inside tests.
export default defineConfig({
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  test: {
    environment: 'node',
    include: ['test/**/*.{test,spec}.{js,mjs,jsx}'],
    globals: false,
  },
});
