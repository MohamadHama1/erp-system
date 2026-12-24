// The last look before an invoice is issued (SPEC-sales §5, §10, §16, §17, T43), at
// /c/<workspace>/invoices/<id>/issue: who pays what, by when and to which account, what the law makes
// somebody say yes to, and the document itself.
// - With something missing there's nothing to issue: the page lists it, with the way to where it's
//   filled in.
// - The server gets the version, the fingerprint and the confirmation of what was on this page. If one
//   is no longer right, nothing is issued, and the page shows how it is now (INP-4).
// - Issuing can't be undone, so the page says so next to the button. There's no second question.
import { FileCheck2, Globe, Info, TriangleAlert, type LucideIcon } from 'lucide-react';
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { countryName } from '../../../shared/customers/address.ts';
import type { EInvoiceNotice } from '../../../shared/jurisdiction/types.ts';
import { formatMoney } from '../../../shared/sales/amounts.ts';
import { bankText } from '../../../shared/sales/document-text.ts';
import type { Invoice, InvoiceIssue, InvoiceReview } from '../../../shared/sales/invoice.ts';
import { CheckField } from '../../components/ui/fields.tsx';
import { Blocked, NotLoaded, useLoaded } from '../../components/useLoaded.tsx';
import { ApiError, api } from '../../lib/api.ts';
import { formatDay } from '../../lib/dates.ts';
import { usePreferences } from '../../lib/PreferencesProvider.tsx';
import { useSession } from '../identity/session.tsx';
import { BackLink, Missing, PageMessage } from './DocumentParts.tsx';
import { Money } from './Money.tsx';
import { documentHref, type DocumentState } from './paths.ts';
import { InvoiceDocument } from './SaleDocument.tsx';

type Problem = 'failed' | 'meanwhile' | 'notReady' | 'confirmFirst';

/** What the server answers when the page is behind. */
const behind: Partial<Record<string, Problem>> = {
  CHANGED_MEANWHILE: 'meanwhile',
  CONFIRMATION_NEEDED: 'meanwhile',
  NOT_READY: 'notReady',
};

const isIssued = (error: unknown) => error instanceof ApiError && error.code === 'ALREADY_ISSUED';

/** Kept in one piece inside a sentence that runs from right to left. */
const apart = (text: string) => `\u2066${text}\u2069`;

