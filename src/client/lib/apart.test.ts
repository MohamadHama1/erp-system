import { describe, expect, it } from 'vitest';
import { directionOf } from './apart.ts';

describe('which way a text runs', () => {
  it.each([
    ['Service visit', 'ltr'],
    ['زيارة صيانة', 'rtl'],
    // Its first letter decides, whatever is before or after it.
    ['12:00 زيارة Lund', 'rtl'],
    ['– Lund زيارة', 'ltr'],
    ['2027', 'ltr'],
    ['', 'ltr'],
  ])('“%s” runs %s', (text, direction) => {
    expect(directionOf(text)).toBe(direction);
  });
});
