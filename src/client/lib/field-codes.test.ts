import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { fieldCodesFromServer, fieldCodesOf } from './field-codes.ts';

describe('the server’s field codes', () => {
  it('are read by field name', () => {
    expect(
      fieldCodesFromServer({
        'body.iban': 'check-digit',
        'body.directors.0': 'too_small',
        body: 'x',
      }),
    ).toEqual({ iban: 'check-digit', directors: 'too_small', form: 'x' });
  });
});

describe('the browser’s own check', () => {
  it('gives each field its first problem, with our own reasons kept', () => {
    const schema = z.object({
      name: z.string().min(1),
      iban: z.string().refine(() => false, 'check-digit'),
      note: z.string().refine(() => false, 'Not a reason code'),
    });
    const result = schema.safeParse({ name: '', iban: 'x', note: 'x' });
    expect(result.success ? {} : fieldCodesOf(result.error)).toEqual({
      name: 'too_small',
      iban: 'check-digit',
      note: 'custom',
    });
  });
});
