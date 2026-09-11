import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { configDefaults, defineConfig } from 'vitest/config';

const root = path.dirname(fileURLToPath(import.meta.url));

// NOTA (ola A): solo resuelve el alias `@/` de tsconfig para que las pruebas
// de entrypoints puedan importar App.tsx.
// NOTA (ola D): vitest 4 eliminó `test.environmentMatchGlobs`; el
// equivalente es `test.projects` (cada proyecto hereda con `extends: true`).
// La lógica pura `shared/**/*.test.ts` corre en node; las suites DOM usan
// jsdom por patrón (ya no hace falta el pragma por archivo en tests nuevos).
const domGlobs = ['**/*.test.tsx', 'entrypoints/**/*.test.ts', '**/*.dom.test.ts'];

export default defineConfig({
  resolve: {
    alias: [{ find: /^@\//, replacement: `${root}/` }],
  },
  test: {
    projects: [
      {
        extends: true,
        test: {
          name: 'dom',
          environment: 'jsdom',
          include: domGlobs,
        },
      },
      {
        extends: true,
        test: {
          name: 'node',
          environment: 'node',
          exclude: [...configDefaults.exclude, ...domGlobs],
        },
      },
    ],
    coverage: {
      provider: 'v8',
      include: ['shared/**', 'entrypoints/**'],
      exclude: ['**/*.test.*', '.wxt/**', '.output/**'],
      // LENIENT baseline (measured 2026-09: lines ~49, functions ~45,
      // branches ~45, statements ~47 — entrypoints tool views are mostly
      // untested) so `test:coverage` passes today; ratchet these up as
      // coverage improves (target: lines/functions/statements 80, branches 70).
      thresholds: { lines: 48, functions: 44, branches: 44, statements: 46 },
    },
  },
});
