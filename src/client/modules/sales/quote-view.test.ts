import { describe, expect, it } from 'vitest';
import { shownQuoteStatuses } from '../../../shared/sales/quote.ts';
import {
  everyQuote,
  isNarrowed,
  quoteQueryOf,
  quoteViewOf,
  statusChoices,
  yearsOf,
  type QuoteView,
} from './quote-view.ts';

const customerId = '0b1c2d3e-4f50-4617-8293-000000000001';

describe('the quote list in the address (§16)', () => {
  it('starts with every quote, and writes only what differs', () => {
    expect(quoteViewOf('')).toEqual(everyQuote);
    expect(quoteQueryOf(everyQuote)).toBe('');
    expect(quoteQueryOf({ ...everyQuote, status: 'expired', page: 3 })).toBe(
      '?status=expired&page=3',
    );
  });

  it('reads back every view it writes', () => {
    const view: QuoteView = { status: 'sent', customerId, year: 2026, page: 2 };
    expect(quoteViewOf(quoteQueryOf(view))).toEqual(view);
  });

  it('falls back to the plain list for anything it doesn’t know', () => {
    for (const query of [
      '?status=open&customer=42&year=twenty&page=0',
      '?status=&customer=&year=&page=',
      '?year=1999&page=10001',
      '?year=2026.5&page=1.5',
      `?customer=${customerId}'%20OR%201=1`,
    ]) {
      expect(quoteViewOf(query)).toEqual(everyQuote);
    }
  });

  it('knows an empty list from one where nothing matches', () => {
    expect(isNarrowed({ ...everyQuote, page: 2 }, '')).toBe(false);
    expect(isNarrowed(everyQuote, 'Lindqvist')).toBe(true);
    expect(isNarrowed({ ...everyQuote, year: 2026 }, '')).toBe(true);
    expect(isNarrowed({ ...everyQuote, status: 'draft' }, '')).toBe(true);
    expect(isNarrowed({ ...everyQuote, customerId }, '')).toBe(true);
  });

  it('offers every status, and every year there are quotes from', () => {
    expect([...statusChoices].sort()).toEqual([...shownQuoteStatuses].sort());
    expect(yearsOf({ from: 2024, to: 2026 }, null)).toEqual([2026, 2025, 2024]);
    expect(yearsOf({ from: 2026, to: 2026 }, 2023)).toEqual([2026, 2023]);
    expect(yearsOf(null, null)).toEqual([]);
    expect(yearsOf(undefined, 2025)).toEqual([2025]);
  });
});
