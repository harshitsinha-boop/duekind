import { defineConfig } from 'vitest/config';
import path from 'node:path';
export default defineConfig({
  resolve: { alias: { '@': path.resolve(import.meta.dirname) } },
  // tsconfig says jsx: preserve (Next compiles it); tests that render a component need it transformed
  oxc: { jsx: { runtime: 'automatic' } },
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    env: { DB_MODE: 'pglite', PGLITE_DIR: 'memory://', AI_MODE: 'mock' },
    testTimeout: 30000,
  },
});
