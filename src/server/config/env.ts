// Environment configuration, checked at startup (SPEC-platform §5.5, SEC-2).
// The app refuses to start when anything is missing, empty or invalid. Errors name the variable
// and what's expected, and never print the value, because values may be secrets.
import { randomBytes } from 'node:crypto';
import { isAbsolute, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

const projectRoot = fileURLToPath(new URL('../../../', import.meta.url));

const nodeEnvs = ['development', 'test', 'production'] as const;
const logLevels = ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'] as const;
const quietLogLevels: ReadonlySet<string> = new Set(['fatal', 'error', 'warn', 'info', 'silent']);

export type NodeEnv = (typeof nodeEnvs)[number];
export type LogLevel = (typeof logLevels)[number];

export interface AppConfig {
  nodeEnv: NodeEnv;
  host: string;
  port: number;
  /** The exact origin the app is served from, e.g. https://example.com. Used for Origin checks (SES-3). */
  appOrigin: string;
  /** How many proxies in front of the app may set X-Forwarded-For. 1 on Hostinger (T05). */
  trustProxyHops: number;
  logLevel: LogLevel;
  /** Absolute path for files that must survive redeploys (uploads, kept logs, backups). */
  storageDir: string;
  /**
   * The app's own database login (SPEC-platform §6). Required in development and production.
   * Tests without a database leave it out. Migration credentials are never part of the app's config (DB-1).
   */
  database?: DatabaseConfig;
  /**
   * Root secret for cookie signing and keyed hashes (T08). Each use derives its own key from it
   * (see security/keys.ts), so this value is never used directly. Required outside tests.
   */
  cookieSecret: string;
  /**
   * The key for encrypted fields (DB-3, SPEC-company §9.2): 32 random bytes in base64. A key of its
   * own, so rotating COOKIE_SECRET after a leak doesn't lose company data. Required outside tests.
   */
  dataKey: string;
  /**
   * Outgoing email (SPEC-identity §9): an SMTP server and the sender. Required in production,
   * Mailpit on this machine in development. Tests without it inject their own mailer.
   */
  mail?: MailConfig;
  /**
   * Where the operator's alerts go (LOG-3, T24): many refused sign-ins from one IP, or a burst of
   * server errors. Required in production. Without it, they go to the app log only.
   */
  opsAlertEmail?: string;
  /**
   * The address the legal pages give for questions and GDPR requests (SPEC-privacy §8.1): a
   * mailbox on the site's own domain. Required in production. Elsewhere a placeholder that goes
   * nowhere.
   */
  contactEmail: string;
  /**
   * The key the nightly backups are encrypted with (DB-4, SPEC-privacy §9): 32 random bytes in
   * base64, a key of its own, kept off the server too. Required in production. Without it here, the
   * daily job's backup step fails.
   */
  backupKey?: string;
  /**
   * The token hPanel's cron sends to start the daily job (SPEC-privacy §11): at least 32 random
   * bytes. Required in production. Without it here, the job's route answers 404 to everyone.
   */
  jobsToken?: string;
}

export interface MailConfig {
  /** smtp:// or smtps://, with the login in the URL when the server needs one. A secret. */
  smtpUrl: string;
  /** The From header, e.g. `ERP System <no-reply@example.com>`. */
  from: string;
}

export interface DatabaseConfig {
  host: string;
  port: number;
  name: string;
  user: string;
  password: string;
}

export class ConfigError extends Error {
  readonly problems: readonly string[];

  constructor(problems: readonly string[]) {
    super(`Invalid environment configuration: ${problems.join('; ')}`);
    this.name = 'ConfigError';
    this.problems = problems;
  }
}

function isOrigin(value: string): boolean {
  try {
    const url = new URL(value);
    return (url.protocol === 'https:' || url.protocol === 'http:') && url.origin === value;
  } catch {
    return false;
  }
}

function isSmtpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return (url.protocol === 'smtp:' || url.protocol === 'smtps:') && url.hostname !== '';
  } catch {
    return false;
  }
}

/** One plain address: no name, no list, no line break (header injection). */
const addressPattern = /^[^\s<>@,;"]+@[^\s<>@,;"]+$/;
const mailFromPattern = /^(?:[^<>\r\n@]{1,100} <[^\s<>@]+@[^\s<>@]+>|[^\s<>@]+@[^\s<>@]+)$/;

