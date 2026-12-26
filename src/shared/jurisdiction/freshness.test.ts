// Keeping the rules current (SPEC-jurisdiction §9). These tests read today's date on purpose: they
// fail when a source is due for a re-check, or when a dated value is about to run out with nothing
// after it, so the law gets reviewed before it changes under the app.
import { describe, expect, it } from 'vitest';
import { germanStates, municipalDays } from './holidays.ts';
import { countryCodes, getJurisdiction } from './index.ts';
import type { CountryCode, Dated, HolidayOptions, IsoDate, Source } from './types.ts';

const today = new Date().toISOString().slice(0, 10) as IsoDate;

function shifted(date: IsoDate, change: { days?: number; months?: number }): IsoDate {
  const moved = new Date(`${date}T00:00:00Z`);
  moved.setUTCMonth(moved.getUTCMonth() + (change.months ?? 0));
  moved.setUTCDate(moved.getUTCDate() + (change.days ?? 0));
  return moved.toISOString().slice(0, 10) as IsoDate;
}

/** Every dated value in a pack. Entries with the same key follow one another in time. */
function datedValues(code: CountryCode): { key: string; entry: Dated<unknown> }[] {
  const { vat } = getJurisdiction(code);
  return [
    ...vat.rateTable.map((entry) => ({ key: `VAT rate "${entry.value.id}"`, entry })),
    ...vat.smallBusinessExemption.map((entry) => ({ key: 'small-business exemption', entry })),
    ...vat.simplifiedInvoiceLimits.map((entry) => ({ key: 'simplified invoice limit', entry })),
  ];
}

/**
 * Every source a pack cites besides its dated values: the holiday laws (read across the years the
 * one-off days fall in, for every state, with every town-only day on), the invoice rules and notes,
 * leave, retention, the legal pages and the data protection authorities.
 */
function otherSources(code: CountryCode): { key: string; source: Source }[] {
  const pack = getJurisdiction(code);
  const options: HolidayOptions[] = [
    {},
    ...germanStates.map((state) => ({
      state,
      municipalDays,
    })),
  ];
  const years = Array.from({ length: 10 }, (_, index) => 2023 + index);
  const { invoiceRules } = pack;
  const notes = [invoiceRules.smallBusinessExemptionNote, invoiceRules.fSkattNote];
  return [
    ...years.flatMap((year) =>
      options.flatMap((option) =>
        pack.holidays(year, option).map((holiday) => ({
          key: `holiday "${holiday.id}"`,
          source: holiday.source,
        })),
      ),
    ),
    ...invoiceRules.requiredFields.map((field) => ({ key: field.reference, source: field.source })),
    ...notes.flatMap((note) => (note ? [{ key: 'invoice note', source: note.source }] : [])),
    ...(invoiceRules.eInvoices?.sources ?? []).map((source) => ({ key: 'e-invoices', source })),
    { key: 'minimum leave', source: pack.leave.source },
    { key: 'leave year', source: pack.leave.yearSource },
    { key: 'illness during leave', source: pack.leave.illness.source },
    { key: 'first leave year', source: pack.leave.firstYear.source },
    { key: 'carrying leave over', source: pack.leave.carryOver.source },
    ...(pack.leave.wholeDays ? [{ key: 'half days', source: pack.leave.wholeDays }] : []),
    { key: 'retention', source: pack.retention.source },
    ...pack.legalPages.map((page) => ({ key: `legal page "${page.id}"`, source: page.source })),
    ...[null, ...germanStates].flatMap((state) => {
      const authority = pack.dataProtection.authorityFor(state);
      return authority ? [{ key: `authority "${authority.name}"`, source: authority.source }] : [];
    }),
    { key: 'authority list', source: pack.dataProtection.directory },
  ];
}

