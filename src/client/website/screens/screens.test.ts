// The numbers behind the screens (SPEC-website §5): the invoice's totals and fields, the leave
// minimum and the holidays come from the jurisdiction module. The browser tests check that the
// rendered screens show them.
import { describe, expect, it } from 'vitest';
import { getJurisdiction } from '../../../shared/jurisdiction/index.ts';
import type { CountryCode } from '../../../shared/jurisdiction/types.ts';
import { languages } from '../../lib/preferences.ts';
import { formatLocales, loadMessages, translator } from '../i18n.ts';
import { stopIds } from '../timeline.ts';
import { includedVat } from './expenses.ts';
import { describeScreen, screenIds, type ScreenContext } from './index.ts';
import { invoiceFields, invoiceTotals } from './invoices.ts';
import { upcomingHolidays } from './staff.ts';

const today = new Date(2026, 11, 16, 12);

async function context(country: CountryCode, language = 'en' as const): Promise<ScreenContext> {
  return {
    country,
    language,
    t: translator(await loadMessages(language)),
    locale: formatLocales[language],
    today,
  };
}

describe('the invoice', () => {
  it('adds up 32 hours and a workshop at the standard rate, as the jurisdiction module does', async () => {
    const se = invoiceTotals(await context('SE'));
    expect(se.standard.basisPoints).toBe(2500);
    expect(se.totals.lineNets).toEqual([3_680_000, 1_800_000]);
    expect(se.totals.vat).toBe(1_370_000);
    expect(se.totals.total).toBe(6_850_000);

    const de = invoiceTotals(await context('DE'));
    expect(de.standard.basisPoints).toBe(1900);
    expect(de.totals.lineNets).toEqual([304_000, 140_000]);
    expect(de.totals.vat).toBe(84_360);
    expect(de.totals.total).toBe(528_360);
  });

  it.each(['SE', 'DE'] as const)(
    'lists the fields %s requires, each with a name',
    async (country) => {
      const ctx = await context(country);
      const fields = invoiceFields(ctx);
      expect(fields.length).toBe(country === 'SE' ? 10 : 11);
      for (const field of fields) {
        expect(ctx.t(`screen.field.${field.id}` as never)).not.toMatch(/^screen\./);
      }
    },
  );
});

describe('the receipt', () => {
  it('takes the VAT out of the price, rounded to the smallest unit', () => {
    expect(includedVat(41_250, 2500)).toBe(8_250);
    expect(includedVat(3_780, 1900)).toBe(604);
  });
});

describe('the holidays', () => {
  it('are the next four from today, Bayern’s for the German company', async () => {
    const de = upcomingHolidays(await context('DE'), 4);
    const expected = [
      ...getJurisdiction('DE').holidays(2026, { state: 'BY' }),
      ...getJurisdiction('DE').holidays(2027, { state: 'BY' }),
    ].filter((day) => day.date >= '2026-12-16');
    expect(de).toEqual(expected.slice(0, 4));
    expect(de.map((day) => day.id)).toEqual([
      'christmas-day',
      'boxing-day',
      'new-years-day',
      'epiphany',
    ]);
  });

  it('carry on into next year for the Swedish company', async () => {
    const se = upcomingHolidays(await context('SE'), 4);
    expect(se.map((day) => day.date)).toEqual([
      '2026-12-24',
      '2026-12-25',
      '2026-12-26',
      '2026-12-31',
    ]);
  });
});

describe('the screens', () => {
  it('are the stops that show one, in order', () => {
    expect(stopIds.filter((id) => (screenIds as readonly string[]).includes(id))).toEqual(
      screenIds,
    );
  });

  it.each(languages)('are described in words in %s', async (language) => {
    for (const country of ['SE', 'DE'] as const) {
      const ctx = {
        ...(await context(country)),
        language,
        t: translator(await loadMessages(language)),
      };
      for (const id of screenIds) {
        const text = describeScreen(id, ctx);
        expect(text, id).not.toMatch(/\{\{|^picture\./);
        expect(text.length, id).toBeGreaterThan(20);
      }
    }
  });
});
