import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // `pnpm test:coverage` (and CI) measures coverage. `jurisdiction` holds every tax and country
    // rule, so each of its files must reach 100% on every measure (app.md §5, SPEC-jurisdiction §11).
    coverage: {
      provider: 'v8',
      include: ['src/shared/jurisdiction/**/*.ts'],
      exclude: ['src/**/*.test.ts'],
      reporter: ['text', 'html'],
      thresholds: {
        'src/shared/jurisdiction/**': { 100: true, perFile: true },
      },
    },
    projects: [
      {
        test: {
          name: 'unit',
          include: ['src/**/*.test.ts', 'tests/**/*.test.ts'],
          exclude: ['**/*.db.test.ts', '**/node_modules/**'],
          environment: 'node',
        },
      },
      {
        // Tests that need MariaDB (`*.db.test.ts`). They share one test database, so files run one
        // at a time. The global setup rebuilds the schema first and empties every table afterwards.
        test: {
          name: 'db',
          include: ['src/**/*.db.test.ts', 'tests/**/*.db.test.ts'],
          environment: 'node',
          globalSetup: ['tests/setup/db-global.ts'],
          fileParallelism: false,
        },
      },
    ],
  },
});