/** Government and law sites only. A new kind of source is added here on purpose. */
const officialHosts = [
  'riksdagen.se',
  'skatteverket.se',
  'bfn.se',
  'gesetze-im-internet.de',
  'bundesfinanzministerium.de',
  'bzst.de',
  'bmi.bund.de',
  'eur-lex.europa.eu',
  // The data protection authorities (SPEC-privacy §8.2): IMY, the federal one's list of the states'
  // authorities, the states' conference, and Bayern's office for companies.
  'imy.se',
  'bfdi.bund.de',
  'datenschutzkonferenz-online.de',
  'lda.bayern.de',
  // The 16 states' law portals. NI-VORIS is Niedersachsen's official one, run by Wolters Kluwer.
  'landesrecht-bw.de',
  'gesetze-bayern.de',
  'berlin.de',
  'brandenburg.de',
  'bremen.de',
  'landesrecht-hamburg.de',
  'hessen.de',
  'landesrecht-mv.de',
  'voris.wolterskluwer-online.de',
  'nrw.de',
  'rlp.de',
  'saarland.de',
  'sachsen.de',
  'sachsen-anhalt.de',
  'gesetze-rechtsprechung.sh.juris.de',
  'thueringen.de',
];

describe.each(countryCodes)('%s', (code) => {
  const values = datedValues(code);
  const sources = [
    ...values.map(({ key, entry }) => ({ key, source: entry.source })),
    ...otherSources(code),
  ];

  it('links every value to an official page over HTTPS', () => {
    const problems = sources.flatMap(({ key, source }) => {
      const url = new URL(source.url);
      const official = officialHosts.some(
        (host) => url.hostname === host || url.hostname.endsWith(`.${host}`),
      );
      return url.protocol === 'https:' && official ? [] : [`${key}: ${source.url}`];
    });
    expect([...new Set(problems)]).toEqual([]);
  });

  it('has every source checked within the last 12 months', () => {
    const oldestAllowed = shifted(today, { months: -12 });
    const problems = sources
      .filter(({ source }) => source.checked < oldestAllowed || source.checked > today)
      .map(({ source }) => `"${source.title}" checked ${source.checked}`);
    expect([...new Set(problems)], 'Re-check these sources and update their checked date').toEqual(
      [],
    );
  });

  it('has nothing ending in the next 90 days without a value to follow it', () => {
    const horizon = shifted(today, { days: 90 });
    const problems = values
      .filter(({ entry }) => entry.validTo !== undefined && entry.validTo < horizon)
      .filter(
        ({ key, entry }) =>
          !values.some(
            (other) =>
              other.key === key && other.entry.validFrom === shifted(entry.validTo!, { days: 1 }),
          ),
      )
      .map(({ key, entry }) => `${key}: ends ${entry.validTo} with nothing after it`);
    expect(problems, 'Find out what the law says after these dates').toEqual([]);
  });

  it('never has two values for the same thing on the same day', () => {
    const problems: string[] = [];
    for (const key of new Set(values.map((value) => value.key))) {
      const entries = values
        .filter((value) => value.key === key)
        .map((value) => value.entry)
        .sort((a, b) => a.validFrom.localeCompare(b.validFrom));
      entries.forEach((entry, index) => {
        if (entry.validTo !== undefined && entry.validTo < entry.validFrom) {
          problems.push(`${key}: ends before it starts`);
        }
        const next = entries[index + 1];
        if (next && (entry.validTo === undefined || next.validFrom <= entry.validTo)) {
          problems.push(`${key}: ${entry.validFrom} overlaps ${next.validFrom}`);
        }
      });
    }
    expect(problems).toEqual([]);
  });

  it('keeps every VAT rate in whole basis points from 0 to 100%', () => {
    for (const { value } of getJurisdiction(code).vat.rateTable) {
      expect(Number.isInteger(value.basisPoints)).toBe(true);
      expect(value.basisPoints).toBeGreaterThanOrEqual(0);
      expect(value.basisPoints).toBeLessThanOrEqual(10_000);
    }
  });
});
