// The parts the pages of a quote and an invoice share (SPEC-sales §16, T42, T43): whom the document is
// for, and what's still missing or can't be printed, with the way to the page that fixes it.
import { useId, type ReactNode, type Ref } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import type { MissingField } from '../../../shared/company/ready.ts';
import { can } from '../../../shared/identity/permissions.ts';
import type { Unprintable } from '../../../shared/sales/printable.ts';
import { usePreferences } from '../../lib/PreferencesProvider.tsx';
import { fieldLabel } from '../company/labels.ts';
import { customerHref, editCustomerHref } from '../customers/paths.ts';
import { companySettingsHref } from '../identity/paths.ts';
import { useSession } from '../identity/session.tsx';
import { gapsByPage, gapText, unprintableText, type DocumentGap } from './gaps.ts';
import { editDocumentHref, type DocumentKind, type DocumentState } from './paths.ts';

/** Whom it's for, by the name they have now, or the one it was sent to if they were deleted. */
export function DocumentFor({
  document: { customer, buyer },
  workspace,
}: {
  document: { customer: { id: string; name: string } | null; buyer: { name: string } | null };
  workspace: string;
}) {
  const { t } = useTranslation();
  if (customer !== null) {
    return (
      <Link className="customer-link" to={customerHref(workspace, customer.id)}>
        <bdi>{customer.name}</bdi>
      </Link>
    );
  }
  return buyer === null ? (
    <span className="staff-empty">{t('sales.detail.noCustomer')}</span>
  ) : (
    <bdi>{buyer.name}</bdi>
  );
}

interface MissingProps {
  of: DocumentKind;
  workspace: string;
  id: string;
  gaps: readonly DocumentGap[];
  /** For an invoice whose period goes across the first day of another VAT rate. */
  rateChangesOn?: string | null;
  company: readonly MissingField[];
  /** The fields with characters its PDF can't show. */
  unprintable: readonly Unprintable[];
  customerId: string | null;
  opened: DocumentState;
  titleRef?: Ref<HTMLHeadingElement>;
}

/** What stops a draft from going out, by the page that fixes it. Nothing when it's ready. */
export function Missing({
  of,
  workspace,
  id,
  gaps,
  rateChangesOn,
  company,
  unprintable,
  customerId,
  opened,
  titleRef,
}: MissingProps) {
  const { t } = useTranslation();
  const { language } = usePreferences();
  const { session } = useSession();
  const titleId = useId();
  if (gaps.length + company.length + unprintable.length === 0) return null;
  const { country, name } = session.workspace;
  const { document: ofDocument, customer: ofCustomer } = gapsByPage(gaps);
  const listed = (some: readonly DocumentGap[]) =>
    some.map((gap) => gapText(t, gap, language, rateChangesOn));
  const cannotPrint = (on: Unprintable['on']) =>
    unprintable
      .filter((found) => found.on === on)
      .map((found) => unprintableText(t, found, { country, language }));
  const inDocument = cannotPrint('document');
  const inCustomer = cannotPrint('customer');
  const inCompany = cannotPrint('company');
  const mayManage = can(session.role, 'company:manage');
  return (
    <section className="card members-card" aria-labelledby={titleId}>
      <h3
        id={titleId}
        ref={titleRef}
        tabIndex={-1}
        className="members-card-title sale-missing-head"
      >
        {t(`${of}.detail.missingTitle`)}
      </h3>
      {ofDocument.length > 0 && (
        <MissingPart intro={t('sales.detail.missingIntro')} items={listed(ofDocument)}>
          <Link to={editDocumentHref(of, workspace, id)} state={opened} className="text-link">
            {t(`${of}.detail.missingDocument`)}
          </Link>
        </MissingPart>
      )}
      {ofCustomer.length > 0 && customerId !== null && (
        <MissingPart intro={t('sales.detail.missingFromCustomer')} items={listed(ofCustomer)}>
          <Link to={editCustomerHref(workspace, customerId)} className="text-link">
            {t('sales.detail.missingCustomer')}
          </Link>
        </MissingPart>
      )}
      {company.length > 0 && (
        <MissingPart
          intro={
            mayManage
              ? t('sales.detail.missingDetails')
              : t('sales.detail.missingOwner', { company: name })
          }
          items={company.map((field) => fieldLabel(t, country, field))}
        >
          {mayManage && (
            <Link to={companySettingsHref(workspace)} className="text-link">
              {t('sales.detail.missingCompany')}
            </Link>
          )}
        </MissingPart>
      )}
      {inDocument.length > 0 && (
        <MissingPart intro={t('sales.unprintable.inDocument')} items={inDocument}>
          <Link to={editDocumentHref(of, workspace, id)} state={opened} className="text-link">
            {t('sales.unprintable.editDocument')}
          </Link>
        </MissingPart>
      )}
      {inCustomer.length > 0 && customerId !== null && (
        <MissingPart intro={t('sales.unprintable.inCustomer')} items={inCustomer}>
          <Link to={editCustomerHref(workspace, customerId)} className="text-link">
            {t('sales.unprintable.editCustomer')}
          </Link>
        </MissingPart>
      )}
      {inCompany.length > 0 && (
        <MissingPart
          intro={
            mayManage
              ? t('sales.unprintable.inCompany')
              : t('sales.unprintable.inCompanyOwner', { company: name })
          }
          items={inCompany}
        >
          {mayManage && (
            <Link to={companySettingsHref(workspace)} className="text-link">
              {t('sales.unprintable.editCompany')}
            </Link>
          )}
        </MissingPart>
      )}
    </section>
  );
}

function MissingPart({
  intro,
  items,
  children,
}: {
  intro: string;
  items: readonly string[];
  children: ReactNode;
}) {
  return (
    <div className="sale-missing-part">
      <p className="members-card-intro">{intro}</p>
      <ul className="sale-missing-list">
        {items.map((item) => (
          <li key={item}>
            <bdi>{item}</bdi>
          </li>
        ))}
      </ul>
      {children}
    </div>
  );
}
