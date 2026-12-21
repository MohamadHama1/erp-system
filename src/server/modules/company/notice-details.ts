// What the staff privacy notice shows about the company (SPEC-privacy §8.2, T29): its address, its
// privacy contact and its federal state. Nothing encrypted is read: the notice never shows an ID
// number, since a sole trader's org. number is their personnummer.
import { companyProfiles } from '../../db/schema/index.ts';
import type { CompanyScope } from '../identity/scope.ts';
import type { GermanState } from '../../../shared/jurisdiction/types.ts';

export interface NoticeDetails {
  /** One line each: the street, its second line, then the postcode and city. Empty if not given. */
  readonly address: readonly string[];
  readonly privacyContact: string | null;
  readonly state: GermanState | null;
}

/** The scope's company's details, or empty ones before its settings page is first saved. */
export async function readNoticeDetails(scope: CompanyScope): Promise<NoticeDetails> {
  const [row] = await scope
    .select({
      street: companyProfiles.street,
      street2: companyProfiles.street2,
      postalCode: companyProfiles.postalCode,
      city: companyProfiles.city,
      privacyContact: companyProfiles.privacyContact,
      state: companyProfiles.state,
    })
    .from(companyProfiles);
  if (row === undefined) return { address: [], privacyContact: null, state: null };
  const place = [row.postalCode, row.city].filter((part) => part !== null).join(' ');
  return {
    address: [row.street, row.street2, place].filter(
      (line): line is string => line !== null && line !== '',
    ),
    privacyContact: row.privacyContact,
    state: row.state,
  };
}
