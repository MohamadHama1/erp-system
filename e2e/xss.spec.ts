// INP-2: script text typed into every free-text field the app has so far shows as plain text on
// every page that shows it, and never runs.
// - Security pass 1 (2026-12-11): the company name and the Owner's name at sign-up, and a new
//   member's name when they join.
// - Checkpoint D (2026-12-21): the company page's name, address and register details, read back on
//   that page, in the staff privacy notice and in the sections that export and delete the company;
//   and a member's name on the page that deletes them.
// - T32 (2026-12-22): every free-text field of a customer, in the list, on their page, in the form
//   and its question, and on the page that deletes them; and a note about them (T33).
// - T34 (2026-12-22): a member's name and position on the staff pages, and as someone's manager.
// - T35 (2026-12-22): a leave request's comment and the note with a rejection, for both who read them.
// - T38, T39 (2026-12-23): a project's and a task's name, description and people, in their lists,
//   forms, filters and questions, and in the notification to whoever is given the task.
// - T42 (2026-12-24): a quote's lines, reasons, reference and text, in the form, in the document
//   and in the list, with the customer's name and address and the company's own. T43: the same in
//   the invoice made from it, on the page before it's issued, and in its locked copy.
// - Checkpoint F (2026-12-25): the cancellation of that invoice (T45), which copies it.
// - T50 (2026-12-26): an expense's supplier and description, the name of whoever paid and the reason
//   it was rejected, on its page, in the form, in the list and its filter, and in both notifications.
// - T53 (2026-12-28): a task's title and project, and an appointment's title, place and people, on the
//   dashboard.
// - T55 (2026-12-29): an appointment's title and people, and a note and who wrote it, in a customer's
//   history.
// Emails, ID numbers and bank details can't hold these: they must be valid ones. The fixtures fail
// the test on any page error, console error or CSP violation; here a dialog, an injected element or
// a script fails it too.
import { randomBytes } from 'node:crypto';
import type { Page } from '@playwright/test';
import { todayAt } from '../src/server/modules/company/today.ts';
import { addDays } from '../src/shared/days.ts';
import { totpCode } from '../tests/setup/totp.ts';
import {
  e2eCode,
  e2ePassword,
  freshCompany,
  freshPerson,
  giveAppointments,
  giveCustomers,
  giveDetails,
  giveInvoices,
  giveTasks,
  signIn,
} from './accounts.ts';
import { expect, test } from './fixtures.ts';
import { latestEmailTo } from './mailpit.ts';

const id = randomBytes(4).toString('hex');
const companyName = `<script>alert(1)</script> ${id}`;
const ownerName = `<img src=x onerror=alert(1)> Berg`;
const memberName = `<script>alert(2)</script> Noah`;
const workspace = `e2e-xss-${id}`;
const home = `/c/${workspace}`;

/** Dialogs and page errors, from any page a test opens. */
const problems: string[] = [];

test.beforeEach(() => {
  problems.length = 0;
});

function watch(page: Page): void {
  page.on('dialog', (dialog) => {
    problems.push(`dialog: ${dialog.message()}`);
    void dialog.dismiss();
  });
  page.on('pageerror', (error) => problems.push(`page error: ${error.message}`));
}

/** Nothing the payloads could have made: no image pointing at "x", no script mentioning alert. */
async function expectNothingInjected(page: Page): Promise<void> {
  const injected = await page.evaluate(() => ({
    images: document.querySelectorAll('img[src="x"], [onerror]').length,
    scripts: [...document.scripts].filter((script) => script.textContent.includes('alert(')).length,
  }));
  expect(injected).toEqual({ images: 0, scripts: 0 });
}

