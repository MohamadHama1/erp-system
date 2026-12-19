// The facts at the peak and in the staff copy (SPEC-website §5), computed from the jurisdiction
// module, the same code the app uses. Nothing here is typed in by hand.
import { inForce } from '../../shared/jurisdiction/dated.ts';
import { getJurisdiction } from '../../shared/jurisdiction/index.ts';
import type { CountryCode, IsoDate } from '../../shared/jurisdiction/types.ts';
import { isolate } from './dom.ts';
import type { Translate } from './i18n.ts';
import { invoiceSituation } from './screens/demo.ts';

export interface Fact {
  readonly label: string;
  readonly value: string;
}

/** A date as `YYYY-MM-DD` in the visitor's own time zone. */
export function isoDay(date: Date): IsoDate {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` as IsoDate;
}

export function formatMoney(
  country: CountryCode,
  minor: number,
  locale: string,
  fractionDigits = 2,
): string {
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency: getJurisdiction(country).currency.code,
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  }).format(minor / 100);
}

export function formatPercent(basisPoints: number, locale: string): string {
  return new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 2 }).format(
    basisPoints / 10_000,
  );
}

/** The VAT rates in force, highest first, without the 0% of exempt sales. */
export function vatRates(country: CountryCode, today: IsoDate): number[] {
  const rates = getJurisdiction(country)
    .vat.rates(today)
    .map((rate) => rate.basisPoints)
    .filter((basisPoints) => basisPoints > 0);
  return [...new Set(rates)].sort((a, b) => b - a);
}

/** The days off that every part of the country has by law this year. */
export function nationalHolidayCount(country: CountryCode, year: number): number {
  return getJurisdiction(country)
    .holidays(year)
    .filter((day) => day.scope === 'national' && day.kind === 'public-holiday').length;
}

/** The seven facts the country switch changes. */
export function countryFacts(
  country: CountryCode,
  t: Translate,
  locale: string,
  today: Date,
): Fact[] {
  const jurisdiction = getJurisdiction(country);
  const day = isoDay(today);
  const year = today.getFullYear();
  const exemption = inForce(jurisdiction.vat.smallBusinessExemption, day)[0]?.value;
  // Isolated, so an amount such as "SEK 120,000" keeps its order inside Arabic text.
  const amount = (minor: number) => isolate(formatMoney(country, minor, locale, 0));
  const exemptionText =
    exemption === undefined
      ? '–'
      : country === 'SE'
        ? t('fact.exemptionSE', { amount: amount(exemption.currentYearLimit) })
        : t('fact.exemptionDE', {
            last: amount(exemption.previousYearLimit),
            this: amount(exemption.currentYearLimit),
          });
  return [
    {
      label: t('fact.vat'),
      value: vatRates(country, day)
        .map((basisPoints) => formatPercent(basisPoints, locale))
        .join(' · '),
    },
    { label: t('fact.currency'), value: jurisdiction.currency.code },
    { label: t('fact.exemption'), value: exemptionText },
    {
      label: t('fact.fields'),
      value: String(jurisdiction.invoiceRules.fieldsFor(invoiceSituation(country)).length),
    },
    {
      label: t('fact.holidays', { year }),
      value: t('fact.holidaysValue', { n: nationalHolidayCount(country, year) }),
    },
    {
      label: t('fact.leave'),
      value: t('fact.leaveValue', { n: jurisdiction.leave.minimumDays(5) }),
    },
    {
      label: t('fact.books'),
      value: t('fact.booksValue', { n: jurisdiction.retention.years.books }),
    },
  ];
}

/** The leave line in the staff copy: the legal minimum on a five-day week. */
export function minimumLine(country: CountryCode, t: Translate): string {
  return t('staff.minimum', {
    place: t(`place.${country}`),
    days: getJurisdiction(country).leave.minimumDays(5),
  });
}
