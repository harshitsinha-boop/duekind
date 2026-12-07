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
    // Every test file boots its own in-memory Postgres (PGlite) in a beforeAll hook; on a busy machine that exceeds the 10 s default.
    hookTimeout: 60000,
  },
});