/** The 2FA setup the sign-up and the invitation both lead to; returns the key it showed. */
async function setUpTwoFactor(page: Page): Promise<string> {
  await expect(page).toHaveURL(`${home}/two-factor/setup`);
  await expect(page.getByText(`To keep ${companyName} safe`, { exact: false })).toBeVisible();
  const key = ((await page.locator('.setup-key').textContent()) ?? '').replace(/\s/g, '');
  await page.getByLabel('Code from your authenticator app').fill(totpCode(key));
  await page.getByRole('button', { name: 'Turn on two-step sign-in' }).click();
  await page.getByLabel("I've saved these codes somewhere safe").check();
  await page.getByRole('button', { name: `Continue to ${companyName}` }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();
  return key;
}

test('script text in every text field shows as plain text, and never runs (INP-2)', async ({
  page,
  request,
  browser,
  baseURL,
}) => {
  test.setTimeout(90_000);
  watch(page);

  // Sign-up: the company name and the Owner's name.
  const email = `owner-${id}@example.com`;
  await page.goto('/signup');
  // The server's clock starts when the form gets its token, which also switches the button on.
  await expect(page.getByRole('button', { name: 'Create company' })).toBeEnabled();
  const formOpened = Date.now();
  await page.getByLabel('Company name').fill(companyName);
  await page.getByLabel('Workspace address').fill(workspace);
  await expect(page.getByText('Available', { exact: true })).toBeVisible();
  await page.getByLabel('Your name').fill(ownerName);
  await page.getByLabel('Your email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(e2ePassword);
  await page.waitForTimeout(Math.max(0, 3_500 - (Date.now() - formOpened)));
  await page.getByRole('button', { name: 'Create company' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Check your email' })).toBeVisible();

  // The email is plain text, so it carries the name exactly as typed.
  const text = await latestEmailTo(request, email);
  expect(text).toContain(companyName);
  const link = /http:\/\/127\.0\.0\.1:3100\/signup\/verify#[A-Za-z0-9_-]{43}/.exec(text)?.[0];
  await page.goto(link ?? '');
  await expect(page.getByText(`${companyName} has been created`, { exact: false })).toBeVisible();
  await expectNothingInjected(page);

  await page.getByRole('link', { name: 'Set up two-step sign-in' }).click();
  await setUpTwoFactor(page);
  await expectNothingInjected(page);

  await page.getByRole('button', { name: 'Account' }).click();
  const menu = page.getByRole('menu');
  await expect(menu.getByText(ownerName, { exact: true })).toBeVisible();
  await expect(menu.getByText(`Owner at ${companyName}`)).toBeVisible();
  await expectNothingInjected(page);

  // An invitation, accepted in another browser: the new member's name.
  await menu.getByRole('menuitem', { name: 'Members' }).click();
  await expect(page).toHaveURL(`${home}/settings/members`);
  const memberEmail = `noah-${id}@example.com`;
  await page.getByLabel('Email', { exact: true }).fill(memberEmail);
  await page.getByLabel('Role', { exact: true }).selectOption({ label: 'Employee' });
  await page.getByRole('button', { name: 'Send invitation' }).click();
  await expect(page.getByRole('status')).toContainText(memberEmail);
  const invitation = await latestEmailTo(request, memberEmail);
  expect(invitation).toContain(ownerName);
  const invitePath = /https?:\/\/[^\s/]+(\/invite#[A-Za-z0-9_-]{43})/.exec(invitation)?.[1];

  const theirs = await browser.newContext({
    baseURL,
    extraHTTPHeaders: { 'x-forwarded-for': `10.253.${id.charCodeAt(0)}.${id.charCodeAt(1)}` },
  });
  try {
    const theirPage = await theirs.newPage();
    watch(theirPage);
    await theirPage.goto(invitePath ?? '');
    await expect(
      theirPage.getByRole('heading', { level: 1, name: `Join ${companyName}` }),
    ).toBeVisible();
    await expect(
      theirPage.getByText(`${ownerName} invited you to join as Employee.`),
    ).toBeVisible();
    await expectNothingInjected(theirPage);
    await theirPage.getByLabel('Your name').fill(memberName);
    await theirPage.getByLabel('Choose a password').fill(e2ePassword);
    await theirPage.getByRole('button', { name: `Join ${companyName}` }).click();
    await setUpTwoFactor(theirPage);
    await theirPage.getByRole('button', { name: 'Account' }).click();
    await expect(theirPage.getByRole('menu').getByText(memberName, { exact: true })).toBeVisible();
    await expectNothingInjected(theirPage);
  } finally {
    await theirs.close();
  }

  // The Owner's pages that list people: members, and the security log.
  await page.reload();
  const people = page.getByRole('region', { name: /^People/ });
  await expect(people.getByText(memberName, { exact: true })).toBeVisible();
  await expect(people.getByText(ownerName, { exact: true })).toBeVisible();
  await expectNothingInjected(page);

  // The bell, which tells the Owner the new member joined (T26).
  await page.getByRole('button', { name: 'Notifications, 1 unread' }).click();
  await expect(
    page.getByRole('menuitem').getByText(`${memberName} joined as Employee`, { exact: true }),
  ).toBeVisible();
  await expectNothingInjected(page);
  await page.keyboard.press('Escape');

  await page.goto(`${home}/settings/security-log`);
  await expect(page.getByRole('heading', { level: 2, name: 'Security log' })).toBeVisible();
  const events = page.getByRole('region', { name: 'Events' });
  await expect(events.getByText(memberName, { exact: false }).first()).toBeVisible();
  await expect(page.getByLabel('Person').locator('option', { hasText: ownerName })).toHaveCount(1);
  await expectNothingInjected(page);

  // The workspace's sign-in page names the company.
  await page.context().clearCookies();
  await page.goto(`${home}/login`);
  await expect(page.getByText(companyName, { exact: false }).first()).toBeVisible();
  await expectNothingInjected(page);

  expect(problems).toEqual([]);
});

test('script text in the company details shows as plain text wherever they do (INP-2)', async ({
  page,
  baseURL,
}) => {
  watch(page);
  const person = `<img src=x onerror=alert(9)> Elin`;
  // A GmbH has every free-text field there is. The second one tries to leave its attribute.
  const typed = {
    name: `<script>alert(1)</script> Tischlerei`,
    street: `"><img src=x onerror=alert(2)> Rheinufer 8`,
    street2: `<img src=x onerror=alert(3)> Hof`,
    city: `<script>alert(4)</script> Köln`,
    seat: `<img src=x onerror=alert(5)> Köln`,
    registerCourt: `<script>alert(6)</script> Amtsgericht`,
    registerNumber: `<img src=x onerror=alert(7)> HRB`,
    directors: `<script>alert(8)</script> Jonas\n<img src=x onerror=alert(8)> Lena`,
    supervisoryChair: `<img src=x onerror=alert(10)> Vogt`,
  };
  const company = await freshCompany({ country: 'DE' });
  const member = await freshPerson({ workspace: company.slug, name: person });
  await signIn(page, baseURL ?? '', company.owner.email, company.slug);
  await page.goto(`/c/${company.slug}/settings/company`);

  const details = page.getByRole('region', { name: 'Company', exact: true });
  await details.getByLabel('Company name').fill(typed.name);
  await details.getByLabel('Street address').fill(typed.street);
  await details.getByLabel('Address line 2').fill(typed.street2);
  await details.getByLabel('Postal code').fill('50667');
  await details.getByLabel('City').fill(typed.city);
  await details.getByRole('button', { name: 'Save' }).click();
  await expect(details.getByText('Saved.')).toBeVisible();

  const taxes = page.getByRole('region', { name: 'Taxes' });
  await taxes.getByLabel('Rechtsform').selectOption('gmbh');
  await taxes.getByLabel('Sitz der Gesellschaft').fill(typed.seat);
  await taxes.getByLabel('Registergericht').fill(typed.registerCourt);
  await taxes.getByLabel('Handelsregisternummer').fill(typed.registerNumber);
  await taxes.getByLabel('Geschäftsführer').fill(typed.directors);
  await taxes.getByLabel('Vorsitz des Aufsichtsrats').fill(typed.supervisoryChair);
  await taxes.getByRole('button', { name: 'Save' }).click();
  await expect(taxes.getByText('Saved.')).toBeVisible();

  // Read back from the server: in the fields, and in the sections that name the company.
  await page.reload();
  await expect(details.getByLabel('Company name')).toHaveValue(typed.name);
  await expect(details.getByLabel('Street address')).toHaveValue(typed.street);
  await expect(details.getByLabel('Address line 2')).toHaveValue(typed.street2);
  await expect(details.getByLabel('City')).toHaveValue(typed.city);
  await expect(taxes.getByLabel('Sitz der Gesellschaft')).toHaveValue(typed.seat);
  await expect(taxes.getByLabel('Registergericht')).toHaveValue(typed.registerCourt);
  await expect(taxes.getByLabel('Handelsregisternummer')).toHaveValue(typed.registerNumber);
  await expect(taxes.getByLabel('Geschäftsführer')).toHaveValue(typed.directors);
  await expect(taxes.getByLabel('Vorsitz des Aufsichtsrats')).toHaveValue(typed.supervisoryChair);
  await expect(page.getByRole('region', { name: 'Country' })).toContainText(typed.name);
  await expect(page.getByRole('button', { name: `Delete ${typed.name}` })).toBeVisible();
  await expectNothingInjected(page);

  // The staff notice prints the name and the address.
  await page.goto(`/c/${company.slug}/privacy`);
  const address = page.locator('.notice-address').first();
  for (const line of [typed.name, typed.street, typed.street2, typed.city]) {
    await expect(address).toContainText(line);
  }
  await expectNothingInjected(page);

  // The page that deletes a member names them.
  await page.goto(`/c/${company.slug}/settings/members`);
  await page.getByRole('button', { name: `Actions for ${person}` }).click();
  await page.getByRole('menuitem', { name: 'Delete permanently' }).click();
  await expect(
    page.getByRole('heading', { level: 2, name: `Delete ${person} permanently` }),
  ).toBeVisible();
  await expect(page.getByText(member.email).first()).toBeVisible();
  await expectNothingInjected(page);

  expect(problems).toEqual([]);
});

test('script text in a customer’s details shows as plain text wherever they do (INP-2)', async ({
  page,
  baseURL,
}) => {
  watch(page);
  const typed = {
    name: `<script>alert(1)</script> Bygg`,
    contactPerson: `"><img src=x onerror=alert(2)> Mette`,
    street: `<img src=x onerror=alert(3)> Gatan 1`,
    street2: `<script>alert(4)</script> 2 tr`,
    postalCode: `<b>1058</b>`,
    city: `<img src=x onerror=alert(5)> Lund`,
    tag: `<img src=x onerror=alert(6)>`,
  };
  const company = await freshCompany();
  await signIn(page, baseURL ?? '', company.owner.email, company.slug);
  await page.goto(`/c/${company.slug}/customers/new`);

  await page.getByRole('radio', { name: 'Company' }).check();
  await page.getByLabel('Company name').fill(typed.name);
  await page.getByLabel('Contact person').fill(typed.contactPerson);
  await page.getByRole('combobox', { name: 'Tags' }).fill(typed.tag);
  await page.getByLabel('Street address').fill(typed.street);
  await page.getByLabel('Address line 2').fill(typed.street2);
  await page.getByLabel('City').fill(typed.city);
  // Norway: a postal code there is kept as it was typed.
  await page.getByLabel('Country').selectOption({ label: 'Norway' });
  await page.getByLabel('Postal code').fill(typed.postalCode);
  await page.getByRole('button', { name: 'Add customer' }).click();

  // Their page.
  await expect(page.getByRole('heading', { level: 2, name: typed.name })).toBeVisible();
  for (const text of [typed.contactPerson, typed.street, typed.street2, typed.city, typed.tag]) {
    await expect(page.getByRole('main').getByText(text).first()).toBeVisible();
  }
  await expect(page.getByText(typed.postalCode)).toBeVisible();
  await expectNothingInjected(page);
  const theirs = page.url();

  // A note, written, read back, opened to change and asked about (T33).
  const note = `<img src=x onerror=alert(7)>\n<script>alert(8)</script> javascript:alert(9)`;
  await page.getByLabel('New note').fill(note);
  await page.getByRole('button', { name: 'Add note' }).click();
  const written = page.getByRole('region', { name: 'Notes' }).getByRole('listitem');
  await expect(written.getByText('<script>')).toHaveText(note, { useInnerText: true });
  await expectNothingInjected(page);
  await written.getByRole('button', { name: /^Edit the note/ }).click();
  await expect(page.getByLabel('Change the note')).toHaveValue(note);
  await written.getByRole('button', { name: 'Cancel' }).click();
  await written.getByRole('button', { name: /^Delete the note/ }).click();
  await expectNothingInjected(page);

  // The form, its suggestions and its question.
  await page.getByRole('link', { name: 'Edit' }).click();
  await expect(page.getByLabel('Company name')).toHaveValue(typed.name);
  await expect(page.getByLabel('Contact person')).toHaveValue(typed.contactPerson);
  await expect(page.getByRole('button', { name: `Remove the tag ${typed.tag}` })).toBeVisible();
  await expect(page.locator('datalist option')).toHaveCount(1);
  await expectNothingInjected(page);

  // The list, its tag filter, and a search for the script itself.
  await page.goto(`/c/${company.slug}/customers`);
  await expect(page.getByRole('link', { name: typed.name })).toBeVisible();
  await expect(page.getByRole('cell').getByText(typed.tag)).toBeVisible();
  await expect(
    page.getByLabel('Tag', { exact: true }).locator('option', { hasText: typed.tag }),
  ).toHaveCount(1);
  await page.getByRole('searchbox', { name: 'Search' }).fill('<script>');
  await expect(page.getByRole('link', { name: typed.name })).toBeVisible();
  // An address someone sends can't carry one either.
  await page.goto(`/c/${company.slug}/customers?tag=${encodeURIComponent(typed.tag)}`);
  await expect(page.getByRole('link', { name: typed.name })).toBeVisible();
  await expectNothingInjected(page);

  // The page that deletes them names them.
  await page.goto(`${theirs}/delete`);
  await expect(
    page.getByRole('heading', { level: 2, name: `Delete ${typed.name} permanently` }),
  ).toBeVisible();
  await expectNothingInjected(page);

  expect(problems).toEqual([]);
});

test('script text in a quote and its invoice shows as plain text everywhere (INP-2)', async ({
  page,
  baseURL,
}) => {
  test.setTimeout(60_000);
  watch(page);
  const typed = {
    customer: `<script>alert(1)</script> Bygg`,
    street: `"><img src=x onerror=alert(2)> Gatan 1`,
    description: `<img src=x onerror=alert(3)>\n<script>alert(4)</script> javascript:alert(5)`,
    reason: `<img src=x onerror=alert(6)> ML 10 kap.`,
    reference: `"><img src=x onerror=alert(7)> Order`,
    text: `<script>alert(8)</script>\n<img src=x onerror=alert(9)>`,
  };
  const company = await freshCompany();
  await giveDetails(company.slug);
  await signIn(page, baseURL ?? '', company.owner.email, company.slug);
  await page.goto(`/c/${company.slug}/customers/new`);
  await page.getByRole('radio', { name: 'Company' }).check();
  await page.getByLabel('Company name').fill(typed.customer);
  await page.getByLabel('Street address').fill(typed.street);
  await page.getByLabel('Postal code').fill('211 20');
  await page.getByLabel('City').fill('Malmö');
  await page.getByRole('button', { name: 'Add customer' }).click();
  await expect(page.getByRole('heading', { level: 2, name: typed.customer })).toBeVisible();

  // The form, with the customer's name among the choices.
  await page.goto(`/c/${company.slug}/quotes/new`);
  await page.getByRole('combobox', { name: 'Customer' }).fill('Bygg');
  await expect(page.getByRole('option', { name: typed.customer })).toBeVisible();
  await expectNothingInjected(page);
  await page.getByRole('option', { name: typed.customer }).click();
  await page.getByLabel('Description').fill(typed.description);
  await page.getByLabel('Unit price').fill('100');
  await page.getByLabel('VAT rate').selectOption('exempt');
  await page.getByLabel('Why there’s no VAT').fill(typed.reason);
  await page.getByLabel('Customer’s reference').fill(typed.reference);
  await page.getByLabel('Text under the lines').fill(typed.text);
  await expectNothingInjected(page);
  await page.getByRole('button', { name: 'Save draft' }).click();

  // The document, as a draft and once it's sent, when it shows its own copy.
  let document = page.getByRole('region', { name: 'The quote as the customer sees it' });
  const everythingIsText = async ({ cancellation = false } = {}) => {
    for (const text of [typed.customer, typed.street, typed.reason, typed.reference]) {
      await expect(document.getByText(text, { exact: true })).toBeVisible();
    }
    await expect(document.locator('.document-description')).toHaveText(typed.description, {
      useInnerText: true,
    });
    // A cancellation leaves out what was written under the lines.
    await expect(document.locator('.document-text')).toHaveText(cancellation ? [] : [typed.text], {
      useInnerText: true,
    });
    await expectNothingInjected(page);
  };
  await everythingIsText();
  await page.getByRole('button', { name: 'Mark as sent' }).click();
  await page
    .getByRole('region', { name: /^Mark this quote/ })
    .getByRole('button')
    .first()
    .click();
  await expect(page.getByText(/^It’s quote O-\d{4}-0001 now/)).toBeVisible();
  await everythingIsText();
  const quote = page.url();

  // The invoice made from it: the draft, its form, the last look before it's issued, and its copy.
  await page.getByRole('button', { name: 'Mark as accepted' }).click();
  await page.getByRole('button', { name: 'Create invoice' }).click();
  document = page.getByRole('region', { name: 'The invoice as the customer sees it' });
  await everythingIsText();
  await page.getByRole('link', { name: 'Edit' }).click();
  await page.getByLabel('Delivered or done from').fill(new Date().toISOString().slice(0, 10));
  await expectNothingInjected(page);
  await page.getByRole('button', { name: 'Save draft' }).click();
  await page.getByRole('link', { name: 'Check and issue' }).click();
  await expect(page.getByRole('region', { name: 'What goes out' })).toContainText(typed.customer);
  await everythingIsText();
  await page.getByRole('button', { name: 'Issue the invoice' }).click();
  await expect(page.getByText(/^It’s invoice F-\d{4}-0001 now/)).toBeVisible();
  await everythingIsText();
  const invoice = page.url();
  await page.goto(`/c/${company.slug}/invoices`);
  await expect(page.getByRole('cell').getByText(typed.customer)).toBeVisible();
  await expect(page.getByRole('cell').getByText(typed.reference)).toBeVisible();
  await expectNothingInjected(page);
  await page.goto(quote);
  await expect(page.getByRole('link', { name: 'Open the invoice' })).toBeVisible();

  // The list, and a search for the script itself.
  await page.goto(`/c/${company.slug}/quotes`);
  await expect(page.getByRole('cell').getByText(typed.customer)).toBeVisible();
  await expect(page.getByRole('cell').getByText(typed.reference)).toBeVisible();
  await page.getByRole('searchbox', { name: 'Search' }).fill('onerror');
  await expect(page.getByRole('cell').getByText(typed.reference)).toBeVisible();
  await expectNothingInjected(page);
  // An address someone sends can't carry one either.
  await page.goto(`/c/${company.slug}/quotes?customer=${encodeURIComponent(typed.customer)}`);
  await expect(page.getByRole('cell').getByText(typed.reference)).toBeVisible();
  await expectNothingInjected(page);

  // The invoice that cancels it, which copies what the first one said (T45).
  await page.goto(invoice);
  await page.getByRole('button', { name: 'More actions for this invoice' }).click();
  await page.getByRole('menuitem', { name: 'Cancel invoice' }).click();
  await page.getByRole('button', { name: 'Cancel the invoice' }).click();
  await page.getByLabel('Code from your authenticator app').fill(e2eCode());
  await page.getByRole('button', { name: 'Confirm' }).click();
  await expect(page.getByText(/^Invoice F-\d{4}-0001 is cancelled,/)).toBeVisible();
  document = page.getByRole('region', {
    name: 'The cancellation invoice as the customer sees it',
  });
  await everythingIsText({ cancellation: true });

  expect(problems).toEqual([]);
});

test('script text in a name or a position shows as plain text on the staff pages (INP-2)', async ({
  page,
  baseURL,
}) => {
  watch(page);
  const manager = `<img src=x onerror=alert(1)> Ek`;
  const employee = `<script>alert(2)</script> Haddad`;
  const position = `"><img src=x onerror=alert(3)> javascript:alert(4)`;
  const company = await freshCompany();
  await freshPerson({ workspace: company.slug, name: manager, role: 'manager' });
  await freshPerson({ workspace: company.slug, name: employee });
  await signIn(page, baseURL ?? '', company.owner.email, company.slug);

  await page.goto(`/c/${company.slug}/staff`);
  await page.getByRole('link', { name: employee }).click();
  await expect(page.getByRole('heading', { level: 2, name: employee })).toBeVisible();
  await expectNothingInjected(page);
  await page.getByRole('link', { name: 'Edit' }).click();
  await expect(page.getByRole('heading', { level: 2, name: `Edit ${employee}` })).toBeVisible();
  await page.getByLabel('Position').fill(position);
  await page.getByLabel('Manager').selectOption({ label: manager });
  await expectNothingInjected(page);
  await page.getByRole('button', { name: 'Save' }).click();

  // Their page, then the list.
  await expect(page.getByText('The changes are saved.')).toBeVisible();
  await expect(page.getByText(position)).toBeVisible();
  await expect(page.getByRole('definition').filter({ hasText: manager })).toBeVisible();
  await expectNothingInjected(page);
  await page.goto(`/c/${company.slug}/staff`);
  await expect(page.getByRole('cell').getByText(position)).toBeVisible();
  await expect(page.getByRole('cell').getByText(manager)).toHaveCount(2);
  await expectNothingInjected(page);

  expect(problems).toEqual([]);
});

test('script text in a leave’s comment and note shows as plain text (INP-2)', async ({
  page,
  browser,
  baseURL,
}) => {
  watch(page);
  const origin = baseURL ?? '';
  const manager = `<img src=x onerror=alert(1)> Ek`;
  const comment = `<script>alert(2)</script>`;
  const note = `"><img src=x onerror=alert(3)> javascript:alert(4)`;
  const company = await freshCompany();
  const { slug: workspace } = company;
  const approver = await freshPerson({
    workspace,
    name: manager,
    role: 'manager',
    twoFactor: true,
    manager: company.owner.email,
  });
  const person = await freshPerson({ workspace, twoFactor: true, manager: approver.email });

  await signIn(page, origin, person.email, workspace);
  await page.goto(`/c/${workspace}/staff/leave/new`);
  await expect(page.getByText(`${manager} decides`)).toBeVisible();
  // A week from now, for a week: some of it is always a working day.
  const day = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
  await page.getByLabel('First day').fill(day(7));
  await page.getByLabel('Last day', { exact: true }).fill(day(14));
  await page.getByLabel('Comment (optional)').fill(comment);
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(page.getByText('Your request is sent.')).toBeVisible();
  await expect(page.getByText(comment)).toBeVisible();
  await expectNothingInjected(page);

  const context = await browser.newContext({ baseURL: origin });
  const approvers = await context.newPage();
  watch(approvers);
  await signIn(approvers, origin, approver.email, workspace);
  await approvers.goto(page.url());
  await expect(approvers.getByText(comment)).toBeVisible();
  await expectNothingInjected(approvers);
  await approvers.getByRole('button', { name: 'Reject' }).click();
  await approvers.getByLabel('Note (optional)').fill(note);
  await approvers.getByRole('button', { name: 'Reject the leave' }).click();
  // The note is on the page while it's typed too, so this waits until it's saved.
  await expect(approvers.getByText('The leave is rejected.')).toBeVisible();
  await expect(approvers.getByText(note)).toBeVisible();
  await expectNothingInjected(approvers);
  await context.close();

  await page.reload();
  await expect(page.getByText(note)).toBeVisible();
  await expect(page.getByRole('definition').filter({ hasText: manager })).toBeVisible();
  await expectNothingInjected(page);

  expect(problems).toEqual([]);
});

test('script text in a project shows as plain text wherever it does (INP-2)', async ({
  page,
  baseURL,
}) => {
  watch(page);
  const customer = `"><img src=x onerror=alert(1)> Bygg`;
  const person = `<img src=x onerror=alert(2)> Berg`;
  const project = `<script>alert(3)</script> Bänkar`;
  const description = `<img src=x onerror=alert(4)>\n<script>alert(5)</script> javascript:alert(6)`;
  const company = await freshCompany();
  await freshPerson({ workspace: company.slug, name: person });
  await signIn(page, baseURL ?? '', company.owner.email, company.slug);
  await page.goto(`/c/${company.slug}/customers/new`);
  await page.getByLabel('Name').fill(customer);
  await page.getByRole('button', { name: 'Add customer' }).click();
  await expect(page.getByRole('heading', { level: 2, name: customer })).toBeVisible();
  const theirs = page.url();

  // The form: the customers it offers, the one chosen, and the people.
  await page.goto(`/c/${company.slug}/projects/new`);
  await page.getByLabel('Name').fill(project);
  await page.getByLabel('Description').fill(description);
  await page.getByRole('combobox', { name: 'Customer' }).fill('<img');
  await expect(page.getByRole('option')).toHaveCount(1);
  await expectNothingInjected(page);
  await page.getByRole('option').click();
  await expect(page.getByRole('button', { name: `Remove ${customer}` })).toBeVisible();
  await page.getByRole('checkbox', { name: person }).check();
  await expectNothingInjected(page);
  await page.getByRole('button', { name: 'Create project' }).click();

  // Its page, with the question about deleting it.
  await expect(page.getByRole('heading', { level: 2, name: project })).toBeVisible();
  await expect(page.getByText('onerror=alert(4)')).toHaveText(description, { useInnerText: true });
  await expect(page.getByRole('link', { name: customer })).toBeVisible();
  await expect(page.getByRole('listitem').getByText(person)).toBeVisible();
  await page.getByRole('button', { name: `More actions for ${project}` }).click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  await expect(page.getByRole('heading', { name: `Delete ${project}?` })).toBeVisible();
  await expectNothingInjected(page);

  // The list, and the customer's deletion page, which names the project.
  await page.goto(`/c/${company.slug}/projects`);
  await expect(page.getByRole('link', { name: project })).toBeVisible();
  await expect(page.getByRole('cell').getByText(person)).toBeVisible();
  await expectNothingInjected(page);
  await page.goto(`${theirs}/delete`);
  await expect(page.getByRole('link', { name: project })).toBeVisible();
  await expectNothingInjected(page);

  expect(problems).toEqual([]);
});

test('script text in a task shows as plain text wherever it does (INP-2)', async ({
  page,
  browser,
  baseURL,
}) => {
  watch(page);
  const person = `<img src=x onerror=alert(1)> Berg`;
  const project = `"><script>alert(2)</script> Bänkar`;
  const title = `<img src=x onerror=alert(3)> Beställ ek`;
  const description = `<script>alert(4)</script>\n<img src=x onerror=alert(5)> javascript:alert(6)`;
  const comment = `<img src=x onerror=alert(7)>\n<a href="javascript:alert(8)">klicka</a>`;
  const company = await freshCompany();
  const theirs = await freshPerson({ workspace: company.slug, name: person, twoFactor: true });
  await signIn(page, baseURL ?? '', company.owner.email, company.slug);
  await page.goto(`/c/${company.slug}/projects/new`);
  await page.getByLabel('Name').fill(project);
  await page.getByRole('checkbox', { name: person }).check();
  await page.getByRole('button', { name: 'Create project' }).click();
  await expect(page.getByRole('heading', { level: 2, name: project })).toBeVisible();

  // The form: the project and the people it offers.
  await page.getByRole('link', { name: 'New task' }).click();
  await page.getByLabel('Title').fill(title);
  await page.getByLabel('Description').fill(description);
  await expect(page.getByLabel('Project').locator('option:checked')).toHaveText(project);
  await page.getByLabel('Assigned to').selectOption({ label: person });
  await expectNothingInjected(page);
  await page.getByRole('button', { name: 'Create task' }).click();

  // Its page, with the question about deleting it.
  await expect(page.getByRole('heading', { level: 2, name: title })).toBeVisible();
  await expect(page.getByText('onerror=alert(5)')).toHaveText(description, { useInnerText: true });
  await expect(page.getByRole('link', { name: project })).toBeVisible();
  await expect(page.getByRole('definition').filter({ hasText: person })).toBeVisible();

  // A comment on it, read and being changed (T41).
  await page.getByLabel('New comment').fill(comment);
  await page.getByRole('button', { name: 'Add comment' }).click();
  const written = page.getByRole('region', { name: 'Comments' }).getByRole('listitem');
  await expect(written.getByText('onerror=alert(7)')).toHaveText(comment, { useInnerText: true });
  await expect(written.getByRole('link')).toHaveCount(0);
  await written.getByRole('button', { name: /^Edit the comment/ }).click();
  await expect(page.getByLabel('Change the comment')).toHaveValue(comment);
  await expectNothingInjected(page);
  await written.getByRole('button', { name: 'Cancel' }).click();

  await page.getByRole('button', { name: `More actions for ${title}` }).click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  await expect(page.getByRole('heading', { name: `Delete ${title}?` })).toBeVisible();
  await expectNothingInjected(page);

  // The list, with its filters, and the project's own.
  await page.goto(`/c/${company.slug}/tasks?assignee=anyone`);
  await expect(page.getByRole('link', { name: title })).toBeVisible();
  await expect(page.getByRole('cell').getByText(person)).toBeVisible();
  await expect(page.getByLabel('Project').getByRole('option', { name: project })).toHaveCount(1);
  await expectNothingInjected(page);

  // The board: its card, the name of the card's menu, what a screen reader hears, and the message.
  await page.getByRole('button', { name: 'Board' }).click();
  const card = page.getByRole('listitem').filter({ has: page.getByRole('link', { name: title }) });
  await expect(card.getByText(person)).toBeVisible();
  await expect(card.getByText(project)).toBeVisible();
  await page.getByRole('link', { name: title }).focus();
  await page.keyboard.press('Space');
  await expect(page.getByText(`${title} is picked up.`)).toHaveCount(1);
  // The board listens for the next key from the next tick on.
  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve)));
  await page.keyboard.press('Escape');
  await expect(page.getByText(`${title} stays in To do.`)).toHaveCount(1);
  await page.getByRole('button', { name: `Move ${title}` }).click();
  await page.getByRole('menuitem', { name: 'In progress' }).click();
  await expect(page.getByText(`${title} is now in In progress.`)).toHaveCount(1);
  await expectNothingInjected(page);

  // The notifications to the person who was given it: about the task, and about the comment.
  const context = await browser.newContext({ baseURL: baseURL ?? '' });
  const window = await context.newPage();
  watch(window);
  await signIn(window, baseURL ?? '', theirs.email, company.slug);
  await window.goto(`/c/${company.slug}/dashboard`);
  await window.getByRole('button', { name: 'Notifications, 2 unread' }).click();
  await expect(window.getByRole('menuitem').filter({ hasText: title })).toHaveCount(2);
  await expectNothingInjected(window);

  // Their answer, whose author's name is on the page of whoever reads it.
  await window.getByRole('menuitem').filter({ hasText: 'commented on' }).click();
  await window.getByLabel('New comment').fill('Ja.');
  await window.getByRole('button', { name: 'Add comment' }).click();
  // Among the comments: the text box holds the same words until the comment is there.
  await expect(
    window.getByRole('region', { name: 'Comments' }).getByRole('listitem').getByText('Ja.'),
  ).toBeVisible();
  await expectNothingInjected(window);
  await context.close();
  await page.bringToFront();
  await page.goto(`/c/${company.slug}/dashboard`);
  await page.getByRole('button', { name: 'Notifications, 1 unread' }).click();
  await page
    .getByRole('menuitem')
    .filter({ hasText: `${person} commented on ${title}` })
    .click();
  await expect(written.last()).toContainText(person);
  await expectNothingInjected(page);

  expect(problems).toEqual([]);
});

test('script text in an appointment shows as plain text wherever it does (INP-2)', async ({
  page,
  browser,
  baseURL,
}) => {
  watch(page);
  const person = `<img src=x onerror=alert(1)> Berg`;
  const customer = `"><script>alert(2)</script> Kafé`;
  const title = `<img src=x onerror=alert(3)> Platsbesök`;
  const place = `"><svg onload=alert(4)> Storgatan 4`;
  const notes = `<script>alert(5)</script>\n<img src=x onerror=alert(6)> javascript:alert(7)`;
  const company = await freshCompany();
  const theirs = await freshPerson({ workspace: company.slug, name: person, twoFactor: true });
  await signIn(page, baseURL ?? '', company.owner.email, company.slug);
  await page.goto(`/c/${company.slug}/customers/new`);
  await page.getByLabel('Name').fill(customer);
  await page.getByRole('button', { name: 'Add customer' }).click();
  await expect(page.getByRole('heading', { level: 2, name: customer })).toBeVisible();

  // The form, and what stands in the way of a second one at the same time.
  // It's a week from now: nobody is told of an appointment that's over.
  const day = addDays(todayAt('SE', new Date()), 7);
  for (const again of [false, true]) {
    await page.goto(`/c/${company.slug}/calendar/new?day=${day}`);
    await page.getByLabel('Title').fill(title);
    await page.getByRole('checkbox', { name: person }).check();
    await page.getByRole('combobox', { name: 'Customer (optional)' }).fill('Kaf');
    await page.getByRole('option').click();
    await page.getByLabel('Place (optional)').fill(place);
    await page.getByLabel('Notes (optional)').fill(notes);
    await expectNothingInjected(page);
    await page.getByRole('button', { name: 'Add appointment' }).click();
    if (again) {
      const warning = page.getByRole('region', { name: 'Not everyone is free then' });
      await expect(warning.getByText(title).first()).toBeVisible();
      await expect(warning.getByText(person)).toBeVisible();
      await expectNothingInjected(page);
      await warning.getByRole('button', { name: 'Save anyway' }).click();
    }
    await expect(page.getByRole('heading', { level: 2, name: title })).toBeVisible();
  }

  // Its page, with the question about deleting it.
  await expect(page.getByText('onerror=alert(6)')).toHaveText(notes, { useInnerText: true });
  await expect(page.getByRole('definition').filter({ hasText: person })).toBeVisible();
  await expect(page.getByRole('definition').filter({ hasText: place })).toBeVisible();
  await expect(page.getByRole('link', { name: customer })).toBeVisible();
  await page.getByRole('button', { name: `More actions for ${title}` }).click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  await expect(page.getByRole('heading', { name: `Delete ${title}?` })).toBeVisible();
  await expectNothingInjected(page);

  // The week and the day on their hours, and the week as a phone's list, with the marks that name
  // people, and the filter.
  const calendar = `/c/${company.slug}/calendar?day=${day}&who=all`;
  for (const [address, width, marks] of [
    [calendar, 1280, '.hours-words'],
    [`${calendar}&view=day`, 1280, '.hours-words'],
    [calendar, 375, '.staff-tag'],
  ] as const) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto(address);
    await expect(page.getByRole('link', { name: title })).toHaveCount(2);
    await expect(page.getByText(place).first()).toBeAttached();
    await expect(page.getByText(customer).first()).toBeAttached();
    await expect(page.locator(marks).first()).toContainText(person);
    await expectNothingInjected(page);
  }
  await expect(page.getByLabel('Whose calendar').getByRole('option', { name: person })).toHaveCount(
    1,
  );
  await expectNothingInjected(page);

  // The staff view: both are in the column, and on a phone in the list, of each of the two people.
  for (const width of [1280, 375]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto(`/c/${company.slug}/calendar?day=${day}&view=staff`);
    await expect(page.getByRole('heading', { level: 3, name: person })).toBeVisible();
    await expect(page.getByRole('link', { name: title })).toHaveCount(4);
    await expect(page.getByText(place).first()).toBeAttached();
    await expect(page.getByText(`With \u2068${person}\u2069`).first()).toBeAttached();
    await expectNothingInjected(page);
  }

  // The bell of whoever is on it.
  const context = await browser.newContext({ baseURL: baseURL ?? '' });
  const their = await context.newPage();
  watch(their);
  await signIn(their, baseURL ?? '', theirs.email, company.slug);
  await their.goto(`/c/${company.slug}`);
  await their.getByRole('button', { name: /^Notifications/ }).click();
  await expect(their.getByText(title).first()).toBeVisible();
  await expectNothingInjected(their);
  await context.close();

  expect(problems).toEqual([]);
});

test('script text in an expense shows as plain text wherever it does (INP-2)', async ({
  page,
  browser,
  baseURL,
}) => {
  watch(page);
  const person = `<img src=x onerror=alert(1)> Berg`;
  const supplier = `"><script>alert(2)</script> Bygghuset`;
  const description = `<img src=x onerror=alert(3)>\n<svg onload=alert(4)> javascript:alert(5)`;
  const reason = `</textarea><script>alert(6)</script> "onmouseover="alert(7)`;
  const company = await freshCompany();
  const theirs = await freshPerson({ workspace: company.slug, name: person, twoFactor: true });
  await signIn(page, baseURL ?? '', theirs.email, company.slug);

  // The form, with the receipt's picture named after the supplier.
  await page.goto(`/c/${company.slug}/expenses/new`);
  await page.locator('input[type=file]').setInputFiles('data/demo-receipts/beslagsboden.jpg');
  await expect(page.locator('canvas')).toBeVisible();
  await page.getByLabel('Amount', { exact: true }).fill('250');
  await page.getByLabel('VAT', { exact: true }).selectOption({ index: 1 });
  await page.getByLabel('Supplier', { exact: true }).fill(supplier);
  await page.getByLabel('Paid by', { exact: true }).selectOption({ index: 2 });
  await page.getByLabel('What it was for', { exact: true }).fill(description);
  await expectNothingInjected(page);
  await page.getByRole('button', { name: 'Send for approval' }).click();

  const its = page.getByRole('heading', { level: 2, name: supplier });
  await expect(its).toBeVisible();
  await expect(page.getByText('onload=alert(4)')).toHaveText(description, { useInnerText: true });
  await expect(page.getByRole('img', { name: `Receipt from ${supplier}` })).toBeVisible();
  await expect(page.getByRole('definition').filter({ hasText: person })).toBeVisible();
  await expectNothingInjected(page);

  // The Owner: the bell, the list with its filter, the page with what has to go back to whom.
  const context = await browser.newContext({ baseURL: baseURL ?? '' });
  const owners = await context.newPage();
  watch(owners);
  await signIn(owners, baseURL ?? '', company.owner.email, company.slug);
  await owners.goto(`/c/${company.slug}`);
  await owners.getByRole('button', { name: /^Notifications/ }).click();
  await owners.getByText(`${person} sent an expense`).click();
  for (const width of [1280, 375]) {
    await owners.setViewportSize({ width, height: 800 });
    await expect(owners.getByRole('link', { name: supplier })).toBeVisible();
    await expect(owners.getByRole('cell', { name: person })).toBeVisible();
    await expect(owners.getByLabel('Person').getByRole('option', { name: person })).toHaveCount(1);
    await expectNothingInjected(owners);
  }
  await owners.getByRole('link', { name: supplier }).click();
  await owners.getByRole('button', { name: 'Reject' }).click();
  await owners.getByLabel('Why it was rejected').fill(reason);
  await owners.getByRole('button', { name: 'Reject' }).last().click();
  await expect(owners.getByText(reason)).toBeVisible();
  await expectNothingInjected(owners);
  await context.close();

  // Back with whoever sent it: the bell, the reason, and the form that corrects it.
  await page.reload();
  await page.getByRole('button', { name: /^Notifications/ }).click();
  await page.getByText(`${company.owner.name} rejected an expense: ${supplier}`).click();
  await expect(page.getByText(reason)).toBeVisible();
  await page.getByRole('link', { name: 'Correct and send again' }).click();
  await expect(page.getByRole('main').getByRole('heading', { level: 2 })).toContainText(supplier);
  await expect(page.getByLabel('What it was for', { exact: true })).toHaveValue(description);
  await expectNothingInjected(page);
  expect(problems).toEqual([]);
});

test('script text on the dashboard shows as plain text (INP-2)', async ({ page, baseURL }) => {
  watch(page);
  const person = `<img src=x onerror=alert(1)> Berg`;
  const task = `"><script>alert(2)</script> Order the boards`;
  const appointment = `<svg onload=alert(3)> <img src=x onerror=alert(4)>`;
  const place = `</p><script>alert(5)</script> "onmouseover="alert(6)`;
  const project = `<img src=x onerror=alert(7)> Terrace`;
  const company = await freshCompany();
  const { email } = await freshPerson({ workspace: company.slug, name: person });
  await signIn(page, baseURL ?? '', company.owner.email, company.slug);
  await page.goto(`/c/${company.slug}/projects/new`);
  await page.getByLabel('Name', { exact: true }).fill(project);
  await page.getByRole('main').locator('button[type=submit]').click();
  await expect(page.getByRole('heading', { level: 2, name: project })).toBeVisible();
  await giveTasks(company.slug, [{ title: task, project, assignee: company.owner.email, due: 0 }]);
  const today = todayAt('SE', new Date());
  await giveAppointments(company.slug, [
    {
      title: appointment,
      from: `${today}T00:00`,
      to: `${addDays(today, 1)}T00:00`,
      people: [email],
      place,
    },
  ]);

  await page.goto(`/c/${company.slug}`);
  const main = page.getByRole('main');
  await expect(main.getByRole('link', { name: task, exact: true })).toBeVisible();
  await expect(main.getByRole('link', { name: appointment, exact: true })).toBeVisible();
  for (const text of [project, person, place]) {
    await expect(main.getByText(text)).toBeVisible();
  }
  await expectNothingInjected(page);
  expect(problems).toEqual([]);
});

test('script text in a customer’s name shows as plain text in the reports (INP-2)', async ({
  page,
  baseURL,
}) => {
  watch(page);
  const { slug, owner } = await freshCompany();
  await giveDetails(slug);
  await giveCustomers(slug, 2);
  await giveInvoices(
    slug,
    ['Customer 001', 'Customer 002'].map((customer) => ({
      customer,
      reference: customer,
      price: 1000,
      status: 'issued',
      paidDaysAgo: 0,
    })),
  );
  await signIn(page, baseURL ?? '', owner.email, slug);
  const names = [
    `<img src=x onerror=alert(1)> Berg`,
    `</a><script>alert(2)</script> "onmouseover="alert(3)`,
  ];
  for (const [i, name] of names.entries()) {
    await page.goto(`/c/${slug}/customers`);
    await page.getByRole('link', { name: `Customer 00${i + 1}`, exact: true }).click();
    await page.getByRole('main').getByRole('link', { name: 'Edit' }).click();
    await page.getByLabel('Name', { exact: true }).fill(name);
    await page.getByRole('main').locator('button[type=submit]').click();
    await expect(page.getByRole('heading', { level: 2, name })).toBeVisible();
  }

  await page.goto(`/c/${slug}/reports`);
  for (const name of names) {
    await expect(page.getByRole('main').getByRole('link', { name, exact: true })).toBeVisible();
  }
  await expectNothingInjected(page);
  expect(problems).toEqual([]);
});

test('script text in a customer’s history shows as plain text (INP-2)', async ({
  page,
  baseURL,
}) => {
  watch(page);
  const person = `<img src=x onerror=alert(1)> Berg`;
  const title = `<svg onload=alert(2)> <img src=x onerror=alert(3)>`;
  const note = `</p><script>alert(4)</script> "onmouseover="alert(5) javascript:alert(6)`;
  const customer = 'Customer 001';
  const { slug, owner } = await freshCompany();
  const { email } = await freshPerson({ workspace: slug, name: person, twoFactor: true });
  await giveCustomers(slug, 1);
  const today = todayAt('SE', new Date());
  await giveAppointments(
    slug,
    [-1, 1].map((days) => ({
      title,
      from: `${addDays(today, days)}T09:00`,
      to: `${addDays(today, days)}T10:00`,
      people: [email, owner.email],
      customer,
    })),
  );
  await signIn(page, baseURL ?? '', email, slug);
  await page.goto(`/c/${slug}/customers`);
  const main = page.getByRole('main');
  await main.getByRole('link', { name: customer, exact: true }).click();
  await page.getByLabel('New note').fill(note);
  await page.getByRole('button', { name: 'Add note' }).click();
  await expect(main.getByRole('listitem').getByText(note)).toBeVisible();

  await main.getByRole('link', { name: 'History', exact: true }).click();
  // One that's over and one that's coming up.
  await expect(main.getByRole('link', { name: title, exact: true })).toHaveCount(2);
  await expect(main.getByRole('link', { name: /^Note by/ })).toContainText(person);
  await expect(main.getByText(note, { exact: true })).toBeVisible();
  await expect(main.getByText(person).last()).toBeVisible();
  await expectNothingInjected(page);
  expect(problems).toEqual([]);
});
