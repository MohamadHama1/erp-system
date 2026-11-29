// Keeping the rules current (SPEC-jurisdiction §9). These tests read today's date on purpose: they
// fail when a source is due for a re-check, or when a dated value is about to run out with nothing
// after it, so the law gets reviewed before it changes under the app.
import { describe, expect, it } from 'vitest';
import { countryCodes, getJurisdiction } from './index.ts';
import type { CountryCode, Dated, IsoDate } from './types.ts';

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
];

describe.each(countryCodes)('%s', (code) => {
  const values = datedValues(code);

  it('links every value to an official page over HTTPS', () => {
    const problems = values.flatMap(({ key, entry }) => {
      const url = new URL(entry.source.url);
      const official = officialHosts.some(
        (host) => url.hostname === host || url.hostname.endsWith(`.${host}`),
      );
      return url.protocol === 'https:' && official ? [] : [`${key}: ${entry.source.url}`];
    });
    expect(problems).toEqual([]);
  });

  it('has every source checked within the last 12 months', () => {
    const oldestAllowed = shifted(today, { months: -12 });
    const problems = values
      .filter(({ entry }) => entry.source.checked < oldestAllowed || entry.source.checked > today)
      .map(({ key, entry }) => `${key}: "${entry.source.title}" checked ${entry.source.checked}`);
    expect(problems, 'Re-check these sources and update their checked date').toEqual([]);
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
