// Public holidays (SPEC-jurisdiction §6). The expected dates come from published sources, not from
// the code: Easter from the PTB's table, and every other day from the date rule in the law
// (Lag 1989:253, Semesterlag 3 a §, and each German state's holiday law), worked out by hand.
import { describe, expect, it } from 'vitest';
import { easterSunday, germanHolidays, swedishHolidays } from './holidays.ts';
import type { GermanState, Holiday, HolidayId } from './types.ts';

// Physikalisch-Technische Bundesanstalt, "Wann ist Ostern?", Osterfesttabelle 1980–2031, as printed.
const ptbTable =
  '1980:06.04. 1981:19.04. 1982:11.04. 1983:03.04. 1984:22.04. 1985:07.04. 1986:30.03. ' +
  '1987:19.04. 1988:03.04. 1989:26.03. 1990:15.04. 1991:31.03. 1992:19.04. 1993:11.04. ' +
  '1994:03.04. 1995:16.04. 1996:07.04. 1997:30.03. 1998:12.04. 1999:04.04. 2000:23.04. ' +
  '2001:15.04. 2002:31.03. 2003:20.04. 2004:11.04. 2005:27.03. 2006:16.04. 2007:08.04. ' +
  '2008:23.03. 2009:12.04. 2010:04.04. 2011:24.04. 2012:08.04. 2013:31.03. 2014:20.04. ' +
  '2015:05.04. 2016:27.03. 2017:16.04. 2018:01.04. 2019:21.04. 2020:12.04. 2021:04.04. ' +
  '2022:17.04. 2023:09.04. 2024:31.03. 2025:20.04. 2026:05.04. 2027:28.03. 2028:16.04. ' +
  '2029:01.04. 2030:21.04. 2031:13.04.';
const ptbEaster = ptbTable.split(' ').map((entry) => {
  const [year, day, month] = entry.split(/[:.]/);
  return [Number(year), `${year}-${month}-${day}`] as const;
});

const years = [2025, 2026, 2027, 2028, 2029, 2030] as const;
type Year = (typeof years)[number];

const pairs = (holidays: Holiday[]) => holidays.map((holiday) => [holiday.date, holiday.id]);
const byDate = (list: [string, HolidayId][]) => list.sort(([a], [b]) => a.localeCompare(b));

describe('easterSunday', () => {
  it('matches the PTB table for every year from 1980 to 2031', () => {
    expect(ptbEaster).toHaveLength(52);
    for (const [year, date] of ptbEaster) expect(easterSunday(year)).toBe(date);
  });

  it.each([1582, 10_000, 2025.5])('refuses the year %d', (year) => {
    expect(() => easterSunday(year)).toThrow(RangeError);
  });
});

describe('swedishHolidays', () => {
  // Långfredagen, påskdagen, annandag påsk, Kristi himmelsfärdsdag, pingstdagen, midsommarafton,
  // midsommardagen, alla helgons dag.
  const movable: Record<Year, string[]> = {
    2025: ['04-18', '04-20', '04-21', '05-29', '06-08', '06-20', '06-21', '11-01'],
    2026: ['04-03', '04-05', '04-06', '05-14', '05-24', '06-19', '06-20', '10-31'],
    2027: ['03-26', '03-28', '03-29', '05-06', '05-16', '06-25', '06-26', '11-06'],
    2028: ['04-14', '04-16', '04-17', '05-25', '06-04', '06-23', '06-24', '11-04'],
    2029: ['03-30', '04-01', '04-02', '05-10', '05-20', '06-22', '06-23', '11-03'],
    2030: ['04-19', '04-21', '04-22', '05-30', '06-09', '06-21', '06-22', '11-02'],
  };

  function expected(year: Year) {
    const [goodFriday, easter, easterMonday, ascension, whitSunday, eve, midsummer, allSaints] =
      movable[year];
    const list: [string, HolidayId][] = [
      ['01-01', 'new-years-day'],
      ['01-06', 'epiphany'],
      [goodFriday!, 'good-friday'],
      [easter!, 'easter-sunday'],
      [easterMonday!, 'easter-monday'],
      ['05-01', 'may-day'],
      [ascension!, 'ascension-day'],
      [whitSunday!, 'whit-sunday'],
      ['06-06', 'national-day'],
      [eve!, 'midsummer-eve'],
      [midsummer!, 'midsummer-day'],
      [allSaints!, 'all-saints-day'],
      ['12-24', 'christmas-eve'],
      ['12-25', 'christmas-day'],
      ['12-26', 'boxing-day'],
      ['12-31', 'new-years-eve'],
    ];
    return byDate(list.map(([date, id]) => [`${year}-${date}`, id]));
  }

  it.each(years)('gives the 13 public holidays and the 3 de-facto days of %i', (year) => {
    expect(pairs(swedishHolidays(year))).toEqual(expected(year));
  });

  it('can leave out the de-facto days', () => {
    const ids = swedishHolidays(2026, { deFactoDaysOff: false }).map((holiday) => holiday.id);
    expect(ids).toHaveLength(13);
    expect(ids).not.toContain('midsummer-eve');
    expect(ids).not.toContain('christmas-eve');
    expect(ids).not.toContain('new-years-eve');
  });

  it('marks the de-facto days, and cites the law for every day', () => {
    const holidays = swedishHolidays(2026);
    const eve = holidays.find((holiday) => holiday.id === 'midsummer-eve');
    expect(eve).toMatchObject({ name: 'Midsommarafton', kind: 'de-facto', scope: 'national' });
    expect(eve?.source.title).toContain('Semesterlag');
    const midsummer = holidays.find((holiday) => holiday.id === 'midsummer-day');
    expect(midsummer).toMatchObject({ name: 'Midsommardagen', kind: 'public-holiday' });
    expect(midsummer?.source.title).toContain('1989:253');
  });

  it('keeps both days when two fall on the same date', () => {
    // Kristi himmelsfärdsdag is 1 May when Easter is 23 March.
    const year = firstYearWhere((y) => easterSunday(y).endsWith('-03-23'));
    const onFirstMay = swedishHolidays(year).filter((holiday) => holiday.date === `${year}-05-01`);
    expect(onFirstMay.map((holiday) => holiday.id)).toEqual(['may-day', 'ascension-day']);
  });
});

