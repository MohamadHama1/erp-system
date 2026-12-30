import { describe, expect, it } from 'vitest';
import {
  isLoginPage,
  loginHref,
  membersHref,
  pathInWorkspace,
  returnPath,
  securityLogHref,
  twoFactorSettingsHref,
  twoFactorSetupHref,
  workspaceFromInput,
  workspaceHome,
  workspaceHref,
} from './paths.ts';
import {
  forgetSignedIn,
  markSignedIn,
  signedInToCompany,
  takeSessionEnded,
} from './session-marker.ts';

describe('workspace addresses', () => {
  it('builds the app and login addresses under /c/<workspace>', () => {
    expect(workspaceHome('nordvik-lund')).toBe('/c/nordvik-lund');
    expect(workspaceHref('nordvik-lund', '/')).toBe('/c/nordvik-lund');
    expect(workspaceHref('nordvik-lund', '/customers')).toBe('/c/nordvik-lund/customers');
    expect(loginHref('nordvik-lund')).toBe('/c/nordvik-lund/login');
    expect(twoFactorSetupHref('nordvik-lund')).toBe('/c/nordvik-lund/two-factor/setup');
    expect(twoFactorSettingsHref('nordvik-lund')).toBe('/c/nordvik-lund/account/two-factor');
    expect(securityLogHref('nordvik-lund')).toBe('/c/nordvik-lund/settings/security-log');
  });

  it('leads a demo company to the demo’s page, since nobody can sign in to one again (T24d)', () => {
    expect(loginHref('demo-bcdfghjkmp')).toBe('/demo');
    expect(isLoginPage('demo-bcdfghjkmp', '/demo')).toBe(true);
    expect(isLoginPage('demo-bcdfghjkmp', '/c/demo-bcdfghjkmp')).toBe(false);
    expect(loginHref('demo-company')).toBe('/c/demo-company/login'); // someone's own address
  });

  it('never returns to 2FA setup after signing in', () => {
    expect(returnPath('nordvik-lund', '/c/nordvik-lund/two-factor/setup')).toBe('/c/nordvik-lund');
    expect(returnPath('nordvik-lund', '/c/nordvik-lund/account/two-factor')).toBe(
      '/c/nordvik-lund/account/two-factor',
    );
  });

  it('knows the login page, with both of its steps, from any other', () => {
    expect(isLoginPage('nordvik-lund', '/c/nordvik-lund/login')).toBe(true);
    expect(isLoginPage('nordvik-lund', '/c/nordvik-lund/login/code')).toBe(true);
    expect(isLoginPage('nordvik-lund', '/c/nordvik-lund')).toBe(false);
    expect(isLoginPage('nordvik-lund', '/c/nordvik-lund/loginx')).toBe(false);
    expect(isLoginPage('nordvik-lund', '/c/bergmann-haustechnik/login')).toBe(false);
  });

  it('finds the page inside the workspace', () => {
    expect(pathInWorkspace('/c/nordvik-lund')).toBe('/');
    expect(pathInWorkspace('/c/nordvik-lund/')).toBe('/');
    expect(pathInWorkspace('/c/nordvik-lund/customers/42')).toBe('/customers/42');
    expect(pathInWorkspace('/signup')).toBe('/signup');
  });

  it('returns to a page of the same workspace only, and never to the login page', () => {
    expect(returnPath('nordvik-lund', '/c/nordvik-lund/invoices/7')).toBe(
      '/c/nordvik-lund/invoices/7',
    );
    expect(returnPath('nordvik-lund', '/c/nordvik-lund')).toBe('/c/nordvik-lund');
    expect(returnPath('nordvik-lund', '/c/bergmann-haustechnik/invoices')).toBe('/c/nordvik-lund');
    expect(returnPath('nordvik-lund', '/c/nordvik-lundx/tasks')).toBe('/c/nordvik-lund');
    expect(returnPath('nordvik-lund', '/c/nordvik-lund/login')).toBe('/c/nordvik-lund');
    expect(returnPath('nordvik-lund', 'https://evil.example/c/nordvik-lund')).toBe(
      '/c/nordvik-lund',
    );
    expect(returnPath('nordvik-lund', undefined)).toBe('/c/nordvik-lund');
  });
});

describe('step 1 input', () => {
  it('takes the address as typed, or out of a pasted link', () => {
    expect(workspaceFromInput('  Nordvik-Lund ')).toBe('nordvik-lund');
    expect(workspaceFromInput('erp.example.com/c/nordvik-lund')).toBe('nordvik-lund');
    expect(workspaceFromInput('https://erp.example.com/c/Nordvik-Lund/login')).toBe('nordvik-lund');
    expect(workspaceFromInput('/c/nordvik-lund?x=1')).toBe('nordvik-lund');
    expect(workspaceFromInput('')).toBe('');
  });
});

describe('the signed-in marker', () => {
  function memory() {
    const items = new Map<string, string>();
    return {
      items,
      getItem: (k: string) => items.get(k) ?? null,
      setItem: (k: string, v: string) => void items.set(k, v),
      removeItem: (k: string) => void items.delete(k),
    };
  }

  it('says a session ended once, and only for the workspace it was in', () => {
    const storage = memory();
    markSignedIn(storage, 'nordvik-lund');
    expect(takeSessionEnded(storage, 'bergmann-haustechnik')).toBe(false);
    expect(takeSessionEnded(storage, 'nordvik-lund')).toBe(true);
    expect(takeSessionEnded(storage, 'nordvik-lund')).toBe(false);
  });

  it('forgets the workspace after signing out', () => {
    const storage = memory();
    markSignedIn(storage, 'nordvik-lund');
    forgetSignedIn(storage);
    expect(takeSessionEnded(storage, 'nordvik-lund')).toBe(false);
  });

  it('tells a company of someone’s own from a demo (T24d)', () => {
    const storage = memory();
    expect(signedInToCompany(storage)).toBe(false);
    markSignedIn(storage, 'demo-bcdfghjkmp');
    expect(signedInToCompany(storage)).toBe(false);
    markSignedIn(storage, 'nordvik-lund');
    expect(signedInToCompany(storage)).toBe(true);
  });

  it('keeps working when storage is blocked', () => {
    const blocked = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
      removeItem: () => {
        throw new Error('blocked');
      },
    };
    expect(() => markSignedIn(blocked, 'nordvik-lund')).not.toThrow();
    expect(takeSessionEnded(blocked, 'nordvik-lund')).toBe(false);
    expect(takeSessionEnded(undefined, 'nordvik-lund')).toBe(false);
    expect(signedInToCompany(blocked)).toBe(false);
  });
});

it('puts the members page under the workspace’s settings (T21)', () => {
  expect(membersHref('nordvik-lund')).toBe('/c/nordvik-lund/settings/members');
});
