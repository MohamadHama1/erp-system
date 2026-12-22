// The company's federal state, for what depends on its public holidays (SPEC-staff §7, T35).
import type { GermanState } from '../../../shared/jurisdiction/types.ts';
import { companyProfiles } from '../../db/schema/index.ts';
import type { CompanyScope } from '../identity/scope.ts';

/** Null until a German company says which state it's in, and always for a Swedish one. */
export async function readFederalState(scope: CompanyScope): Promise<GermanState | null> {
  const [row] = await scope.select({ state: companyProfiles.state }).from(companyProfiles);
  return row?.state ?? null;
}
