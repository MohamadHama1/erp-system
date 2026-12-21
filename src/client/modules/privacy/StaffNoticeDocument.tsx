// The staff privacy notice itself (SPEC-privacy §8.2, T29): the facts the server sends, in the
// country's language or English, with a switch between them. Both the account menu's page and the
// invitation page show it. Its links open in a new tab, so someone reading it from an invitation
// doesn't lose the invitation, whose link is no longer in the address bar.
import { useState, type Ref } from 'react';
import { useTranslation } from 'react-i18next';
import {
  firstNoticeLanguage,
  type NoticeLanguage,
  type StaffNotice,
} from '../../../shared/privacy/notice.ts';
import { usePreferences } from '../../lib/PreferencesProvider.tsx';
import de from './notice-text/de.ts';
import en from './notice-text/en.ts';
import sv from './notice-text/sv.ts';
import { partFor, type NoticeText } from './notice-text/types.ts';
import { mailtoOf } from './paths.ts';

const texts: Record<NoticeLanguage, NoticeText> = { en, sv, de };

export default function StaffNoticeDocument({
  notice,
  titleId,
  titleRef,
}: {
  notice: StaffNotice;
  titleId: string;
  /** The heading, to take focus when the notice replaces something else. */
  titleRef?: Ref<HTMLHeadingElement>;
}) {
  const { t } = useTranslation();
  const { language, direction } = usePreferences();
  const [chosen, setChosen] = useState<NoticeLanguage | undefined>();
  const shown = chosen ?? firstNoticeLanguage(language, notice.languages);
  const text = texts[shown];
  const company = notice.company.name;
  const { authority } = notice;
  const { privacyContact } = notice.company;

  // In the app's language, inside a notice in another one.
  const newTab = (
    <span className="visually-hidden" lang={language}>
      {` ${t('privacy.notice.newTab')}`}
    </span>
  );
  const outside = (href: string, label: string) => (
    <a href={href} className="text-link" target="_blank" rel="noopener noreferrer">
      {label}
      {newTab}
    </a>
  );

  return (
    <article className="card notice" lang={shown} dir="ltr" aria-labelledby={titleId}>
      <header className="notice-header">
        <h1 id={titleId} ref={titleRef} tabIndex={-1} className="auth-title">
          {text.title}
        </h1>
        <p className="notice-company">{company}</p>
        <div
          className="notice-languages"
          role="group"
          aria-label={t('privacy.notice.languages')}
          lang={language}
          dir={direction}
        >
          {notice.languages.map((code) => (
            <button
              key={code}
              type="button"
              lang={code}
              className="notice-language"
              aria-pressed={code === shown}
              onClick={() => setChosen(code)}
            >
              {texts[code].name}
            </button>
          ))}
        </div>
      </header>

      <p className="notice-lede">{text.intro(company)}</p>

      <h2 className="notice-heading">{text.controller.title}</h2>
      <p>{text.controller.text(company)}</p>
      <address className="notice-address">
        {/* Keyed by position: two lines can read the same. */}
        {[company, ...notice.company.address].map((line, index) => (
          <span key={index}>{line}</span>
        ))}
      </address>
      {privacyContact === null ? (
        <p>{text.controller.noContact}</p>
      ) : (
        <p>
          {text.controller.contact}{' '}
          <a href={mailtoOf(privacyContact)} className="text-link notice-email">
            {privacyContact}
          </a>
        </p>
      )}

      <h2 className="notice-heading">{text.sections.title}</h2>
      <p>{text.sections.intro}</p>
      {notice.sections.map((id) => {
        const part = partFor(text.sections.parts[id], notice.country);
        return (
          <section key={id} className="notice-part" aria-labelledby={`${titleId}-${id}`}>
            <h3 id={`${titleId}-${id}`} className="notice-part-title">
              {part.title}
            </h3>
            <p>{part.what}</p>
            <dl className="notice-facts">
              <div>
                <dt>{text.sections.why}</dt>
                <dd>{part.why}</dd>
              </div>
              <div>
                <dt>{text.sections.basis}</dt>
                <dd>{part.basis}</dd>
              </div>
              <div>
                <dt>{text.sections.kept}</dt>
                <dd>{part.kept}</dd>
              </div>
            </dl>
          </section>
        );
      })}

      <h2 className="notice-heading">{text.processor.title}</h2>
      <p>{text.processor.text(company)}</p>
      <p>{outside(`/legal/privacy?lang=${shown}`, text.processor.link)}</p>

      <h2 className="notice-heading">{text.rights.title}</h2>
      <p>{text.rights.text}</p>
      <p>{text.rights.how}</p>

      <h2 className="notice-heading">{text.complaint.title}</h2>
      {authority === null ? (
        <>
          <p>{text.complaint.noAuthority}</p>
          <p>{outside(notice.authorityList, text.complaint.list)}</p>
        </>
      ) : (
        <>
          <p>{text.complaint.text}</p>
          <address className="notice-address">
            {[authority.name, ...authority.address].map((line, index) => (
              <span key={index}>{line}</span>
            ))}
            <span>{outside(authority.url, new URL(authority.url).host)}</span>
          </address>
        </>
      )}
    </article>
  );
}
