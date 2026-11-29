import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { checkBundle, secretsFrom } from '../scripts/check-bundle-secrets.ts';

const dir = mkdtempSync(join(tmpdir(), 'erp-bundle-'));
mkdirSync(join(dir, 'assets'));
writeFileSync(join(dir, 'index.html'), '<!doctype html><script src="/assets/index.js"></script>');
writeFileSync(join(dir, 'assets', 'index.js'), 'const origin = "https://example.test";');
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe('secretsFrom', () => {
  it('picks secret-named variables with real values only', () => {
    const secrets = secretsFrom({
      COOKIE_SECRET: 'x'.repeat(40),
      DB_PASSWORD: 'p'.repeat(40),
      DB_MIGRATION_PASSWORD: '',
      API_TOKEN: 'short',
      APP_ORIGIN: 'https://example.test',
      PUBLIC_NAME: 'ERP System',
    });
    expect(secrets.map(([name]) => name)).toEqual(['COOKIE_SECRET', 'DB_PASSWORD']);
  });
});

describe('checkBundle', () => {
  it('passes a clean build', () => {
    const result = checkBundle(dir, [['COOKIE_SECRET', 'not-in-the-bundle-1234567890']]);
    expect(result.problems).toEqual([]);
    expect(result.filesScanned).toBe(2);
  });

  it('names a leaked secret and the file, never the value', () => {
    const leaked = 's3cr3t-value-that-leaked-into-the-bundle';
    writeFileSync(join(dir, 'assets', 'leak.js'), `const k = "${leaked}";`);
    const result = checkBundle(dir, [['COOKIE_SECRET', leaked]]);
    expect(result.problems).toEqual(['COOKIE_SECRET appears in assets/leak.js']);
    expect(result.problems.join(' ')).not.toContain(leaked);
    rmSync(join(dir, 'assets', 'leak.js'));
  });

  it('flags source maps and env files in the build (SEC-3, SEC-1)', () => {
    writeFileSync(join(dir, 'assets', 'index.js.map'), '{}');
    writeFileSync(join(dir, '.env'), 'A=b');
    const result = checkBundle(dir, []);
    expect(result.problems.sort()).toEqual([
      'the build contains a source map: assets/index.js.map',
      'the build contains an env file: .env',
    ]);
    rmSync(join(dir, 'assets', 'index.js.map'));
    rmSync(join(dir, '.env'));
  });

  it('fails when there is no build to check', () => {
    expect(checkBundle(join(dir, 'missing'), []).problems).toEqual([
      'no build found: run pnpm build first',
    ]);
  });
});
