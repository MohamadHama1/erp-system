// The day it is at a company, by its own clock (SPEC-staff §5, SPEC-tasks §4): a leave or a due date
// is over there at midnight, wherever the server or the reader is.
import { dayIn } from '../../../shared/days.ts';
import { getJurisdiction } from '../../../shared/jurisdiction/index.ts';
import type { CountryCode, IsoDate } from '../../../shared/jurisdiction/types.ts';

export const todayAt = (country: CountryCode, now: Date): IsoDate =>
  dayIn(getJurisdiction(country).timeZone, now);
