// The staff privacy notice's words in one language (SPEC-privacy §8.2, T29). The notice is in the
// company's country's language and English, whatever language the app is in, so its words live
// here rather than in the app's translations. Every section a module names has words in each
// language: the type asks for them, and notice-text.test.ts checks none is left untranslated.
import type { CountryCode } from '../../../../shared/jurisdiction/types.ts';
import type { NoticeLanguage, NoticeSectionId } from '../../../../shared/privacy/notice.ts';

export interface NoticeSectionText {
  readonly title: string;
  /** What the app keeps about the person. */
  readonly what: string;
  readonly why: string;
  readonly basis: string;
  readonly kept: string;
}

/** A section's words, or each country's where the law differs. */
export type NoticePart = NoticeSectionText | Readonly<Record<CountryCode, NoticeSectionText>>;

export interface NoticeText {
  readonly language: NoticeLanguage;
  /** The language's own name, for the switch. */
  readonly name: string;
  readonly title: string;
  readonly intro: (company: string) => string;
  readonly controller: {
    readonly title: string;
    readonly text: (company: string) => string;
    /** Before the privacy contact's address. */
    readonly contact: string;
    readonly noContact: string;
  };
  readonly sections: {
    readonly title: string;
    readonly intro: string;
    readonly why: string;
    readonly basis: string;
    readonly kept: string;
    readonly parts: Readonly<Record<NoticeSectionId, NoticePart>>;
  };
  readonly processor: {
    readonly title: string;
    readonly text: (company: string) => string;
    /** The link to ERP System's own privacy page. */
    readonly link: string;
  };
  readonly rights: {
    readonly title: string;
    readonly text: string;
    readonly how: string;
  };
  readonly complaint: {
    readonly title: string;
    /** Before the authority's name and address. */
    readonly text: string;
    /** A German company without its federal state: the list of authorities instead. */
    readonly noAuthority: string;
    readonly list: string;
  };
}

/** The words for a section, for the company's country. */
export function partFor(part: NoticePart, country: CountryCode): NoticeSectionText {
  return 'title' in part ? part : part[country];
}
