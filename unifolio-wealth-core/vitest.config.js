import path from 'path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  test: {
    environment: 'node',
    include: ['test/**/*.{test,spec}.{js,mjs,jsx}', 'src/**/__tests__/**/*.{test,spec}.{js,jsx}'],
    globals: false,
  },
});
