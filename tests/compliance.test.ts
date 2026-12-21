// DB-6 (security pass 1, 2026-12-11): every column of every table is classified in COMPLIANCE.md
// §1, and the table names no table or column the schema doesn't have. A new column fails this
// test until it's classified, with its purpose and retention.
import { readFileSync } from 'node:fs';
import { is } from 'drizzle-orm';
import { getTableConfig, MySqlTable } from 'drizzle-orm/mysql-core';
import { describe, expect, it } from 'vitest';
import * as schema from '../src/server/db/schema/index.ts';

/** Drizzle's own table of applied migrations: in the database, but not in our schema. */
const managedByDrizzle = new Map([['__drizzle_migrations', ['id', 'hash', 'created_at']]]);

function schemaColumns(): Map<string, string[]> {
  const tables = new Map(managedByDrizzle);
  for (const value of Object.values(schema)) {
    if (!is(value, MySqlTable)) continue;
    const config = getTableConfig(value);
    tables.set(
      config.name,
      config.columns.map((column) => column.name),
    );
  }
  return tables;
}

/** Each row of §1's classification table: its table, and the columns or patterns it names. */
function classifiedRows(): { table: string; columns: string[] }[] {
  const text = readFileSync(new URL('../COMPLIANCE.md', import.meta.url), 'utf8');
  const section = text.slice(text.indexOf('## 1. Data classification'), text.indexOf('## 2.'));
  const rows: { table: string; columns: string[] }[] = [];
  for (const line of section.split('\n')) {
    const cells = line.split('|').map((cell) => cell.trim());
    const table = /^`([a-z_]+)`$/.exec(cells[1] ?? '')?.[1];
    if (table === undefined) continue;
    const named = cells[2] ?? '';
    const columns =
      named === 'all columns'
        ? ['*']
        : [...named.matchAll(/`([a-z0-9_*]+)`/g)].map((match) => match[1] ?? '');
    rows.push({ table, columns });
  }
  return rows;
}

const matches = (pattern: string, column: string) =>
  new RegExp(`^${pattern.replaceAll('*', '[a-z_]*')}$`).test(column);

describe('the data classification (DB-6)', () => {
  const tables = schemaColumns();
  const rows = classifiedRows();

  it('reads the schema and the classification table', () => {
    expect(tables.size).toBeGreaterThan(10);
    expect(rows.length).toBeGreaterThan(30);
  });

  it('classifies every column of every table', () => {
    const missing: string[] = [];
    for (const [table, columns] of tables) {
      const patterns = rows.filter((row) => row.table === table).flatMap((row) => row.columns);
      for (const column of columns) {
        if (!patterns.some((pattern) => matches(pattern, column))) {
          missing.push(`${table}.${column}`);
        }
      }
    }
    expect(missing).toEqual([]);
  });

  it('names no table or column the schema doesn’t have', () => {
    const unknown: string[] = [];
    for (const { table, columns } of rows) {
      const real = tables.get(table);
      if (real === undefined) {
        unknown.push(table);
        continue;
      }
      for (const pattern of columns) {
        if (!real.some((column) => matches(pattern, column))) unknown.push(`${table}.${pattern}`);
      }
    }
    expect(unknown).toEqual([]);
  });
});
