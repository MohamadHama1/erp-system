// Guards the repo-level security setup from T02 so it can't be weakened quietly.
// Rules: security_Rules.md SEC-1 (secrets), GIT-1 (secret scanning), DEP-3 (supply chain).
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

/** True when Git would ignore the path. `git check-ignore` exits 1 for paths it would keep. */
function isIgnored(path: string): boolean {
  try {
    execFileSync('git', ['check-ignore', '--quiet', '--no-index', path]);
    return true;
  } catch {
    return false;
  }
}

describe('SEC-1: secrets stay out of Git', () => {
  it.each([
    '.env',
    '.env.local',
    '.env.production',
    'server.key',
    'certs/site.pem',
    'logs/app.log',
    'uploads/receipt.jpg',
    'backups/db-2026-11-28.sql.gz',
    'node_modules/x/index.js',
    'dist/server/index.js',
  ])('ignores %s', (path) => {
    expect(isIgnored(path)).toBe(true);
  });

  it.each(['.env.example', 'src/server/index.ts', 'migrations/0001_init.sql'])(
    'keeps %s',
    (path) => {
      expect(isIgnored(path)).toBe(false);
    },
  );

  it('tracks no .env file other than .env.example', () => {
    const tracked = execFileSync(
      'git',
      ['ls-files', '--cached', '--others', '--exclude-standard'],
      {
        encoding: 'utf8',
      },
    )
      .split('\n')
      .filter((file) => /(^|\/)\.env(\.|$)/.test(file) && !file.endsWith('.env.example'));
    expect(tracked).toEqual([]);
  });

  it('.env.example holds no real secret values', () => {
    const sensitive = /SECRET|PASSWORD|PASS|TOKEN|KEY|PRIVATE/i;
    const placeholder = /^(|change-me|<[^>]+>)$/;
    const offending = read('.env.example')
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line !== '' && !line.startsWith('#'))
      .map((line) => {
        const eq = line.indexOf('=');
        return { key: line.slice(0, eq), value: line.slice(eq + 1).trim() };
      })
      .filter(({ key, value }) => sensitive.test(key) && !placeholder.test(value));
    expect(offending).toEqual([]);
  });
});

describe('GIT-1: the pre-commit hook scans for secrets', () => {
  it('runs gitleaks on staged changes and fails closed without it', () => {
    const hook = read('.githooks/pre-commit');
    expect(hook).toContain('gitleaks git --pre-commit --staged');
    expect(hook).toMatch(/command -v gitleaks[\s\S]*exit 1/);
  });

  it('is enabled by the prepare script', () => {
    const pkg = JSON.parse(read('package.json')) as { scripts: Record<string, string> };
    expect(pkg.scripts.prepare).toContain('core.hooksPath .githooks');
  });
});

describe('DEP-3: supply-chain settings stay strict', () => {
  const pkg = JSON.parse(read('package.json')) as {
    packageManager?: string;
    engines?: { node?: string };
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
  };
  const pnpmSettings = read('pnpm-workspace.yaml');

  it('pins the package manager and Node.js version', () => {
    expect(pkg.packageManager).toMatch(/^pnpm@\d+\.\d+\.\d+$/);
    expect(pkg.engines?.node).toBe('24.x');
    expect(read('.node-version').trim()).toBe('24');
  });

  it('blocks dependency build scripts unless reviewed', () => {
    expect(pnpmSettings).toMatch(/^strictDepBuilds: true$/m);
    expect(pnpmSettings).not.toMatch(/dangerouslyAllowAllBuilds:\s*true/);
    expect(pnpmSettings).toMatch(/^engineStrict: true$/m);
    expect(pnpmSettings).toMatch(/^minimumReleaseAge: \d+$/m);
  });

  it('pins every dependency to an exact version', () => {
    const all = { ...pkg.dependencies, ...pkg.devDependencies };
    const ranged = Object.entries(all).filter(([, version]) => !/^\d+\.\d+\.\d+$/.test(version));
    expect(ranged).toEqual([]);
  });
});