export default function InvoiceReviewPage() {
  const { t } = useTranslation();
  const { workspace = '', id = '' } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const { list } = (location.state ?? {}) as DocumentState;
  const opened: DocumentState = list === undefined ? {} : { list };
  const path = `/api/c/${encodeURIComponent(workspace)}/invoices/${encodeURIComponent(id)}`;

  const read = useCallback(
    (): Promise<InvoiceReview | 'issued'> =>
      api.get<InvoiceReview>(`${path}/review`).catch((error: unknown) => {
        if (isIssued(error)) return 'issued';
        throw error;
      }),
    [path],
  );
  const { load, data: review, set, gone, retry, sessionEnded } = useLoaded(read);

  const [problem, setProblem] = useState<Problem | undefined>();
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const messageBox = useRef<HTMLParagraphElement>(null);
  const tickId = useId();

  const heading = t('invoices.issue.title');
  useEffect(() => {
    document.title = `${heading} · ${t('platform.app.name')}`;
  }, [heading, t]);

  useEffect(() => {
    if (problem !== undefined && problem !== 'confirmFirst') messageBox.current?.focus();
  }, [problem]);

  const href = documentHref('invoices', workspace, id);
  const back = (
    <BackLink to={href} state={opened}>
      {t('invoices.issue.back')}
    </BackLink>
  );
  if (review === undefined || load !== 'ready') {
    return <NotLoaded load={load} retry={retry} back={back} of="invoices" />;
  }
  if (review === 'issued') {
    return (
      <Blocked title={t('invoices.issue.isLockedTitle')} text={t('invoices.form.isLocked')}>
        <Link to={href} state={opened} className="button-secondary">
          {t('invoices.form.open')}
        </Link>
      </Blocked>
    );
  }
  const { invoice, printed, confirm } = review;
  const { missing, unprintable, totals } = invoice;
  // An invoice without a total is one with something missing, so this is never sent without one.
  const isReady =
    missing.invoice.length + missing.company.length + unprintable.length === 0 && totals !== null;

  async function refused(error: unknown): Promise<void> {
    if (error instanceof ApiError && error.status === 401) return sessionEnded();
    if (error instanceof ApiError && error.status === 404) return gone();
    if (isIssued(error)) return set('issued');
    const code = error instanceof ApiError ? error.code : undefined;
    const shown = code === undefined ? undefined : behind[code];
    if (shown !== undefined) {
      try {
        set(await read());
        // It's another question now, or about another invoice.
        setConfirmed(false);
        return setProblem(shown);
      } catch {
        // It can't be shown either, so issuing has simply failed.
      }
    }
    setProblem('failed');
  }

  async function issue(): Promise<void> {
    if (busy) return;
    setProblem(undefined);
    if (confirm !== null && !confirmed) {
      setProblem('confirmFirst');
      document.getElementById(tickId)?.focus();
      return;
    }
    setBusy(true);
    try {
      const body: InvoiceIssue = { updatedAt: invoice.updatedAt, printed, confirmed: confirm };
      await api.post<Invoice>(`${path}/issue`, body);
      void navigate(href, {
        replace: true,
        state: { ...opened, done: 'issued' } satisfies DocumentState,
      });
    } catch (error) {
      await refused(error);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="members-page customer-page">
      <div className="customer-who">
        {back}
        <h2 className="members-title customer-title">{heading}</h2>
      </div>

      {problem !== undefined && problem !== 'confirmFirst' && (
        <PageMessage tone="alert" boxRef={messageBox}>
          {
            {
              failed: t('invoices.issue.failed'),
              meanwhile: t('invoices.issue.meanwhile'),
              notReady: t('invoices.issue.notReady'),
            }[problem]
          }
        </PageMessage>
      )}

      <Missing
        of="invoices"
        workspace={workspace}
        id={id}
        gaps={missing.invoice}
        rateChangesOn={invoice.rateChangesOn}
        company={missing.company}
        unprintable={unprintable}
        customerId={invoice.customer?.id ?? null}
        opened={opened}
      />

      {isReady && (
        <>
          <Summary review={review} total={totals.total} />
          <Notices
            review={review}
            tick={{
              id: tickId,
              checked: confirmed,
              error: problem === 'confirmFirst' ? t('invoices.issue.confirmFirst') : undefined,
              onChange: (checked) => {
                setConfirmed(checked);
                setProblem(undefined);
              },
            }}
          />
          <section className="card members-card" aria-label={t('invoices.issue.issue')}>
            <p>{t('invoices.issue.final')}</p>
            <div className="button-row invoice-issue">
              <button
                type="button"
                className="button-primary"
                aria-busy={busy}
                onClick={() => void issue()}
              >
                <FileCheck2 className="button-icon" aria-hidden="true" />
                {busy ? t('invoices.issue.issuing') : t('invoices.issue.issue')}
              </button>
              <Link to={href} state={opened} className="button-secondary">
                {t('sales.detail.notYet')}
              </Link>
            </div>
          </section>
          <Preview invoice={invoice} />
        </>
      )}
    </div>
  );
}

/** What's worth a second look: who pays how much, by when, and to which account. */
function Summary({ review, total }: { review: InvoiceReview; total: number }) {
  const { t } = useTranslation();
  const { language } = usePreferences();
  const { session } = useSession();
  const id = useId();
  const { invoice, today, dueOn } = review;
  const { paymentTermsDays: days } = invoice;
  const day = (date: string) => formatDay(date, language);
  const inDays = new Intl.NumberFormat(language, {
    style: 'unit',
    unit: 'day',
    unitDisplay: 'long',
  });
  const facts: [term: string, value: ReactNode][] = [
    [t('invoices.issue.customer'), <bdi key="customer">{invoice.buyer?.name}</bdi>],
    [
      t('invoices.issue.total'),
      <span key="total" className="invoice-total">
        <Money>{formatMoney(total, session.workspace.country, language)}</Money>
      </span>,
    ],
    [t('invoices.issue.issuedOn'), t('invoices.issue.today', { date: day(today) })],
    [
      t('invoices.issue.dueOn'),
      days === 0
        ? t('invoices.issue.dueNow', { date: day(dueOn) })
        : t('invoices.issue.dueIn', { date: day(dueOn), days: inDays.format(days) }),
    ],
    [
      t('invoices.issue.payTo'),
      <span key="accounts" className="invoice-accounts">
        {bankText(invoice.seller.bank).map(([name, account]) => (
          <bdi key={name} dir="ltr">
            {name} {account}
          </bdi>
        ))}
        <span className="field-hint">{t('invoices.issue.payToHint')}</span>
      </span>,
    ],
  ];
  return (
    <section className="card members-card" aria-labelledby={id}>
      <h3 id={id} className="members-card-title">
        {t('invoices.issue.summary')}
      </h3>
      <dl className="invoice-summary">
        {facts.map(([term, value]) => (
          <div key={term}>
            <dt>{term}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

interface Tick {
  id: string;
  checked: boolean;
  error: string | undefined;
  onChange: (checked: boolean) => void;
}

/** What the law makes this invoice's sender think about, and say yes to where they have to. */
function Notices({ review, tick }: { review: InvoiceReview; tick: Tick }) {
  const { t } = useTranslation();
  const { language } = usePreferences();
  const { session } = useSession();
  const { country } = session.workspace;
  const { invoice, confirm, eInvoice, overLimit } = review;
  const { smallBusinessExempt, buyer } = invoice;
  const money = (minor: number) => apart(formatMoney(minor, country, language));

  function eInvoiceText({
    pdf,
    allowedUntil,
    smallSellersUntil,
    turnoverLimit,
  }: EInvoiceNotice): string {
    const facts = {
      until: formatDay(allowedUntil, language),
      smallUntil: formatDay(smallSellersUntil, language),
      limit: money(turnoverLimit),
    };
    return {
      allowed: t('invoices.issue.eInvoiceAllowed', facts),
      'small-sellers': t('invoices.issue.eInvoiceSmall', facts),
      'no-longer': t('invoices.issue.eInvoiceOver'),
    }[pdf];
  }

  return (
    <>
      {overLimit !== null && (
        <Notice icon={TriangleAlert} title={t('invoices.issue.limitTitle')}>
          <p>
            {t('invoices.issue.limit', {
              invoiced: money(overLimit.invoiced),
              limit: money(overLimit.limit),
            })}
          </p>
        </Notice>
      )}
      {confirm === 'foreign-vat' && buyer !== null && (
        <Notice icon={Globe} title={t('invoices.issue.abroadTitle')}>
          <p>
            {t(smallBusinessExempt ? 'invoices.issue.abroadExempt' : 'invoices.issue.abroad', {
              customer: `\u2068${buyer.name}\u2069`,
              country: countryName(buyer.country, language),
            })}
          </p>
          <CheckField
            {...tick}
            label={
              smallBusinessExempt
                ? t('invoices.issue.abroadExemptConfirm')
                : t('invoices.issue.abroadConfirm', { country: countryName(country, language) })
            }
            hint={t('invoices.issue.confirmHint')}
          />
        </Notice>
      )}
      {eInvoice !== null && (
        <Notice icon={Info} title={t('invoices.issue.eInvoiceTitle')}>
          <p>{eInvoiceText(eInvoice)}</p>
          {confirm === 'e-invoice' && (
            <CheckField
              {...tick}
              label={t('invoices.issue.eInvoiceConfirm')}
              hint={t('invoices.issue.confirmHint')}
            />
          )}
        </Notice>
      )}
      <p className="members-intro">{t('invoices.issue.authority')}</p>
    </>
  );
}

function Notice({
  icon: Icon,
  title,
  children,
}: {
  icon: LucideIcon;
  title: string;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section className="card members-card invoice-notice" aria-labelledby={id}>
      <h3 id={id} className="members-card-title">
        <Icon className="invoice-notice-icon" aria-hidden="true" />
        {title}
      </h3>
      {children}
    </section>
  );
}

function Preview({ invoice }: { invoice: Invoice }) {
  const { t } = useTranslation();
  const { session } = useSession();
  const id = useId();
  return (
    <section className="invoice-preview" aria-labelledby={id}>
      <h3 id={id} className="members-card-title">
        {t('invoices.issue.preview')}
      </h3>
      <InvoiceDocument invoice={invoice} country={session.workspace.country} />
    </section>
  );
}
