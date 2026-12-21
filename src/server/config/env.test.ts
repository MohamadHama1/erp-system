// SEC-2: the app refuses to start with a missing or invalid variable, and never prints values.
import { describe, expect, it } from 'vitest';
import { ConfigError, loadConfig } from './env.ts';

// A placeholder of the right length, built at runtime: never a real-looking secret in the repo.
const placeholderPassword = 'x'.repeat(32);

const database = {
  DB_NAME: 'erp',
  DB_USER: 'erp_app',
  DB_PASSWORD: placeholderPassword,
  COOKIE_SECRET: 'y'.repeat(32),
  // 32 zero bytes in base64: the right shape, and plainly not a key.
  DATA_KEY: `${'A'.repeat(43)}=`,
};

const production = {
  NODE_ENV: 'production',
  APP_ORIGIN: 'https://erp.example.com',
  TRUST_PROXY_HOPS: '1',
  STORAGE_DIR: '/home/app/erp-storage',
  SMTP_URL: `smtps://mailer:${placeholderPassword}@smtp.example.com:465`,
  MAIL_FROM: 'ERP System <no-reply@erp.example.com>',
  OPS_ALERT_EMAIL: 'ops@erp.example.com',
  CONTACT_EMAIL: 'privacy@erp.example.com',
  BACKUP_KEY: `${'B'.repeat(43)}=`,
  JOBS_TOKEN: 'j'.repeat(43),
  ...database,
};

function problemsOf(env: Record<string, string | undefined>): readonly string[] {
  try {
    loadConfig(env);
  } catch (error) {
    if (error instanceof ConfigError) return error.problems;
    throw error;
  }
  throw new Error('expected loadConfig to throw');
}

