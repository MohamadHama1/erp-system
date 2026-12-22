// Where a rule in the law comes from, in its own language (SPEC-staff §5.3, §7), in a new tab, so a
// half-filled form stays open.
import { useTranslation } from 'react-i18next';
import type { Source } from '../../../shared/jurisdiction/types.ts';

/** "15 §" and "§ 9" never break over two lines. */
const sectionTogether = (title: string) =>
  title.replaceAll(' §', '\u00a0§').replaceAll('§ ', '§\u00a0');

export function LawLink({ source, lang }: { source: Source; lang: string }) {
  const { t } = useTranslation();
  return (
    <a className="customer-link" href={source.url} target="_blank" rel="noopener noreferrer">
      <bdi lang={lang}>{sectionTogether(source.title)}</bdi>
      <span className="visually-hidden"> {t('privacy.notice.newTab')}</span>
    </a>
  );
}
