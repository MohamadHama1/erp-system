import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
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
