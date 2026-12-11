// The security alert emails (LOG-3, T24): every language, what each says, the DB-IP credit when a
// country is shown, and nothing anyone typed in a subject.
import { describe, expect, it } from 'vitest';
import {
  dbIpCredit,
  newSignInEmail,
  ownerChangeEmail,
  twoFactorLockedEmail,
  type OwnerChange,
} from './alert-emails.ts';

const languages = ['en', 'sv', 'de', 'ar'] as const;
const typed = ['Layla', 'Astrid', 'Nordvik', 'sofia@'];
const changes: OwnerChange[] = [
  { kind: 'invited', email: 'sofia@nordvik-lund.example' },
  { kind: 'promoted', person: 'Layla Haddad' },
  { kind: 'demoted', person: 'Layla Haddad', role: 'manager' },
  { kind: 'switched-off', person: 'Layla Haddad' },
  { kind: 'switched-on', person: 'Layla Haddad' },
];
const owners = {
  name: 'Bo Lund',
  actorName: 'Astrid Lindqvist',
  companyName: 'Nordvik & Lund AB',
  logLink: 'https://erp.example.com/c/nordvik-lund/settings/security-log',
};
const signIn = {
  name: 'Astrid Lindqvist',
  companyName: 'Nordvik & Lund AB',
  at: new Date(Date.UTC(2026, 11, 11, 9, 30)),
  ip: '198.51.100.20',
  userAgent:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  country: undefined,
  newDevice: true,
  newCountry: false,
  resetLink: 'https://erp.example.com/login/reset',
  logLink: 'https://erp.example.com/c/nordvik-lund/settings/security-log',
};

describe.each(languages)('the Owner-change email in %s', (language) => {
  it.each(changes.map((change) => [change.kind, change] as const))(
    '%s names who, what, the company and the log',
    (_, change) => {
      const email = ownerChangeEmail(language, { ...owners, change });
      for (const value of [owners.name, owners.actorName, owners.companyName, owners.logLink]) {
        expect(email.text).toContain(value);
      }
      expect(email.text).toContain('email' in change ? change.email : change.person);
    },
  );

  it('the five changes read differently', () => {
    const texts = changes.map((change) => ownerChangeEmail(language, { ...owners, change }).text);
    expect(new Set(texts).size).toBe(changes.length);
  });

  it('has nothing anyone typed in the subject, and no line break', () => {
    for (const change of changes) {
      const { subject } = ownerChangeEmail(language, { ...owners, change });
      for (const value of typed) expect(subject).not.toContain(value);
      expect(subject).not.toMatch(/[\r\n]/);
    }
  });
});

describe.each(languages)('the 2FA-locked email in %s', (language) => {
  const locked = {
    name: 'Layla Haddad',
    companyName: 'Nordvik & Lund AB',
    minutes: 15,
    resetLink: 'https://erp.example.com/login/reset',
  };

  it('names the person and the company, with the minutes and a password reset link', () => {
    const { text, subject } = twoFactorLockedEmail(language, locked);
    for (const value of [locked.name, locked.companyName, locked.resetLink, '15']) {
      expect(text).toContain(value);
    }
    for (const value of typed) expect(subject).not.toContain(value);
    expect(subject).not.toMatch(/[\r\n]/);
  });
});

describe.each(languages)('the new sign-in email in %s', (language) => {
  it('says when, the browser and system, and the IP, with both links', () => {
    const { text, subject } = newSignInEmail(language, signIn);
    for (const value of [
      signIn.name,
      signIn.ip,
      'Chrome',
      'Windows',
      signIn.resetLink,
      signIn.logLink,
    ]) {
      expect(text).toContain(value);
    }
    expect(text).toContain('2026');
    for (const value of typed) expect(subject).not.toContain(value);
    expect(subject).not.toMatch(/[\r\n]/);
  });

  it('names the country in its own language, with the DB-IP credit, only when there is one', () => {
    expect(newSignInEmail(language, signIn).text).not.toContain('DB-IP');
    const withCountry = newSignInEmail(language, { ...signIn, country: 'DE', newCountry: true });
    const germany = new Intl.DisplayNames([language], { type: 'region' }).of('DE') ?? 'DE';
    expect(withCountry.text).toContain(germany);
    expect(withCountry.text.endsWith(dbIpCredit)).toBe(true);
  });

  it('reads differently for a new device, a new country, and both', () => {
    const texts = [
      newSignInEmail(language, { ...signIn, country: 'DE' }).text,
      newSignInEmail(language, { ...signIn, country: 'DE', newDevice: false, newCountry: true })
        .text,
      newSignInEmail(language, { ...signIn, country: 'DE', newCountry: true }).text,
    ];
    expect(new Set(texts).size).toBe(3);
  });
});

it('the alert emails have their own wording in every language', () => {
  const subjects = (make: (language: (typeof languages)[number]) => string) =>
    new Set(languages.map(make)).size;
  expect(subjects((l) => ownerChangeEmail(l, { ...owners, change: changes[1]! }).subject)).toBe(4);
  expect(
    subjects(
      (l) =>
        twoFactorLockedEmail(l, { name: 'x', companyName: 'y', minutes: 15, resetLink: 'z' })
          .subject,
    ),
  ).toBe(4);
  expect(subjects((l) => newSignInEmail(l, signIn).subject)).toBe(4);
});
