// INP-3 "Done when": a lint check finds SQL built from strings. This proves the ESLint rule
// actually fires, so it can't be switched off or broken without a failing test.
import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';

const eslint = new ESLint({ cwd: process.cwd() });

async function restrictedMessages(code: string): Promise<string[]> {
  // A .js path inside src/ gets the project rules without needing type information.
  const [result] = await eslint.lintText(code, { filePath: 'src/server/__sql_probe__.js' });
  return (result?.messages ?? [])
    .filter((message) => message.ruleId === 'no-restricted-syntax')
    .map((message) => message.message);
}

// The first lintText call loads the whole ESLint config, which can pass Vitest's 5 s default
// while the full suite runs in parallel.
describe('INP-3 lint rule', { timeout: 30_000 }, () => {
  it.each([
    ['a ${} template in query()', 'pool.query(`SELECT * FROM t WHERE id = ${id}`);'],
    ['a ${} template in execute()', 'conn.execute(`DELETE FROM t WHERE name = ${name}`);'],
    ['string concatenation', "pool.query('SELECT * FROM t WHERE id = ' + id);"],
    ['sql.raw()', 'db.execute(sql.raw(userInput));'],
  ])('flags %s', async (_label, code) => {
    const messages = await restrictedMessages(code);
    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain('INP-3');
  });

  it.each([
    ['a ? placeholder', "pool.query('SELECT * FROM t WHERE id = ?', [id]);"],
    ['a constant query', "pool.query('SELECT 1');"],
    ["Drizzle's sql`` template", 'db.execute(sql`SELECT * FROM t WHERE id = ${id}`);'],
  ])('allows %s', async (_label, code) => {
    expect(await restrictedMessages(code)).toEqual([]);
  });
});
