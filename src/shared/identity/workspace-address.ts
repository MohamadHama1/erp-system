// Workspace addresses (SPEC-identity §4): the readable part of /c/<workspace>, and later of the
// subdomain. Shared by the sign-up form and the server, which has the final say and also refuses
// look-alikes of existing workspaces.

/** 3–40 characters: a–z, digits and single hyphens, starting with a letter, not ending with a hyphen. */
const addressPattern = /^[a-z](?:[a-z0-9]|-(?!-)){1,38}[a-z0-9]$/;

/** Words that are, or will be, the app's own paths and subdomains. Look-alikes are refused too. */
const reservedWords = [
  'www',
  'api',
  'admin',
  'app',
  'auth',
  'login',
  'logout',
  'signin',
  'signup',
  'assets',
  'static',
  'mail',
  'smtp',
  'imap',
  'ftp',
  'support',
  'help',
  'status',
  'billing',
  'docs',
  'blog',
  'security',
  'settings',
  'account',
  'operator',
  'system',
  'root',
];

/**
 * What an address looks like at a glance: 0 reads as o, 1 and i as l, 5 as s, rn as m, and
 * hyphens don't count. Two addresses with the same skeleton could be mistaken for each other.
 */
export function workspaceSkeleton(address: string): string {
  return address
    .replaceAll('-', '')
    .replaceAll('rn', 'm')
    .replaceAll('0', 'o')
    .replaceAll(/[1i]/g, 'l')
    .replaceAll('5', 's');
}

const reservedSkeletons: ReadonlySet<string> = new Set(reservedWords.map(workspaceSkeleton));

/** What a person typed, as an address: trimmed and lowercased. */
export function normalizeWorkspaceAddress(input: string): string {
  return input.trim().toLowerCase();
}

/**
 * What a demo company's address is made of after `demo-` (SPEC-website §9.3): ten characters, none
 * of which can be taken for another, and no vowels, so they never spell a word.
 */
export const demoAddress = {
  prefix: 'demo-',
  length: 10,
  alphabet: 'bcdfghjkmpqtvwxyz2346789',
} as const;

const demoPattern = new RegExp(
  `^${demoAddress.prefix}[${demoAddress.alphabet}]{${demoAddress.length}}$`,
);

/**
 * Whether an address is a demo company's. The browser can tell by the address alone, because nobody
 * can sign up with one like it.
 */
export function isDemoWorkspace(address: string): boolean {
  return demoPattern.test(address);
}

export type WorkspaceAddressCheck = { ok: true } | { ok: false; reason: 'format' | 'reserved' };

/**
 * The rules that need no database: the format, and the reserved words and their look-alikes. A demo
 * company's kind of address is reserved too.
 */
export function checkWorkspaceAddress(address: string): WorkspaceAddressCheck {
  if (!addressPattern.test(address)) return { ok: false, reason: 'format' };
  if (reservedSkeletons.has(workspaceSkeleton(address)) || isDemoWorkspace(address)) {
    return { ok: false, reason: 'reserved' };
  }
  return { ok: true };
}
