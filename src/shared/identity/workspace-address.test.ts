// Workspace addresses (SPEC-identity §4).
import { describe, expect, it } from 'vitest';
import {
  checkWorkspaceAddress,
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
