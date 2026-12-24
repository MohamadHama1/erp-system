// The parts the pages of a quote and an invoice share (SPEC-sales §16, T42, T43): their buttons, what
// they ask first, whom the document is for, and what's still missing or can't be printed, with the way
// to the page that fixes it.
import { ArrowLeft, type LucideIcon } from 'lucide-react';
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

export function BackLink({
  to,
  state,
  children,
}: {
  to: string;
  state?: unknown;
  children: string;
}) {
  return (
    <Link to={to} state={state} className="text-link privacy-back">
      <ArrowLeft className="button-icon" aria-hidden="true" />
      {children}
    </Link>
  );
}

interface ActionButtonProps {
  icon: LucideIcon;
  /** The next step: the page's one filled button. */
  main?: boolean;
  busy: boolean;
  buttonRef?: Ref<HTMLButtonElement>;
  onClick: () => void;
  children: string;
}

export function ActionButton({
  icon: Icon,
  main = false,
  busy,
  buttonRef,
  onClick,
  children,
}: ActionButtonProps) {
  return (
    <button
      ref={buttonRef}
      type="button"
      className={main ? 'button-primary' : 'button-secondary'}
      aria-busy={busy}
      onClick={onClick}
    >
      <Icon className="button-icon" aria-hidden="true" />
      {children}
    </button>
  );
}

/** What was done or went wrong, said once at the top of the page. It takes the focus. */
export function PageMessage({
  tone,
  boxRef,
  children,
}: {
  tone: 'notice' | 'alert';
  boxRef: Ref<HTMLParagraphElement>;
  children: string;
}) {
  return (
    <p
      ref={boxRef}
      tabIndex={-1}
      className={tone === 'alert' ? 'form-alert' : 'form-notice'}
      role={tone === 'alert' ? 'alert' : 'status'}
    >
      {children}
    </p>
  );
}

interface QuestionCardProps {
  title: string;
  titleRef: Ref<HTMLHeadingElement>;
  text: string;
  /** How it's answered. */
  children: ReactNode;
}

/** Something the page asks before it goes on. */
export function QuestionCard({ title, titleRef, text, children }: QuestionCardProps) {
  const id = useId();
  return (
    <section className="card members-card project-question" aria-labelledby={id}>
      <h3 id={id} ref={titleRef} tabIndex={-1} className="members-card-title">
        {title}
      </h3>
      <p className="members-card-intro">{text}</p>
      {children}
    </section>
  );
}

interface QuestionProps extends Omit<QuestionCardProps, 'children'> {
  /** The answer that does it. */
  yes: string;
  no: string;
  busy: boolean;
  /** It deletes something. */
  danger?: boolean;
  onYes: () => void;
  onNo: () => void;
}

/** What's asked before something that can't be undone. */
export function Question({
  title,
  titleRef,
  text,
  yes,
  no,
  busy,
  danger = false,
  onYes,
  onNo,
}: QuestionProps) {
  return (
    <QuestionCard title={title} titleRef={titleRef} text={text}>
      <div className="button-row">
        <button
          type="button"
          className={danger ? 'button-primary button-danger' : 'button-primary'}
          aria-busy={busy}
          onClick={onYes}
        >
          {yes}
        </button>
        <button type="button" className="button-secondary" onClick={onNo}>
          {no}
        </button>
      </div>
    </QuestionCard>
  );
}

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
