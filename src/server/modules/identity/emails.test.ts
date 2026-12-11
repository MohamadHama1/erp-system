// The sign-up emails: every language, the link, and nothing the user typed in the subject.
import { describe, expect, it } from 'vitest';
import {
  invitationEmail,
  loginSlowdownEmail,
  passwordChangedEmail,
  passwordResetEmail,
  signupAccountExistsEmail,
  signupVerificationEmail,
  twoFactorResetEmail,
  workspaceReminderEmail,
} from './emails.ts';

const languages = ['en', 'sv', 'de', 'ar'] as const;
const details = {
  name: 'Anna Berg',
  companyName: 'Nordvik Lund AB',
  workspaceUrl: 'https://erp.example.com/c/nordvik-lund',
  link: 'https://erp.example.com/signup/verify#token',
};

describe.each(languages)('in %s', (language) => {
  it('the verification email has the link, the company and the workspace address', () => {
    const email = signupVerificationEmail(language, details);
    expect(email.text).toContain(details.link);
    expect(email.text).toContain(details.companyName);
    expect(email.text).toContain(details.workspaceUrl);
    expect(email.text).toContain(details.name);
    expect(email.text).toContain('24');
    expect(email.subject).not.toContain(details.companyName);
  });

  it('the account-exists email links to sign-in and says nothing was created', () => {
    const email = signupAccountExistsEmail(language, 'https://erp.example.com/login');
    expect(email.text).toContain('https://erp.example.com/login');
    expect(email.subject.length).toBeGreaterThan(10);
  });

  it('has no line break in a subject', () => {
    for (const subject of [
      signupVerificationEmail(language, details).subject,
      signupAccountExistsEmail(language, 'x').subject,
    ]) {
      expect(subject).not.toMatch(/[\r\n]/);
    }
  });
});

it('every language has its own wording', () => {
  const subjects = new Set(languages.map((l) => signupVerificationEmail(l, details).subject));
  expect(subjects.size).toBe(4);
});

describe.each(languages)('sign-in emails in %s (T19)', (language) => {
  it('the slowdown email names the person and the number of failures', () => {
    const email = loginSlowdownEmail(language, 'Layla Haddad');
    expect(email.text).toContain('Layla Haddad');
    expect(email.text).toContain('5');
    expect(email.subject).not.toMatch(/[\r\n]/);
    expect(email.subject).not.toContain('Layla');
  });

  it('the reminder lists every workspace with its sign-in link', () => {
    const workspaces = [
      { name: 'Nordvik & Lund AB', link: 'https://erp.example.com/c/nordvik-lund/login' },
      { name: 'Bergmann Haustechnik GmbH', link: 'https://erp.example.com/c/bergmann/login' },
    ];
    const email = workspaceReminderEmail(language, 'Elin Sandberg', workspaces);
    for (const workspace of workspaces) {
      expect(email.text).toContain(`${workspace.name}\n${workspace.link}`);
    }
    expect(email.subject).not.toMatch(/[\r\n]/);
    expect(email.subject).not.toContain('Nordvik');
  });
});

it('the sign-in emails have their own wording in every language', () => {
  expect(new Set(languages.map((l) => loginSlowdownEmail(l, 'x').subject)).size).toBe(4);
  expect(new Set(languages.map((l) => workspaceReminderEmail(l, 'x', []).subject)).size).toBe(4);
});

describe.each(languages)('the invitation email in %s (T21)', (language) => {
  const invite = {
    inviterName: 'Astrid Lindqvist',
    companyName: 'Nordvik & Lund AB',
    role: 'manager' as const,
    link: 'https://erp.example.com/invite#token',
  };

  it('names who invited them, the company and the role, with the link and its 7 days', () => {
    const email = invitationEmail(language, invite);
    expect(email.text).toContain(invite.inviterName);
    expect(email.text).toContain(invite.companyName);
    expect(email.text).toContain(invite.link);
    expect(email.text).toContain('7');
    expect(email.text).toContain(
      { en: 'Manager', sv: 'Chef', de: 'Manager', ar: 'المدير' }[language],
    );
  });

  it('has nothing anyone typed in the subject, and no line break', () => {
    const { subject } = invitationEmail(language, invite);
    expect(subject).not.toContain('Nordvik');
    expect(subject).not.toContain('Astrid');
    expect(subject).not.toMatch(/[\r\n]/);
  });
});

it('the invitation email has its own wording in every language', () => {
  const invite = { inviterName: 'x', companyName: 'y', role: 'owner' as const, link: 'z' };
  expect(new Set(languages.map((l) => invitationEmail(l, invite).subject)).size).toBe(4);
});

describe.each(languages)('the password reset emails in %s (T22)', (language) => {
  const reset = { name: 'Erik Lund', link: 'https://erp.example.com/password-reset#token' };
  const changed = { name: 'Erik Lund', resetLink: 'https://erp.example.com/login/reset' };

  it('the reset email names the person, with the link and its 30 minutes', () => {
    const email = passwordResetEmail(language, reset);
    expect(email.text).toContain(reset.name);
    expect(email.text).toContain(reset.link);
    expect(email.text).toContain('30');
  });

  it('the changed email names the person, and links to a new reset in case it wasn’t them', () => {
    const email = passwordChangedEmail(language, changed);
    expect(email.text).toContain(changed.name);
    expect(email.text).toContain(changed.resetLink);
  });

  it('has nothing anyone typed in the subjects, and no line break', () => {
    for (const { subject } of [
      passwordResetEmail(language, reset),
      passwordChangedEmail(language, changed),
    ]) {
      expect(subject).not.toContain('Erik');
      expect(subject).not.toMatch(/[\r\n]/);
    }
  });
});

it('the password reset emails have their own wording in every language', () => {
  const reset = { name: 'x', link: 'y' };
  const changed = { name: 'x', resetLink: 'y' };
  expect(new Set(languages.map((l) => passwordResetEmail(l, reset).subject)).size).toBe(4);
  expect(new Set(languages.map((l) => passwordChangedEmail(l, changed).subject)).size).toBe(4);
  const both = languages.flatMap((l) => [
    passwordResetEmail(l, reset).subject,
    passwordChangedEmail(l, changed).subject,
  ]);
  expect(new Set(both).size).toBe(8);
});

describe.each(languages)('the 2FA reset email in %s (T23)', (language) => {
  const reset = {
    name: 'Layla Haddad',
    ownerName: 'Astrid Lindqvist',
    companyName: 'Nordvik & Lund AB',
    resetLink: 'https://erp.example.com/login/reset',
  };

  it('names the person, who reset it and in which company, with a password reset link', () => {
    const email = twoFactorResetEmail(language, reset);
    for (const value of Object.values(reset)) expect(email.text).toContain(value);
  });

  it('has nothing anyone typed in the subject, and no line break', () => {
    const { subject } = twoFactorResetEmail(language, reset);
    for (const value of ['Layla', 'Astrid', 'Nordvik']) expect(subject).not.toContain(value);
    expect(subject).not.toMatch(/[\r\n]/);
  });
});

it('the 2FA reset email has its own wording in every language', () => {
  const reset = { name: 'x', ownerName: 'y', companyName: 'z', resetLink: 'w' };
  expect(new Set(languages.map((l) => twoFactorResetEmail(l, reset).subject)).size).toBe(4);
});
