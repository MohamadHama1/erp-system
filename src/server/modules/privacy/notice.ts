// The staff privacy notice (SPEC-privacy §8.2, T29): the company's details, the authority its staff
// can complain to, and the sections its modules name. The text is the browser's; this is the facts.
import { getJurisdiction } from '../../../shared/jurisdiction/index.ts';
import type { CountryCode } from '../../../shared/jurisdiction/types.ts';
import {
  noticeSectionIds,
  type NoticeSectionId,
  type StaffNotice,
} from '../../../shared/privacy/notice.ts';
import type { NoticeDetails } from '../company/notice-details.ts';
import type { PersonalDataRegistry } from './registry.ts';

/** Every section the registered modules name, in the notice's order, each once. */
export function noticeSections(registry: PersonalDataRegistry): NoticeSectionId[] {
  const named = new Set(registry.forExport().flatMap((handler) => handler.noticeSections));
  return noticeSectionIds.filter((id) => named.has(id));
}

export function staffNotice(
  registry: PersonalDataRegistry,
  company: { readonly name: string; readonly country: CountryCode },
  details: NoticeDetails,
): StaffNotice {
  const { language, dataProtection } = getJurisdiction(company.country);
  const authority = dataProtection.authorityFor(details.state);
  return {
    company: {
      name: company.name,
      address: details.address,
      privacyContact: details.privacyContact,
    },
    country: company.country,
    languages: [language, 'en'],
    authority:
      authority === undefined
        ? null
        : { name: authority.name, address: authority.address, url: authority.url },
    authorityList: dataProtection.directory.url,
    sections: noticeSections(registry),
  };
}
