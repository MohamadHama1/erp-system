// What the company says about its place, for what depends on its public holidays (SPEC-staff §7,
// T35, T36).
import type { GermanState, HolidayId } from '../../../shared/jurisdiction/types.ts';
import { companyProfiles } from '../../db/schema/index.ts';
import type { CompanyScope } from '../identity/scope.ts';

export interface HolidaySettings {
  /** Null until a German company says which state it's in, and always for a Swedish one. */
  readonly state: GermanState | null;
  /** The town-only days it has switched on. */
  readonly municipalDays: readonly HolidayId[];
}

export async function readHolidaySettings(scope: CompanyScope): Promise<HolidaySettings> {
  const [row] = await scope
    .select({ state: companyProfiles.state, municipalDays: companyProfiles.municipalDays })
    .from(companyProfiles);
  return row ?? { state: null, municipalDays: [] };
}