describe('loadConfig', () => {
  it('accepts a complete production config', () => {
    expect(loadConfig(production)).toMatchObject({
      nodeEnv: 'production',
      appOrigin: 'https://erp.example.com',
      trustProxyHops: 1,
      storageDir: '/home/app/erp-storage',
      logLevel: 'info',
      port: 3000,
    });
  });

  it('uses safe defaults in development and test', () => {
    const dev = loadConfig({ NODE_ENV: 'development', ...database });
    expect(dev).toMatchObject({
      host: '127.0.0.1',
      port: 3000,
      appOrigin: 'http://127.0.0.1:5173',
      trustProxyHops: 0,
      logLevel: 'info',
    });
    expect(dev.storageDir).toMatch(/storage$/);
    expect(loadConfig({ NODE_ENV: 'test' }).appOrigin).toBe('http://localhost:3000');
  });

  describe('mail', () => {
    it('is read in production, and its URL is kept as a secret value', () => {
      expect(loadConfig(production).mail).toEqual({
        smtpUrl: production.SMTP_URL,
        from: 'ERP System <no-reply@erp.example.com>',
      });
    });

    it('defaults to Mailpit on this machine in development, and is left out in tests', () => {
      expect(loadConfig({ NODE_ENV: 'development', ...database }).mail).toEqual({
        smtpUrl: 'smtp://127.0.0.1:1025',
        from: 'ERP System <no-reply@erp.localhost>',
      });
      expect(loadConfig({ NODE_ENV: 'test' }).mail).toBeUndefined();
    });

    it('sends the operator alerts to OPS_ALERT_EMAIL, which is optional outside production (LOG-3)', () => {
      expect(loadConfig(production).opsAlertEmail).toBe('ops@erp.example.com');
      expect(loadConfig({ NODE_ENV: 'development', ...database }).opsAlertEmail).toBeUndefined();
      expect(loadConfig({ NODE_ENV: 'test' }).opsAlertEmail).toBeUndefined();
    });

    it.each([
      ['an http URL', { SMTP_URL: 'http://smtp.example.com' }, 'invalid SMTP_URL'],
      [
        'an alert address with a name',
        { OPS_ALERT_EMAIL: 'Ops <ops@x.se>' },
        'invalid OPS_ALERT_EMAIL',
      ],
      [
        'an alert address with a line break',
        { OPS_ALERT_EMAIL: 'ops@x.se\r\nBcc: y@z.se' },
        'invalid OPS_ALERT_EMAIL',
      ],
      ['two alert addresses', { OPS_ALERT_EMAIL: 'a@x.se,b@x.se' }, 'invalid OPS_ALERT_EMAIL'],
      ['a From with a line break', { MAIL_FROM: 'a@b.se\r\nBcc: x@y.se' }, 'invalid MAIL_FROM'],
      ['a From without an address', { MAIL_FROM: 'ERP System' }, 'invalid MAIL_FROM'],
    ])('refuses %s', (_, overrides, problem) => {
      expect(problemsOf({ ...production, ...overrides })[0]).toMatch(new RegExp(`^${problem}`));
    });
  });

  it('requires NODE_ENV', () => {
    expect(problemsOf({})).toEqual(['missing NODE_ENV']);
  });

  it('requires origin, proxy hops, storage and the database in production, and names all of them', () => {
    expect(problemsOf({ NODE_ENV: 'production' })).toEqual([
      'missing APP_ORIGIN (required in production)',
      'missing TRUST_PROXY_HOPS (required in production)',
      'missing STORAGE_DIR (required in production)',
      'missing SMTP_URL (required in production)',
      'missing MAIL_FROM (required in production)',
      'missing OPS_ALERT_EMAIL (required in production)',
      'missing CONTACT_EMAIL (required in production)',
      'missing BACKUP_KEY (required in production)',
      'missing JOBS_TOKEN (required in production)',
      'missing DB_NAME',
      'missing DB_USER',
      'missing DB_PASSWORD',
      'missing COOKIE_SECRET',
      'missing DATA_KEY',
    ]);
  });

  describe("CONTACT_EMAIL, the legal pages' mailbox (SPEC-privacy §8.1)", () => {
    it('is read in production, and is a placeholder elsewhere', () => {
      expect(loadConfig(production).contactEmail).toBe('privacy@erp.example.com');
      expect(loadConfig({ NODE_ENV: 'development', ...database }).contactEmail).toBe(
        'privacy@erp.localhost',
      );
      expect(loadConfig({ NODE_ENV: 'test' }).contactEmail).toBe('privacy@erp.localhost');
    });

    it.each([
      ['with a name', 'Privacy <privacy@x.se>'],
      ['with a line break', 'privacy@x.se\r\nBcc: y@z.se'],
      ['with markup', 'privacy@x.se"><script>'],
      ['as a list', 'a@x.se,b@x.se'],
    ])('refuses an address %s', (_, value) => {
      expect(problemsOf({ ...production, CONTACT_EMAIL: value })).toEqual([
        'invalid CONTACT_EMAIL (expected one email address, with no name)',
      ]);
    });
  });

  describe('DATA_KEY, the field encryption key (DB-3)', () => {
    it('is 32 bytes in base64', () => {
      expect(loadConfig(production).dataKey).toBe(`${'A'.repeat(43)}=`);
      expect(loadConfig({ ...production, DATA_KEY: '_'.repeat(43) }).dataKey).toBe('_'.repeat(43));
    });

    it.each([
      ['16 bytes', `${'A'.repeat(22)}==`],
      ['33 bytes', 'A'.repeat(44)],
      ['not base64', `${'*'.repeat(43)}=`],
    ])('refuses %s', (_, value) => {
      expect(problemsOf({ ...production, DATA_KEY: value })).toEqual([
        'invalid DATA_KEY (expected 32 random bytes in base64)',
      ]);
    });

    it('is a fresh random key in tests', () => {
      const first = Buffer.from(loadConfig({ NODE_ENV: 'test' }).dataKey, 'base64');
      const second = Buffer.from(loadConfig({ NODE_ENV: 'test' }).dataKey, 'base64');
      expect(first).toHaveLength(32);
      expect(first.equals(second)).toBe(false);
    });
  });

  describe("BACKUP_KEY and JOBS_TOKEN, the daily job's secrets (SPEC-privacy §9, §11)", () => {
    it('are read in production, and left out elsewhere unless given', () => {
      const config = loadConfig(production);
      expect(config.backupKey).toBe(`${'B'.repeat(43)}=`);
      expect(config.jobsToken).toBe('j'.repeat(43));
      const development = loadConfig({ NODE_ENV: 'development', ...database });
      expect(development.backupKey).toBeUndefined();
      expect(development.jobsToken).toBeUndefined();
    });

    it.each([
      [
        'a 16-byte key',
        { BACKUP_KEY: `${'A'.repeat(22)}==` },
        'invalid BACKUP_KEY (expected 32 random bytes in base64)',
      ],
      [
        'a short token',
        { JOBS_TOKEN: 'j'.repeat(42) },
        'invalid JOBS_TOKEN (expected at least 43 characters of base64url (32 random bytes))',
      ],
      [
        'a token with a space',
        { JOBS_TOKEN: `${'j'.repeat(43)} x` },
        'invalid JOBS_TOKEN (expected at least 43 characters of base64url (32 random bytes))',
      ],
      [
        'a token with a line break',
        { JOBS_TOKEN: `${'j'.repeat(43)}\r\nX-Evil: 1` },
        'invalid JOBS_TOKEN (expected at least 43 characters of base64url (32 random bytes))',
      ],
    ])('refuses %s, never printing it', (_, overrides, problem) => {
      const problems = problemsOf({ ...production, ...overrides });
      expect(problems).toEqual([problem]);
      expect(problems.join()).not.toContain(Object.values(overrides)[0]);
    });
  });

  describe('database login', () => {
    it('is required in development', () => {
      expect(problemsOf({ NODE_ENV: 'development' })).toEqual([
        'missing DB_NAME',
        'missing DB_USER',
        'missing DB_PASSWORD',
        'missing COOKIE_SECRET',
        'missing DATA_KEY',
      ]);
    });

    it('is optional in tests, but all or nothing', () => {
      expect(loadConfig({ NODE_ENV: 'test' }).database).toBeUndefined();
      expect(problemsOf({ NODE_ENV: 'test', DB_NAME: 'erp_test' })).toEqual([
        'missing DB_USER',
        'missing DB_PASSWORD',
      ]);
    });

    it('has defaults for host and port', () => {
      expect(loadConfig(production).database).toEqual({
        host: '127.0.0.1',
        port: 3306,
        name: 'erp',
        user: 'erp_app',
        password: placeholderPassword,
      });
    });

    it.each([
      ['DB_PASSWORD', 'x'.repeat(31)],
      ['DB_PASSWORD', `${'x'.repeat(20)} ${'x'.repeat(20)}`],
      ['DB_NAME', 'erp; DROP DATABASE erp'],
      ['DB_USER', "erp'@'%"],
      ['DB_PORT', '0'],
    ])('rejects invalid %s', (key, value) => {
      const problems = problemsOf({ ...production, [key]: value });
      expect(problems).toEqual([expect.stringMatching(new RegExp(`^invalid ${key} \\(expected `))]);
    });
  });

  it('treats empty and blank values as missing', () => {
    expect(problemsOf({ ...production, APP_ORIGIN: '', STORAGE_DIR: '   ' })).toEqual([
      'missing APP_ORIGIN (required in production)',
      'missing STORAGE_DIR (required in production)',
    ]);
  });

  it.each([
    ['NODE_ENV', 'staging'],
    ['PORT', '99999'],
    ['PORT', '3000abc'],
    ['APP_ORIGIN', 'https://erp.example.com/app'],
    // Built at runtime so the no-script-url lint rule stays on everywhere else.
    ['APP_ORIGIN', ['javascript', 'alert(1)'].join(':')],
    ['TRUST_PROXY_HOPS', 'true'],
    ['TRUST_PROXY_HOPS', '9'],
    ['LOG_LEVEL', 'verbose'],
    ['STORAGE_DIR', 'relative/path'],
  ])('rejects invalid %s', (key, value) => {
    const problems = problemsOf({ ...production, [key]: value });
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(new RegExp(`^invalid ${key} \\(expected `));
  });

  it('rejects plain http and debug logging in production', () => {
    expect(problemsOf({ ...production, APP_ORIGIN: 'http://erp.example.com' })).toEqual([
      'invalid APP_ORIGIN (must use https in production)',
    ]);
    // Loopback origins are allowed, for local production builds and the e2e tests.
    expect(loadConfig({ ...production, APP_ORIGIN: 'http://127.0.0.1:3100' }).appOrigin).toBe(
      'http://127.0.0.1:3100',
    );
    expect(problemsOf({ ...production, LOG_LEVEL: 'debug' })).toEqual([
      'invalid LOG_LEVEL (must be info or quieter in production, SEC-3)',
    ]);
  });

  it('never puts a given value into the error message', () => {
    const sentinel = 'hunter2-SENTINEL-7f3a';
    const env = {
      NODE_ENV: 'production',
      APP_ORIGIN: `https://user:${sentinel}@erp.example.com/path`,
      PORT: `${sentinel}`,
      TRUST_PROXY_HOPS: sentinel,
      LOG_LEVEL: sentinel,
      STORAGE_DIR: sentinel,
    };
    try {
      loadConfig(env);
      expect.unreachable('loadConfig should throw');
    } catch (error) {
      expect(error).toBeInstanceOf(ConfigError);
      expect(String((error as Error).message)).not.toContain(sentinel);
      expect((error as ConfigError).problems).toHaveLength(5);
    }
  });
});
