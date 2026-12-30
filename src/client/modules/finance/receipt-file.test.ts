import { describe, expect, it } from 'vitest';
import { ApiError } from '../../lib/api.ts';
import { fitWithin, receiptProblemOf, unsentReceipt, type PickedReceipt } from './receipt-file.ts';

describe('the size of the picture that’s sent (§7)', () => {
  it('is at most 2,500 pixels on its longer side, in the same shape', () => {
    expect(fitWithin(4032, 3024)).toEqual({ width: 2500, height: 1875 });
    expect(fitWithin(3024, 4032)).toEqual({ width: 1875, height: 2500 });
    expect(fitWithin(2500, 2500)).toEqual({ width: 2500, height: 2500 });
  });

  it('is never made bigger, and never nothing at all', () => {
    expect(fitWithin(640, 480)).toEqual({ width: 640, height: 480 });
    expect(fitWithin(50_000, 3)).toEqual({ width: 2500, height: 1 });
  });
});

describe('why a receipt wasn’t taken (§7)', () => {
  const refused = (status: number, code: string, body?: string) =>
    receiptProblemOf(new ApiError(status, code, body === undefined ? {} : { body }));

  it('knows each of the server’s reasons', () => {
    expect(refused(413, 'PAYLOAD_TOO_LARGE')).toBe('size');
    expect(refused(415, 'UNSUPPORTED_MEDIA_TYPE')).toBe('type');
    for (const reason of ['type', 'size', 'dimensions', 'structure'] as const) {
      expect(refused(422, 'VALIDATION_FAILED', reason)).toBe(reason);
    }
    expect(refused(409, 'RECEIPTS_FULL')).toBe('full');
    expect(refused(422, 'VALIDATION_FAILED', 'demo-size')).toBe('demoSize');
    expect(refused(409, 'DEMO_UPLOADS_FULL')).toBe('demoFull');
    expect(refused(429, 'RATE_LIMITED')).toBe('limit');
  });

  it('says something went wrong for anything else', () => {
    expect(refused(422, 'VALIDATION_FAILED')).toBe('failed');
    expect(refused(500, 'INTERNAL')).toBe('failed');
    expect(receiptProblemOf(new TypeError('Failed to fetch'))).toBe('failed');
  });
});

describe('a receipt that didn’t go through with its expense (§7)', () => {
  const receipt: PickedReceipt = { type: 'pdf', file: new Blob(['%PDF-']) };

  it('is kept for that expense only, until it’s let go', () => {
    unsentReceipt.keep('one', receipt, 'failed');
    expect(unsentReceipt.of('one')).toEqual({ receipt, problem: 'failed' });
    expect(unsentReceipt.of('two')).toBeUndefined();
    unsentReceipt.forget();
    expect(unsentReceipt.of('one')).toBeUndefined();
  });
});
