// Who is looking at the calendar, and where their company is: its clock is the calendar's
// (SPEC-calendar §5, T47).
import type { CountryCode } from '../../../shared/jurisdiction/types.ts';
import type { Asker } from '../staff/reach.ts';

export interface Viewer extends Asker {
  readonly country: CountryCode;
}
