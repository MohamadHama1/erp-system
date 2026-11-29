// T11 proof only: this test fails on purpose, to show that CI blocks a pull request with a
// failing test from merging into main. This branch is closed without merging.
import { expect, it } from 'vitest';

it('fails on purpose (T11 branch-protection proof)', () => {
  expect(1 + 1).toBe(3);
});
