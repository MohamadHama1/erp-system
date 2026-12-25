import { expect, it } from 'vitest';
import { newAppointmentHref } from './paths.ts';

it('opens the form with what is known already: codes, days and times, never a name', () => {
  expect(newAppointmentHref('nordvik')).toBe('/c/nordvik/calendar/new');
  expect(newAppointmentHref('nordvik', '2027-01-12')).toBe(
    '/c/nordvik/calendar/new?day=2027-01-12',
  );
  expect(newAppointmentHref('nordvik', '2027-01-12', '09:30', 'p-kim')).toBe(
    '/c/nordvik/calendar/new?day=2027-01-12&time=09%3A30&person=p-kim',
  );
});
