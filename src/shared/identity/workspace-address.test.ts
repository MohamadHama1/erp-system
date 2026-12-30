// Workspace addresses (SPEC-identity §4).
import { describe, expect, it } from 'vitest';
import {
  checkWorkspaceAddress,
  demoAddress,
  isDemoWorkspace,
  normalizeWorkspaceAddress,
  workspaceSkeleton,
} from './workspace-address.ts';

describe('checkWorkspaceAddress', () => {
  it.each(['nordvik-lund', 'abc', 'bauer-und-sohn-2', 'a1b', 'x'.repeat(40)])(
    'accepts %s',
    (address) => {
      expect(checkWorkspaceAddress(address)).toEqual({ ok: true });
    },
  );

  it.each([
    ['too short', 'ab'],
    ['too long', 'x'.repeat(41)],
    ['starting with a digit', '1abc'],
    ['starting with a hyphen', '-abc'],
    ['ending with a hyphen', 'abc-'],
    ['two hyphens in a row', 'nordvik--lund'],
    ['uppercase', 'Nordvik'],
    ['a space', 'nordvik lund'],
    ['an underscore', 'nordvik_lund'],
    ['a letter outside a–z', 'nordvík'],
    ['empty', ''],
  ])('refuses %s', (_, address) => {
    expect(checkWorkspaceAddress(address)).toEqual({ ok: false, reason: 'format' });
  });

  it.each(['www', 'api', 'admin', 'login', 'signup', 'assets', 'billing', 'security', 'support'])(
    'refuses the reserved word %s',
    (address) => {
      expect(checkWorkspaceAddress(address)).toEqual({ ok: false, reason: 'reserved' });
    },
  );

  it.each(['adm1n', 'he1p', 'supp0rt', 'ad-min', 'b1lling'])(
    'refuses %s, which looks like a reserved word',
    (address) => {
      expect(checkWorkspaceAddress(address)).toEqual({ ok: false, reason: 'reserved' });
    },
  );
});

describe('a demo company’s address (SPEC-website §9.3)', () => {
  it.each(['demo-bcdfghjkmp', 'demo-2346789xyz'])('is recognised: %s', (address) => {
    expect(isDemoWorkspace(address)).toBe(true);
  });

  it.each([
    ['too short', 'demo-bcdfghjkm'],
    ['too long', 'demo-bcdfghjkmpq'],
    ['with a character it never has', 'demo-bcdfghjkmo'],
    ['without the hyphen', 'demobcdfghjkmp'],
    ['with something before it', 'x-demo-bcdfghjkmp'],
    ['any other company’s', 'demo-company'],
  ])('is not one: %s', (_, address) => {
    expect(isDemoWorkspace(address)).toBe(false);
  });

  it('can’t be signed up with, but one that only starts like it can', () => {
    expect(checkWorkspaceAddress('demo-bcdfghjkmp')).toEqual({ ok: false, reason: 'reserved' });
    expect(checkWorkspaceAddress('demo-company')).toEqual({ ok: true });
  });

  it('has no two characters that look alike, so no two demo addresses do either', () => {
    const { alphabet } = demoAddress;
    expect(new Set([...alphabet].map(workspaceSkeleton)).size).toBe(alphabet.length);
    expect(workspaceSkeleton(alphabet)).toBe(alphabet);
  });
});

describe('workspaceSkeleton', () => {
  it.each([
    ['nordvik-lund', 'nordvlklund'],
    ['n0rdvik-1und', 'nordvlklund'],
    ['corner-shop', 'comershop'],
    ['s5', 'ss'],
  ])('turns %s into %s', (address, skeleton) => {
    expect(workspaceSkeleton(address)).toBe(skeleton);
  });

  it('gives look-alikes the same skeleton', () => {
    expect(workspaceSkeleton('nordvik-lund')).toBe(workspaceSkeleton('n0rdv1k-lund'));
    expect(workspaceSkeleton('modern')).toBe(workspaceSkeleton('rnodern'));
  });
});

describe('normalizeWorkspaceAddress', () => {
  it('trims and lowercases what a person types', () => {
    expect(normalizeWorkspaceAddress('  Nordvik-Lund ')).toBe('nordvik-lund');
  });
});
