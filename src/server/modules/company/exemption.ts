// Whether a company has the small-business exemption, for modules that only need that from its page
// (SPEC-company §4, SPEC-finance §6). Until the page is filled in, it hasn't.
import { companyProfiles } from '../../db/schema/index.ts';
import type { CompanyScope } from '../identity/scope.ts';

export async function isVatExempt(scope: CompanyScope): Promise<boolean> {
  const [row] = await scope
    .select({ exempt: companyProfiles.smallBusinessExempt })
    .from(companyProfiles);
  return row?.exempt ?? false;
}
