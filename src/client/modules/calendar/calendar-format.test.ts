import i18next from 'i18next';
import { describe, expect, it } from 'vitest';
import type { Conflict } from '../../../shared/calendar/appointment.ts';
import ar from '../../i18n/ar.json';
import en from '../../i18n/en.json';
import sv from '../../i18n/sv.json';
import {
  awayText,
  conflictText,
  dayText,
  daysText,
  lengthText,
  otherZone,
  partText,
  shortDay,
  whenText,
} from './calendar-format.ts';

const i18n = i18next.createInstance();
await i18n.init({
  lng: 'en',
  resources: { en: { translation: en }, sv: { translation: sv }, ar: { translation: ar } },
  interpolation: { escapeValue: false },
});
const t = { en: i18n.getFixedT('en'), sv: i18n.getFixedT('sv'), ar: i18n.getFixedT('ar') };
/** Without the marks that keep each part in its own direction. */
const plain = (text: string) => text.replace(/[\u2066-\u2069]/g, '');

const visit = { from: '2027-01-12T09:00', to: '2027-01-12T10:30' };
const night = { from: '2027-03-27T22:00', to: '2027-03-28T06:00' };

describe('what a day has of an appointment', () => {
  it('is its times, or how far it goes on that day', () => {
    expect(plain(partText({ kind: 'times' }, visit, t.en))).toBe('09:00–10:30');
    expect(plain(partText({ kind: 'from', time: '22:00' }, night, t.en))).toBe('From 22:00');
    expect(plain(partText({ kind: 'until', time: '06:00' }, night, t.sv))).toBe('Till 06:00');
    expect(partText({ kind: 'allDay' }, night, t.en)).toBe('All day');
  });
});

describe('the head of a narrow column', () => {
  it('is the weekday, short, and the day of the month', () => {
    expect(shortDay('2027-01-12', 'en')).toEqual({ weekday: 'Tue', date: '12' });
    expect(shortDay('2027-01-12', 'de')).toEqual({ weekday: 'Di', date: '12' });
  });
});

describe('when an appointment is', () => {
  it('is a day and its times, by the 24-hour clock in every language', () => {
    expect(plain(whenText(visit, 'en', t.en))).toBe('Tuesday, January 12, 2027, 09:00–10:30');
    expect(plain(whenText(visit, 'sv', t.sv))).toBe('tisdag 12 januari 2027, 09:00–10:30');
    // The times read from left to right inside the Arabic sentence.
    expect(whenText(visit, 'ar', t.ar)).toContain('\u206609:00–10:30\u2069');
  });

  it('names both days when it runs past midnight, but not for one until midnight', () => {
    expect(plain(whenText(night, 'en', t.en))).toBe(
      'Saturday, March 27, 2027, 22:00 – Sunday, March 28, 2027, 06:00',
    );
    expect(plain(whenText({ from: '2027-01-12T20:00', to: '2027-01-13T00:00' }, 'en', t.en))).toBe(
      'Tuesday, January 12, 2027, 20:00–00:00',
    );
  });

  it('says how long it really lasts', () => {
    expect(lengthText(5, 'en')).toBe('5 minutes');
    expect(lengthText(420, 'en')).toBe('7 hours');
    expect(lengthText(90, 'sv')).toBe('1 timme, 30 minuter');
    expect(lengthText(14 * 1440, 'en')).toBe('14 days');
  });

  it('writes a week and a day as the language does', () => {
    expect(dayText('2027-01-12', 'sv')).toBe('tisdag 12 januari');
    expect(daysText({ first: '2027-01-11', last: '2027-01-17' }, 'sv')).toBe('11–17 januari 2027');
  });
});

describe('who can’t be there', () => {
  const person = { id: 'k', name: 'Kim Lind' };
  const other = (from: string, to: string): Conflict => ({
    kind: 'appointment',
    person,
    appointment: { id: 'a', title: 'Trade fair', from, to },
  });

  it('gives the times of another appointment that day, and the days of one over several', () => {
    const say = (conflict: Conflict) => plain(conflictText(conflict, visit, 'en', t.en));
    expect(say(other('2027-01-12T10:00', '2027-01-12T11:00'))).toBe(
      'Kim Lind has Trade fair, 10:00–11:00',
    );
    expect(say(other('2027-01-11T08:00', '2027-01-13T17:00'))).toBe(
      'Kim Lind has Trade fair, Monday, January 11, 2027, 08:00 – Wednesday, January 13, 2027, 17:00',
    );
  });

  it('says that someone is absent and when, never why', () => {
    const away: Conflict = {
      kind: 'absent',
      person,
      firstDay: '2027-01-12',
      firstPart: 'morning',
      lastDay: '2027-01-12',
      lastPart: 'morning',
    };
    expect(plain(conflictText(away, visit, 'en', t.en))).toMatch(
      /^Kim Lind is absent on Jan 12, 2027/,
    );
    expect(
      plain(
        awayText(
          [
            { id: 'k', name: 'Kim Lind', part: 'morning' },
            { id: 'l', name: 'Layla Haddad', part: 'day' },
          ],
          'en',
          t.en,
        ),
      ),
    ).toBe('Kim Lind (morning) and Layla Haddad');
  });
});

describe('the time zone', () => {
  const zone = 'Europe/Stockholm';
  it('is only mentioned when this device’s clock shows another time then', () => {
    expect(otherZone(zone, '2027-01-12', 'en', 'Europe/Stockholm')).toBeUndefined();
    expect(otherZone(zone, '2027-01-12', 'en', 'Europe/Berlin')).toBeUndefined();
    expect(otherZone(zone, '2027-01-12', 'en', 'Europe/London')).toBe('Central European Time');
    // Lagos keeps the same time in winter and not in summer.
    expect(otherZone(zone, '2027-01-12', 'en', 'Africa/Lagos')).toBeUndefined();
    expect(otherZone(zone, '2027-07-12', 'en', 'Africa/Lagos')).toBe('Central European Time');
  });
});