/** https, or plain http on a loopback address (local production builds, e2e tests). */
function isSecureOrLoopback(origin: string): boolean {
  const url = new URL(origin);
  return url.protocol === 'https:' || ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
}

const schema = z.object({
  NODE_ENV: z.enum(nodeEnvs),
  HOST: z.string().optional(),
  PORT: port().optional(),
  APP_ORIGIN: z.string().refine(isOrigin).optional(),
  TRUST_PROXY_HOPS: z
    .string()
    .regex(/^[0-5]$/)
    .transform(Number)
    .optional(),
  LOG_LEVEL: z.enum(logLevels).optional(),
  STORAGE_DIR: z
    .string()
    .refine((path) => isAbsolute(path))
    .optional(),
  DB_HOST: z.string().optional(),
  DB_PORT: port().optional(),
  DB_NAME: z
    .string()
    .regex(/^[A-Za-z0-9_]{1,64}$/)
    .optional(),
  DB_USER: z
    .string()
    .regex(/^[A-Za-z0-9_]{1,80}$/)
    .optional(),
  DB_PASSWORD: z
    .string()
    .regex(/^\S{32,}$/)
    .optional(),
  COOKIE_SECRET: z
    .string()
    .regex(/^\S{32,}$/)
    .optional(),
  DATA_KEY: z.string().refine(isDataKey).optional(),
  SMTP_URL: z.string().refine(isSmtpUrl).optional(),
  MAIL_FROM: z.string().max(200).regex(mailFromPattern).optional(),
  OPS_ALERT_EMAIL: z.string().max(254).regex(addressPattern).optional(),
  CONTACT_EMAIL: z.string().max(254).regex(addressPattern).optional(),
  BACKUP_KEY: z.string().refine(isDataKey).optional(),
  JOBS_TOKEN: z
    .string()
    .regex(/^[A-Za-z0-9_-]{43,256}$/)
    .optional(),
});

/** 32 bytes in base64 or base64url, with or without its padding. */
function isDataKey(value: string): boolean {
  return /^[A-Za-z0-9+/_-]{43}=?$/.test(value) && Buffer.from(value, 'base64').length === 32;
}

function port() {
  return z
    .string()
    .regex(/^\d{1,5}$/)
    .transform(Number)
    .refine((value) => value >= 1 && value <= 65_535);
}

type Key = keyof z.input<typeof schema>;

/** Static descriptions only: never include the value that was given. */
const expected: Record<Key, string> = {
  NODE_ENV: 'development, test or production',
  HOST: 'a host name or IP address',
  PORT: 'a whole number from 1 to 65535',
  APP_ORIGIN: 'an origin like https://example.com, with no path',
  TRUST_PROXY_HOPS: 'a whole number from 0 to 5',
  LOG_LEVEL: logLevels.join(', '),
  STORAGE_DIR: 'an absolute path',
  DB_HOST: 'a host name or IP address',
  DB_PORT: 'a whole number from 1 to 65535',
  DB_NAME: 'letters, digits and underscores',
  DB_USER: 'letters, digits and underscores',
  DB_PASSWORD: 'at least 32 characters with no spaces (DB-2)',
  COOKIE_SECRET: 'at least 32 random characters with no spaces',
  DATA_KEY: '32 random bytes in base64',
  SMTP_URL: 'an smtp:// or smtps:// URL',
  MAIL_FROM: 'an email address, optionally as "Name <address>"',
  OPS_ALERT_EMAIL: 'one email address, with no name',
  CONTACT_EMAIL: 'one email address, with no name',
  BACKUP_KEY: '32 random bytes in base64',
  JOBS_TOKEN: 'at least 43 characters of base64url (32 random bytes)',
};

const keys = Object.keys(expected) as Key[];

/** Variables that must be set explicitly in production, because a wrong default there is unsafe. */
const requiredInProduction: readonly Key[] = [
  'APP_ORIGIN',
  'TRUST_PROXY_HOPS',
  'STORAGE_DIR',
  'SMTP_URL',
  'MAIL_FROM',
  'OPS_ALERT_EMAIL',
  'CONTACT_EMAIL',
  'BACKUP_KEY',
  'JOBS_TOKEN',
];

/** The app's database login: required everywhere except tests, which bring their own. */
const databaseKeys: readonly Key[] = ['DB_NAME', 'DB_USER', 'DB_PASSWORD'];

