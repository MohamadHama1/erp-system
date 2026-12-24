import { describe, expect, it } from 'vitest';
import { shownInvoiceStatuses } from '../../../shared/sales/invoice.ts';
import { shownQuoteStatuses, type ShownQuoteStatus } from '../../../shared/sales/quote.ts';
import {
  everything,
  isNarrowed,
  listQueryOf,
  listViewOf,
  yearsOf,
  type ListView,
} from './list-view.ts';

const customerId = '0b1c2d3e-4f50-4617-8293-000000000001';
const quotesIn = (query: string) => listViewOf(query, shownQuoteStatuses);

describe('a list in the address (§16)', () => {
  it('starts with everything, and writes only what differs', () => {
    expect(quotesIn('')).toEqual(everything);
    expect(listQueryOf(everything)).toBe('');
    expect(listQueryOf({ ...everything, status: 'expired', page: 3 })).toBe(
      '?status=expired&page=3',
    );
  });

  it('reads back every view it writes', () => {
    const view: ListView<ShownQuoteStatus> = { status: 'sent', customerId, year: 2026, page: 2 };
    expect(quotesIn(listQueryOf(view))).toEqual(view);
  });

  it('knows the statuses of its own kind only', () => {
    expect(listViewOf('?status=overdue', shownInvoiceStatuses).status).toBe('overdue');
    expect(quotesIn('?status=overdue').status).toBeNull();
    expect(listViewOf('?status=sent', shownInvoiceStatuses).status).toBeNull();
  });

  it('falls back to the plain list for anything it doesn’t know', () => {
    for (const query of [
      '?status=open&customer=42&year=twenty&page=0',
      '?status=&customer=&year=&page=',
      '?year=1999&page=10001',
      '?year=2026.5&page=1.5',
      `?customer=${customerId}'%20OR%201=1`,
    ]) {
      expect(quotesIn(query)).toEqual(everything);
    }
  });

  it('knows an empty list from one where nothing matches', () => {
    expect(isNarrowed({ ...everything, page: 2 }, '')).toBe(false);
    expect(isNarrowed(everything, 'Lindqvist')).toBe(true);
    expect(isNarrowed({ ...everything, year: 2026 }, '')).toBe(true);
    expect(isNarrowed({ ...everything, status: 'draft' }, '')).toBe(true);
    expect(isNarrowed({ ...everything, customerId }, '')).toBe(true);
  });

  it('offers every year there are any from', () => {
    expect(yearsOf({ from: 2024, to: 2026 }, null)).toEqual([2026, 2025, 2024]);
    expect(yearsOf({ from: 2026, to: 2026 }, 2023)).toEqual([2026, 2023]);
    expect(yearsOf(null, null)).toEqual([]);
    expect(yearsOf(undefined, 2025)).toEqual([2025]);
  });
});
