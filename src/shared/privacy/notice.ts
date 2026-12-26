// The staff privacy notice each company shows its members (SPEC-privacy §8.2, T29), shared by the
// browser and the server. The server sends the facts: the company's details, its authority and the
// sections its modules name. The text of each section lives in the browser, in the country's
// language and English, and a test checks every section has it.
import type { CountryCode } from '../jurisdiction/types.ts';

/**
 * Every part of the notice a module can name, in the order the notice shows them. A module that
 * stores something new about staff adds its section here, and its text in each language.
 */
export const noticeSectionIds = [
  'identity.account',
  'identity.security',
  'staff.profile',
  'staff.leave',
  'notifications.bell',
  'customers.notes',
  'tasks.work',
  'sales.documents',
  'calendar.appointments',
  'finance.expenses',
  'company.details',
] as const;
export type NoticeSectionId = (typeof noticeSectionIds)[number];

/** The notice's languages: the country's, and English for everyone else. */
export type NoticeLanguage = 'sv' | 'de' | 'en';

/** Who to complain to (GDPR Art. 77), from `jurisdiction`. */
export interface NoticeAuthority {
  readonly name: string;
  /** One line each: the street or postbox, then the postcode and city. */
  readonly address: readonly string[];
  readonly url: string;
}

export interface StaffNotice {
  readonly company: {
    readonly name: string;
    /** As the company's details give it, one line each; empty until it's filled in. */
    readonly address: readonly string[];
    readonly privacyContact: string | null;
  };
  readonly country: CountryCode;
  /** The country's language, then English. */
  readonly languages: readonly ['sv' | 'de', 'en'];
  /** Null for a German company that hasn't said which federal state it's in. */
  readonly authority: NoticeAuthority | null;
  /** The official list of the country's authorities, for when there's no authority above. */
  readonly authorityList: string;
  /** The sections the company's modules name, in the order above. */
  readonly sections: readonly NoticeSectionId[];
}

/**
 * The language the notice opens in: the reader's, when it's the country's, and English otherwise,
 * so an Arabic speaker at a Swedish company reads English first (§8.2).
 */
export function firstNoticeLanguage(
  readerLanguage: string,
  languages: StaffNotice['languages'],
): NoticeLanguage {
  return readerLanguage === languages[0] ? languages[0] : 'en';
}
