import { describe, expect, it } from 'vitest';
import type { TFunction } from 'i18next';
import { gapsByPage, gapText } from './gaps.ts';

describe('what’s missing, by the page that fills it (§5)', () => {
  it('sends an address to the customer, and everything else to the document', () => {
    expect(
      gapsByPage(['customerStreet', 'customerPostalCode', 'customerCity', 'supply', 'lines']),
    ).toEqual({
      document: ['supply', 'lines'],
      customer: ['customerStreet', 'customerPostalCode', 'customerCity'],
    });
    // Another customer has to be chosen, which is done on the document.
    expect(gapsByPage(['customerArchived']).document).toEqual(['customerArchived']);
  });

  it('says from which day another VAT rate applies, as the reader writes dates', () => {
    const t = ((key: string, { date }: { date: string }) => `${key}: ${date}`) as TFunction;
    expect(gapText(t, 'rateChanged', 'en', '2026-04-01')).toBe(
      'sales.gaps.rateChanged: April 1, 2026',
    );
  });
});
