// One invoice (SPEC-sales §5, §6, §16, T43, T45), at /c/<workspace>/invoices/<id>: the document as it's
// printed, where it stands, and the next step as the main button.
// - A draft lists what's missing, with the way to the page that fixes it. It's issued on a page of
//   its own (InvoiceReviewPage), after a last look.
// - An issued one never changes. Its PDF is what the customer gets (T44), and a copy is how the next
//   one starts. What's entered about it is the day it was paid.
// - A wrong one is cancelled by an Owner, with a fresh code. That opens the cancellation invoice, which
//   leads back to it, and says what still has to be repaid.
import {
  CircleCheck,
  ClipboardCheck,
  Copy,
  Download,
  Ellipsis,
  FileX,
  Pencil,
  Trash2,
  Undo2,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useParams } from 'react-router';
import { can } from '../../../shared/identity/permissions.ts';
import type { Invoice, InvoiceCancel, InvoicePayment } from '../../../shared/sales/invoice.ts';
import {
  ActionButton,
  BackLink,
  PageMessage,
  Question,
  QuestionCard,
} from '../../components/PageParts.tsx';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../../components/ui/dropdown-menu.tsx';
import { IconButton } from '../../components/ui/icon-button.tsx';
import { NotLoaded } from '../../components/useLoaded.tsx';
import { ApiError, api } from '../../lib/api.ts';
import { formatDay } from '../../lib/dates.ts';
import { usePreferences } from '../../lib/PreferencesProvider.tsx';
import { useSession } from '../identity/session.tsx';
import { ReauthPrompt } from '../privacy/ReauthPrompt.tsx';
import { DocumentFor, Missing } from './DocumentParts.tsx';
import { InvoiceStanding } from './InvoiceStanding.tsx';
import { documentHref, editDocumentHref, issueInvoiceHref, type DocumentState } from './paths.ts';
import { PaymentForm } from './PaymentForm.tsx';
import { InvoiceDocument } from './SaleDocument.tsx';
import { InvoiceStatusTag } from './StatusTag.tsx';
import { useDocumentPage } from './useDocumentPage.ts';

type Said =
  | 'added'
  | 'saved'
  | 'copied'
  | 'corrected'
  | 'converted'
  | 'issued'
  | 'paid'
  | 'unpaid'
  | 'repaid'
  | 'unrepaid'
  | 'cancelled'
  | 'meanwhile'
  | 'throttled'
  | 'pdfDamaged';

const problems: Partial<Record<string, Said>> = {
  CHANGED_MEANWHILE: 'meanwhile',
  ALREADY_ISSUED: 'meanwhile',
  ALREADY_CANCELLED: 'meanwhile',
  PDF_DAMAGED: 'pdfDamaged',
};

/** Each one starts afresh: a link or a copy leads straight to another, which nothing here is about. */
export default function InvoicePage() {
  const { id } = useParams();
  return <OneInvoice key={id} />;
}

