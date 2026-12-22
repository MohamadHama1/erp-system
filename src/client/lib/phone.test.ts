import { describe, expect, it } from 'vitest';
import { telOf } from './phone.ts';

describe('a phone link', () => {
  it.each([
    ['+46 70-174 06 05', 'tel:+46701740605'],
    ['+46 (0)70-174 06 05', 'tel:+46701740605'],
    ['070-174 06 05', 'tel:0701740605'],
    ['(089) 99998-123', 'tel:08999998123'],
    ['0221/4710 256', 'tel:02214710256'],
  ])('%s becomes %s', (phone, link) => {
    expect(telOf(phone)).toBe(link);
  });
});
