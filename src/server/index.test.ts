// SEC-2 end to end: the real entry point refuses to start on bad config, names the variable,
// and never prints the value.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const entry = fileURLToPath(new URL('./index.ts', import.meta.url));

function start(env: Record<string, string>) {
  // Only PATH and SystemRoot are inherited, so nothing from the developer's environment leaks in.
  const base: Record<string, string> = {};
  for (const key of ['PATH', 'Path', 'SystemRoot']) {
    const value = process.env[key];
    if (value !== undefined) base[key] = value;
  }
  return spawnSync(process.execPath, [entry], {
    env: { ...base, ...env },
    encoding: 'utf8',
    timeout: 20_000,
  });
}

// Each test starts a real Node process. A cold start can pass Vitest's 5 s default while the
// whole suite runs in parallel, so the tests get as long as the child process does, and more.
describe('server startup (SEC-2)', { timeout: 30_000 }, () => {
  it('exits with an error when NODE_ENV is missing', () => {
    const result = start({});
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('Server not started');
    expect(result.stderr).toContain('missing NODE_ENV');
  });

  it('exits naming the invalid variable, without printing its value', () => {
    const sentinel = 'hunter2-SENTINEL-entry';
    const result = start({ NODE_ENV: 'production', APP_ORIGIN: `https://x:${sentinel}@a.b/c` });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('invalid APP_ORIGIN');
    expect(result.stderr).not.toContain(sentinel);
    expect(`${result.stdout}${result.stderr}`).not.toContain(sentinel);
  });
});
