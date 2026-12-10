// Who the browser tests sign in as (T19): the fictional demo companies from the identity seed,
// every person with the same test password. It only ever exists in the e2e database, which the
// global teardown empties.
import { randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import { createDatabase } from '../src/server/db/client.ts';
import { accounts, users } from '../src/server/db/schema/index.ts';
import { hashPassword } from '../src/server/modules/identity/passwords.ts';
import { demoCompanies, seedDemoCompanies } from '../src/server/modules/identity/seed.ts';
import { testAppLogin } from '../tests/setup/db.ts';

/** A test password for every demo person, used only against the e2e database. */
export const e2ePassword = 'e2e-password-for-everyone-1';

const [company] = demoCompanies;
if (company === undefined) throw new Error('the identity seed has no companies');
const owner = company.people.find((person) => person.role === 'owner');
if (owner === undefined) throw new Error('the first demo company has no Owner');

/** The workspace most tests sign in to, and its Owner. */
export const e2eWorkspace = { slug: company.slug, name: company.name };
export const e2eOwner = { name: owner.name, email: owner.email };

/** Global setup: the demo companies, and a password for everyone in them. */
export async function seedAccounts(): Promise<void> {
  const handle = createDatabase(testAppLogin());
  try {
    const at = new Date();
    await seedDemoCompanies(handle.db, at);
    const hash = await hashPassword(e2ePassword);
    const rows = await handle.db.select({ id: users.id }).from(users);
    for (const user of rows) {
      await handle.db.insert(accounts).values({
        id: randomUUID(),
        accountId: user.id,
        providerId: 'credential',
        userId: user.id,
        password: hash,
        createdAt: at,
        updatedAt: at,
      });
    }
  } finally {
    await handle.close();
  }
}

/**
 * Signs the page's browser in through the API, the same requests the login page makes, and
 * returns the workspace's home address. Cookies are shared with the page.
 */
export async function signIn(
  page: Page,
  origin: string,
  email: string = e2eOwner.email,
  workspace: string = e2eWorkspace.slug,
): Promise<string> {
  const csrf = await page.request.get('/api/csrf-token');
  const { token } = (await csrf.json()) as { token: string };
  const res = await page.request.post(`/api/c/${workspace}/session`, {
    headers: { origin, 'x-csrf-token': token },
    data: { email, password: e2ePassword, language: 'en' },
  });
  if (res.status() !== 200) throw new Error(`sign-in answered ${res.status()}`);
  return `/c/${workspace}`;
}