describe('germanHolidays', () => {
  // Karfreitag, Ostersonntag, Ostermontag, Christi Himmelfahrt, Pfingstsonntag, Pfingstmontag,
  // Fronleichnam, Buß- und Bettag.
  const movable: Record<Year, string[]> = {
    2025: ['04-18', '04-20', '04-21', '05-29', '06-08', '06-09', '06-19', '11-19'],
    2026: ['04-03', '04-05', '04-06', '05-14', '05-24', '05-25', '06-04', '11-18'],
    2027: ['03-26', '03-28', '03-29', '05-06', '05-16', '05-17', '05-27', '11-17'],
    2028: ['04-14', '04-16', '04-17', '05-25', '06-04', '06-05', '06-15', '11-22'],
    2029: ['03-30', '04-01', '04-02', '05-10', '05-20', '05-21', '05-31', '11-21'],
    2030: ['04-19', '04-21', '04-22', '05-30', '06-09', '06-10', '06-20', '11-20'],
  };
  const movableIds: HolidayId[] = [
    'good-friday',
    'easter-sunday',
    'easter-monday',
    'ascension-day',
    'whit-sunday',
    'whit-monday',
    'corpus-christi',
    'day-of-repentance',
  ];
  const fixedDates: Partial<Record<HolidayId, string>> = {
    'new-years-day': '01-01',
    epiphany: '01-06',
    'womens-day': '03-08',
    'may-day': '05-01',
    'peace-festival': '08-08',
    'assumption-day': '08-15',
    'world-childrens-day': '09-20',
    'german-unity-day': '10-03',
    'reformation-day': '10-31',
    'all-saints-day': '11-01',
    'christmas-day': '12-25',
    'boxing-day': '12-26',
  };
  function dateOf(year: Year, id: HolidayId): string {
    const index = movableIds.indexOf(id);
    return `${year}-${index >= 0 ? movable[year][index] : fixedDates[id]}`;
  }

  // The nine days in every state's law (BMI: Nationale Feiertage).
  const nationwide: HolidayId[] = [
    'new-years-day',
    'good-friday',
    'easter-monday',
    'may-day',
    'ascension-day',
    'whit-monday',
    'german-unity-day',
    'christmas-day',
    'boxing-day',
  ];
  // Each state's extra days, as its holiday law lists them (checked 2026-11-29).
  const extraDays: Record<GermanState, HolidayId[]> = {
    BW: ['epiphany', 'corpus-christi', 'all-saints-day'],
    BY: ['epiphany', 'corpus-christi', 'all-saints-day'],
    BE: ['womens-day'],
    BB: ['easter-sunday', 'whit-sunday', 'reformation-day'],
    HB: ['reformation-day'],
    HH: ['reformation-day'],
    HE: ['corpus-christi'],
    MV: ['womens-day', 'reformation-day'],
    NI: ['reformation-day'],
    NW: ['corpus-christi', 'all-saints-day'],
    RP: ['corpus-christi', 'all-saints-day'],
    SL: ['corpus-christi', 'assumption-day', 'all-saints-day'],
    SN: ['reformation-day', 'day-of-repentance'],
    ST: ['epiphany', 'reformation-day'],
    SH: ['reformation-day'],
    TH: ['world-childrens-day', 'reformation-day'],
  };
  const states = Object.keys(extraDays) as GermanState[];

  function expected(year: Year, state: GermanState) {
    const ids = [...nationwide, ...extraDays[state]];
    const list = ids.map((id): [string, HolidayId] => [dateOf(year, id), id]);
    // Berlin's one-off days (FeiertG BE § 1 and its 2024 amendment).
    if (state === 'BE' && year === 2025) list.push(['2025-05-08', 'liberation-day-2025']);
    if (state === 'BE' && year === 2028) list.push(['2028-06-17', 'uprising-anniversary-2028']);
    return byDate(list);
  }

  const everyCase = states.flatMap((state) => years.map((year) => [state, year] as const));

  it.each(everyCase)('%s in %i', (state, year) => {
    expect(pairs(germanHolidays(year, { state }))).toEqual(expected(year, state));
  });

  it('gives only the nine days every state has when no state is set', () => {
    const holidays = germanHolidays(2026);
    expect(holidays.map((holiday) => holiday.id)).toEqual(nationwide);
    expect(holidays.every((holiday) => holiday.source.url.includes('bmi.bund.de'))).toBe(true);
  });

  it('cites the state law, and tells national days from state days', () => {
    const holidays = germanHolidays(2026, { state: 'BY' });
    expect(holidays.every((holiday) => holiday.source.url.includes('gesetze-bayern.de'))).toBe(
      true,
    );
    expect(holidays.find((holiday) => holiday.id === 'may-day')?.scope).toBe('national');
    expect(holidays.find((holiday) => holiday.id === 'corpus-christi')).toMatchObject({
      name: 'Fronleichnam',
      scope: 'state',
      kind: 'public-holiday',
    });
  });

  describe('days in only some towns (Open question 3)', () => {
    it('are off by default', () => {
      const ids = germanHolidays(2026, { state: 'BY' }).map((holiday) => holiday.id);
      expect(ids).not.toContain('assumption-day');
      expect(ids).not.toContain('peace-festival');
    });

    it('come back when the company switches them on, marked as town-only', () => {
      const holidays = germanHolidays(2026, {
        state: 'BY',
        municipalDays: ['assumption-day', 'peace-festival'],
      });
      expect(pairs(holidays.filter((holiday) => holiday.scope === 'some-municipalities'))).toEqual([
        ['2026-08-08', 'peace-festival'],
        ['2026-08-15', 'assumption-day'],
      ]);
    });

    it.each(['SN', 'TH'] as const)('include Fronleichnam in %s when switched on', (state) => {
      const switchedOn = germanHolidays(2026, { state, municipalDays: ['corpus-christi'] });
      expect(switchedOn.find((holiday) => holiday.id === 'corpus-christi')).toMatchObject({
        date: '2026-06-04',
        scope: 'some-municipalities',
      });
    });

    it('ignore a day that is not town-only in that state', () => {
      const plain = germanHolidays(2026, { state: 'BW' });
      expect(germanHolidays(2026, { state: 'BW', municipalDays: ['assumption-day'] })).toEqual(
        plain,
      );
    });
  });

  it('throws on a state that is not one of the 16', () => {
    // @ts-expect-error: 'XX' isn't a GermanState.
    expect(() => germanHolidays(2026, { state: 'XX' })).toThrow(RangeError);
    // @ts-expect-error: nor is a name that every object inherits.
    expect(() => germanHolidays(2026, { state: 'toString' })).toThrow(RangeError);
  });
});

describe('both countries', () => {
  it.each([2022, 10_000, 2026.5])('refuse the year %d', (year) => {
    expect(() => swedishHolidays(year)).toThrow(RangeError);
    expect(() => germanHolidays(year, { state: 'BE' })).toThrow(RangeError);
  });

  it('list the days in date order for any year', () => {
    for (const year of [2023, 2031, 2100, 2400, 9999]) {
      for (const holidays of [swedishHolidays(year), germanHolidays(year, { state: 'SN' })]) {
        const dates = holidays.map((holiday) => holiday.date);
        expect(dates).toEqual([...dates].sort());
        expect(dates.every((date) => date.startsWith(`${year}-`))).toBe(true);
      }
    }
  });
});

function firstYearWhere(test: (year: number) => boolean): number {
  for (let year = 2023; year <= 9999; year++) if (test(year)) return year;
  throw new Error('No such year');
}