export function loadConfig(env: Readonly<Record<string, string | undefined>>): AppConfig {
  // An empty or blank value counts as missing.
  const given: Partial<Record<Key, string>> = {};
  for (const key of keys) {
    const value = env[key];
    if (value !== undefined && value.trim() !== '') given[key] = value.trim();
  }

  const parsed = schema.safeParse(given);
  if (!parsed.success) {
    const problems = [...new Set(parsed.error.issues.map((issue) => String(issue.path[0])))]
      .filter((key): key is Key => key in expected)
      .map((key) =>
        given[key] === undefined ? `missing ${key}` : `invalid ${key} (expected ${expected[key]})`,
      );
    throw new ConfigError(problems);
  }

  const values = parsed.data;
  const problems: string[] = [];
  if (values.NODE_ENV === 'production') {
    for (const key of requiredInProduction) {
      if (given[key] === undefined) problems.push(`missing ${key} (required in production)`);
    }
    if (values.APP_ORIGIN !== undefined && !isSecureOrLoopback(values.APP_ORIGIN)) {
      problems.push('invalid APP_ORIGIN (must use https in production)');
    }
    if (values.LOG_LEVEL !== undefined && !quietLogLevels.has(values.LOG_LEVEL)) {
      problems.push('invalid LOG_LEVEL (must be info or quieter in production, SEC-3)');
    }
  }
  // Outside tests the database login is required. In tests it's all or nothing.
  const databaseGiven = databaseKeys.filter((key) => given[key] !== undefined);
  if (values.NODE_ENV !== 'test' || databaseGiven.length > 0) {
    for (const key of databaseKeys) {
      if (given[key] === undefined) problems.push(`missing ${key}`);
    }
  }
  if (values.NODE_ENV !== 'test' && given.COOKIE_SECRET === undefined) {
    problems.push('missing COOKIE_SECRET');
  }
  if (values.NODE_ENV !== 'test' && given.DATA_KEY === undefined) {
    problems.push('missing DATA_KEY');
  }
  if (problems.length > 0) throw new ConfigError(problems);

  const database =
    values.DB_NAME !== undefined && values.DB_USER !== undefined && values.DB_PASSWORD !== undefined
      ? {
          host: values.DB_HOST ?? '127.0.0.1',
          port: values.DB_PORT ?? 3306,
          name: values.DB_NAME,
          user: values.DB_USER,
          password: values.DB_PASSWORD,
        }
      : undefined;

  // Development falls back to Mailpit on this machine. Tests only get mail settings they're given.
  const mail =
    values.SMTP_URL !== undefined || values.NODE_ENV === 'development'
      ? {
          smtpUrl: values.SMTP_URL ?? 'smtp://127.0.0.1:1025',
          from: values.MAIL_FROM ?? 'ERP System <no-reply@erp.localhost>',
        }
      : undefined;

  return {
    nodeEnv: values.NODE_ENV,
    host: values.HOST ?? '127.0.0.1',
    port: values.PORT ?? 3000,
    appOrigin:
      values.APP_ORIGIN ??
      // Development: the Vite dev server's own address, so the Origin check (SES-3) matches it.
      (values.NODE_ENV === 'development' ? 'http://127.0.0.1:5173' : 'http://localhost:3000'),
    trustProxyHops: values.TRUST_PROXY_HOPS ?? 0,
    logLevel: values.LOG_LEVEL ?? 'info',
    storageDir: values.STORAGE_DIR ?? resolve(projectRoot, 'storage'),
    ...(database ? { database } : {}),
    ...(mail ? { mail } : {}),
    ...(values.OPS_ALERT_EMAIL === undefined ? {} : { opsAlertEmail: values.OPS_ALERT_EMAIL }),
    contactEmail: values.CONTACT_EMAIL ?? 'privacy@erp.localhost',
    ...(values.BACKUP_KEY === undefined ? {} : { backupKey: values.BACKUP_KEY }),
    ...(values.JOBS_TOKEN === undefined ? {} : { jobsToken: values.JOBS_TOKEN }),
    // Tests without a secret get a fresh random one, so nothing secret ever lives in test code.
    cookieSecret: values.COOKIE_SECRET ?? randomBytes(32).toString('base64url'),
    dataKey: values.DATA_KEY ?? randomBytes(32).toString('base64'),
  };
}
