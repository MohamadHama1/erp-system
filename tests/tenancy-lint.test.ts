// TEN-1 (SPEC-identity §4): modules reach company-owned data only through the company scope.
// This proves the ESLint rule that keeps the raw database client out of them actually fires, so it
// can't be switched off or broken without a failing test.
import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';

// The project's own config, running only the rule under test. That rule needs no type information,
// so the TypeScript program isn't built: for a .ts path like app.ts it covers the whole server, and
// building it took over 30 s in CI once T28 added the privacy module.
const eslint = new ESLint({
  cwd: process.cwd(),
  overrideConfig: { languageOptions: { parserOptions: { projectService: false } } },
  ruleFilter: ({ ruleId }) => ruleId === 'no-restricted-imports',
});

async function tenancyMessages(code: string, filePath: string): Promise<string[]> {
  const [result] = await eslint.lintText(code, { filePath });
  return (result?.messages ?? [])
    .filter((message) => message.ruleId === 'no-restricted-imports')
    .map((message) => message.message);
}

const imports = [
  ['the database client', "import { createDatabase } from '../../db/client.ts';"],
  ['its type alone', "import type { Database } from '../../db/client.ts';"],
  ['the client without the extension', "import { createDatabase } from '../../db/client';"],
  ['mysql2', "import mysql from 'mysql2';"],
  ['mysql2/promise', "import mysql from 'mysql2/promise';"],
  ["Drizzle's driver", "import { drizzle } from 'drizzle-orm/mysql2';"],
  ["Drizzle's standalone QueryBuilder", "import { QueryBuilder } from 'drizzle-orm/mysql-core';"],
] as const;

// The first lintText call loads the whole ESLint config, which can pass Vitest's 5 s default
// while the full suite runs in parallel.
describe('TEN-1 lint rule', { timeout: 30_000 }, () => {
  it.each(imports)('stops a module importing %s', async (_label, code) => {
    const messages = await tenancyMessages(
      code,
      'src/server/modules/customers/__tenancy_probe__.js',
    );
    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain('TEN-1');
  });

  it('applies to browser code too', async () => {
    const messages = await tenancyMessages(imports[0][1], 'src/client/__tenancy_probe__.js');
    expect(messages).toHaveLength(1);
  });

  it.each([
    ['the database layer', 'src/server/db/__tenancy_probe__.js'],
    ['identity, which owns the scope', 'src/server/modules/identity/__tenancy_probe__.js'],
    ['the app’s start-up', 'src/server/app.ts'],
  ])('allows %s', async (_label, filePath) => {
    expect(await tenancyMessages(imports[0][1], filePath)).toEqual([]);
  });

  it('allows the scope and Drizzle’s query helpers', async () => {
    const code = [
      "import { forCompany } from '../identity/scope.ts';",
      "import { and, eq } from 'drizzle-orm';",
      "import { alias } from 'drizzle-orm/mysql-core';",
    ].join('\n');
    expect(
      await tenancyMessages(code, 'src/server/modules/customers/__tenancy_probe__.js'),
    ).toEqual([]);
  });
});