function OneInvoice() {
  const { t } = useTranslation();
  const { language } = usePreferences();
  const { session } = useSession();
  const navigate = useNavigate();
  const page = useDocumentPage<Invoice, Said, 'pay' | 'cancel', 'delete' | 'pay' | 'cancel'>(
    'invoices',
    problems,
  );
  const { load, data: invoice, workspace, id, opened, message, busy } = page;
  const more = useRef<HTMLButtonElement>(null);
  const mainButton = useRef<HTMLButtonElement>(null);
  /** Cancelling was confirmed, and now waits for a code (ADM-2). */
  const [needsCode, setNeedsCode] = useState(false);

  const pageName = invoice?.number ?? t('platform.modules.invoices.title');
  useEffect(() => {
    document.title = `${pageName} · ${t('platform.app.name')}`;
  }, [pageName, t]);

  const back = <BackLink {...page.back}>{t('invoices.back')}</BackLink>;
  if (invoice === undefined || load !== 'ready') {
    return <NotLoaded load={load} retry={page.retry} back={back} of="invoices" />;
  }
  const { status, number, customer, missing, quote, confirmed, cancels, updatedAt } = invoice;

  const said: Record<Said | 'failed', string> = {
    added: t('invoices.detail.wasAdded'),
    saved: t('sales.detail.wasSaved'),
    copied: t('invoices.detail.wasCopied'),
    corrected: t('invoices.detail.wasCorrected'),
    converted: t('invoices.detail.wasConverted'),
    issued: t('invoices.detail.wasIssued', { number: number ?? '' }),
    paid: t('invoices.detail.wasPaid'),
    unpaid: t('invoices.detail.wasUnpaid'),
    repaid: t('invoices.detail.wasRepaid'),
    unrepaid: t('invoices.detail.wasUnrepaid'),
    cancelled: t('invoices.detail.wasCancelled', { cancelled: cancels?.number ?? '' }),
    meanwhile: t('invoices.detail.meanwhile'),
    throttled: t('identity.twoFactor.reauth.throttled'),
    pdfDamaged: t('sales.detail.pdfDamaged'),
    failed: t('sales.detail.actionFailed'),
  };

  const dayOf = (moment: string) =>
    new Intl.DateTimeFormat(language, { dateStyle: 'long' }).format(new Date(moment));

  const repays = cancels !== null;
  /** Enters the day it was paid, or for a cancellation repaid. Null takes it away again. */
  const pay = (paidOn: string | null) =>
    page.act('pay', async () => {
      const body: InvoicePayment = { paidOn, updatedAt };
      page.set(await api.post<Invoice>(`${page.path}/payment`, body));
      const [entered, undone] = repays
        ? (['repaid', 'unrepaid'] as const)
        : (['paid', 'unpaid'] as const);
      page.say(paidOn === null ? undone : entered);
      return undefined;
    });

  const cancel = () =>
    page.act('cancel', async () => {
      try {
        const body: InvoiceCancel = { updatedAt };
        const cancelled = await api.post<Invoice>(`${page.path}/cancel`, body);
        setNeedsCode(false);
        void navigate(documentHref('invoices', workspace, cancelled.id), {
          state: { ...opened, done: 'cancelled' } satisfies DocumentState,
        });
        return undefined;
      } catch (error) {
        const isAsked = error instanceof ApiError && error.code === 'REAUTH_REQUIRED';
        setNeedsCode(isAsked);
        if (isAsked) return 'cancel';
        throw error;
      }
    });
  const stopCancelling = () => {
    setNeedsCode(false);
    page.stopAsking();
    more.current?.focus();
  };

  const cancelText = [
    t('invoices.cancel.text'),
    ...(status === 'paid' && invoice.paidOn !== null
      ? [t('invoices.cancel.paid', { date: formatDay(invoice.paidOn, language) })]
      : []),
  ].join(' ');

  let paidBy: string;
  if (invoice.paidBy === null) {
    paidBy = repays ? t('invoices.detail.repaidByFormer') : t('invoices.detail.paidByFormer');
  } else {
    const name = invoice.paidBy;
    paidBy = repays
      ? t('invoices.detail.repaidBy', { name })
      : t('invoices.detail.paidBy', { name });
  }

  const isUnpaid = status === 'open' || status === 'overdue';
  const mayCancel = (isUnpaid || status === 'paid') && can(session.role, 'invoices:cancel');
  const downloadButton = (main: boolean) => (
    <ActionButton
      icon={Download}
      main={main}
      busy={busy === 'download'}
      onClick={() => void page.download()}
    >
      {t('sales.detail.download')}
    </ActionButton>
  );
  const payButton = (
    <ActionButton
      buttonRef={mainButton}
      icon={CircleCheck}
      main
      busy={busy === 'pay'}
      onClick={() => page.ask('pay')}
    >
      {repays ? t('invoices.payment.markRepaid') : t('invoices.payment.mark')}
    </ActionButton>
  );

  return (
    <div className="members-page customer-page">
      <div className="customer-header">
        <div className="customer-who">
          {back}
          <h2 className="members-title customer-title">
            {number === null ? t('invoices.detail.draft') : <bdi dir="ltr">{number}</bdi>}
          </h2>
          <p className="customer-kind project-status">
            <InvoiceStatusTag status={status} />
            <DocumentFor document={invoice} workspace={workspace} />
          </p>
        </div>
        <div className="customer-actions">
          {status === 'draft' && (
            <>
              <Link to={issueInvoiceHref(workspace, id)} state={opened} className="button-primary">
                <ClipboardCheck className="button-icon" aria-hidden="true" />
                {t('invoices.detail.review')}
              </Link>
              <Link
                to={editDocumentHref('invoices', workspace, id)}
                state={opened}
                className="button-secondary"
              >
                <Pencil className="button-icon" aria-hidden="true" />
                {t('sales.detail.edit')}
              </Link>
            </>
          )}
          {(isUnpaid || status === 'to-repay') && payButton}
          {status === 'cancelled' && (
            <ActionButton
              icon={Copy}
              main
              busy={busy === 'copy'}
              // The corrected one, for the same delivery.
              onClick={() => void page.copy('corrected')}
            >
              {t('sales.detail.copy')}
            </ActionButton>
          )}
          {status !== 'draft' && downloadButton(status === 'paid' || status === 'cancellation')}
          {status === 'cancellation' && invoice.paidOn !== null && (
            <ActionButton icon={Undo2} busy={busy === 'pay'} onClick={() => void pay(null)}>
              {t('invoices.payment.undoRepaid')}
            </ActionButton>
          )}
          {(status === 'draft' || isUnpaid || status === 'paid') && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <IconButton ref={more} label={t('invoices.detail.more')}>
                  <Ellipsis className="size-5" aria-hidden="true" />
                </IconButton>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                onCloseAutoFocus={(event) => {
                  // The question asked from the menu has the focus, not the menu's button.
                  if (page.question.current === null) return;
                  event.preventDefault();
                  page.question.current.focus();
                }}
              >
                <DropdownMenuItem onSelect={() => void page.copy()}>
                  <Copy className="menu-item-icon" aria-hidden="true" />
                  {t('sales.detail.copy')}
                </DropdownMenuItem>
                {status === 'paid' && (
                  <DropdownMenuItem onSelect={() => void pay(null)}>
                    <Undo2 className="menu-item-icon" aria-hidden="true" />
                    {t('invoices.payment.undo')}
                  </DropdownMenuItem>
                )}
                {(status === 'draft' || mayCancel) && <DropdownMenuSeparator />}
                {status === 'draft' && (
                  <DropdownMenuItem
                    className="menu-item-danger"
                    onSelect={() => page.ask('delete')}
                  >
                    <Trash2 className="menu-item-icon" aria-hidden="true" />
                    {t('sales.detail.delete')}
                  </DropdownMenuItem>
                )}
                {mayCancel && (
                  <DropdownMenuItem
                    className="menu-item-danger"
                    onSelect={() => {
                      setNeedsCode(false);
                      page.ask('cancel');
                    }}
                  >
                    <FileX className="menu-item-icon" aria-hidden="true" />
                    {t('invoices.cancel.open')}
                  </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </div>

      {message !== undefined && (
        <PageMessage tone={message.tone} boxRef={page.messageBox}>
          {said[message.what]}
        </PageMessage>
      )}

      {page.asking === 'delete' && (
        <Question
          titleRef={page.question}
          title={t('sales.detail.deleteTitle')}
          text={t('sales.detail.deleteBody')}
          yes={busy === 'delete' ? t('sales.detail.deleting') : t('sales.detail.deleteConfirm')}
          no={t('sales.detail.keep')}
          busy={busy === 'delete'}
          danger
          onYes={() => void page.remove()}
          onNo={() => {
            page.stopAsking();
            more.current?.focus();
          }}
        />
      )}

      {page.asking === 'pay' && invoice.paymentDays !== null && (
        <PaymentForm
          repays={repays}
          days={invoice.paymentDays}
          titleRef={page.question}
          busy={busy === 'pay'}
          onEnter={(day) => void pay(day)}
          onCancel={() => {
            page.stopAsking();
            mainButton.current?.focus();
          }}
        />
      )}
      {page.asking === 'cancel' && !needsCode && (
        <Question
          titleRef={page.question}
          title={t('invoices.cancel.title', { number: number ?? '' })}
          text={cancelText}
          yes={busy === 'cancel' ? t('invoices.cancel.busy') : t('invoices.cancel.confirm')}
          no={t('sales.detail.keep')}
          busy={busy === 'cancel'}
          danger
          onYes={() => void cancel()}
          onNo={stopCancelling}
        />
      )}
      {page.asking === 'cancel' && needsCode && (
        <QuestionCard
          titleRef={page.question}
          title={t('invoices.cancel.title', { number: number ?? '' })}
          text={cancelText}
        >
          <ReauthPrompt
            apiBase={`/api/c/${encodeURIComponent(workspace)}`}
            intro={t('invoices.cancel.code', { number: number ?? '' })}
            onConfirmed={cancel}
            onCancel={stopCancelling}
            onProblem={page.sayProblem}
            onSessionEnded={page.sessionEnded}
          />
        </QuestionCard>
      )}

      <InvoiceStanding invoice={invoice} workspace={workspace} opened={opened} />

      <Missing
        of="invoices"
        workspace={workspace}
        id={id}
        gaps={missing.invoice}
        rateChangesOn={invoice.rateChangesOn}
        company={missing.company}
        unprintable={invoice.unprintable}
        customerId={customer?.id ?? null}
        opened={opened}
      />

      {status === 'draft' && <p className="members-intro">{t('invoices.detail.preview')}</p>}
      <InvoiceDocument invoice={invoice} country={session.workspace.country} />

      <div className="customer-dates">
        {quote !== null && (
          <p>
            {t('invoices.detail.fromQuote')}{' '}
            <Link className="text-link" to={documentHref('quotes', workspace, quote.id)}>
              <bdi dir="ltr">{quote.number ?? '–'}</bdi>
            </Link>
          </p>
        )}
        <p>
          {invoice.createdBy === null
            ? t('invoices.detail.createdByFormer', { date: dayOf(invoice.createdAt) })
            : t('invoices.detail.createdBy', {
                name: invoice.createdBy,
                date: dayOf(invoice.createdAt),
              })}
        </p>
        {invoice.issuedOn !== null && (
          <p>
            {invoice.issuedBy === null
              ? t('invoices.detail.issuedByFormer', { date: formatDay(invoice.issuedOn, language) })
              : t('invoices.detail.issuedBy', {
                  name: invoice.issuedBy,
                  date: formatDay(invoice.issuedOn, language),
                })}
          </p>
        )}
        {invoice.paidOn !== null && <p>{paidBy}</p>}
        {confirmed !== null && <p>{t(`invoices.detail.confirmed.${confirmed}`)}</p>}
      </div>
    </div>
  );
}
