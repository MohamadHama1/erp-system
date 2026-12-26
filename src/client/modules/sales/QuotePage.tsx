// One quote (SPEC-sales §3, §16, T42), at /c/<workspace>/quotes/<id>: the document as it's printed,
// where it stands, and the next step as the main button.
// - A draft lists what's missing, with the way to the page that fixes it. Marking it as sent asks
//   first, because nothing in it can change after that. The server gets the version and the total
//   that are shown here, and sends nothing if either is no longer right.
// - The customer's answer can be undone, until there's an invoice. A quote that has expired says so
//   before it's accepted.
// - An accepted quote becomes an invoice draft (T43), and then leads to it.
// - One that was sent has its PDF to download (T44), whatever the answer was.
import {
  CircleCheck,
  CircleX,
  Copy,
  Download,
  Ellipsis,
  Pencil,
  ReceiptText,
  Send,
  Trash2,
  Undo2,
} from 'lucide-react';
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useParams } from 'react-router';
import type { Invoice } from '../../../shared/sales/invoice.ts';
import type { Quote, QuoteAnswer, QuoteSend } from '../../../shared/sales/quote.ts';
import { ActionButton, BackLink, PageMessage, Question } from '../../components/PageParts.tsx';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../../components/ui/dropdown-menu.tsx';
import { IconButton } from '../../components/ui/icon-button.tsx';
import { NotLoaded } from '../../components/useLoaded.tsx';
import { api } from '../../lib/api.ts';
import { formatDay } from '../../lib/dates.ts';
import { usePreferences } from '../../lib/PreferencesProvider.tsx';
import { useSession } from '../identity/session.tsx';
import { DocumentFor, Missing } from './DocumentParts.tsx';
import { documentHref, editDocumentHref, type DocumentState } from './paths.ts';
import { QuoteDocument } from './SaleDocument.tsx';
import { QuoteStatusTag } from './StatusTag.tsx';
import { useDocumentPage } from './useDocumentPage.ts';

type Said =
  | 'added'
  | 'saved'
  | 'copied'
  | 'sent'
  | 'accepted'
  | 'rejected'
  | 'undone'
  | 'meanwhile'
  | 'notReady'
  | 'customerDeleted'
  | 'alreadyInvoiced'
  | 'pdfDamaged';

const problems: Partial<Record<string, Said>> = {
  CHANGED_MEANWHILE: 'meanwhile',
  ALREADY_ISSUED: 'meanwhile',
  NOT_READY: 'notReady',
  CUSTOMER_DELETED: 'customerDeleted',
  ALREADY_INVOICED: 'alreadyInvoiced',
  PDF_DAMAGED: 'pdfDamaged',
};

/** What's asked before it's done. */
type Asked = 'send' | 'acceptExpired' | 'delete';

/** Each one starts afresh: a copy leads straight to another, which nothing said here is about. */
export default function QuotePage() {
  const { id } = useParams();
  return <OneQuote key={id} />;
}

function OneQuote() {
  const { t } = useTranslation();
  const { language } = usePreferences();
  const { session } = useSession();
  const navigate = useNavigate();
  const page = useDocumentPage<Quote, Said, 'send' | 'answer' | 'invoice', Asked>(
    'quotes',
    problems,
  );
  const { load, data: quote, set, workspace, id, path, opened, message, busy, act, ask } = page;
  const missingTitle = useRef<HTMLHeadingElement>(null);
  const more = useRef<HTMLButtonElement>(null);
  const mainButton = useRef<HTMLButtonElement>(null);

  const pageName = quote?.number ?? t('platform.modules.quotes.title');
  useEffect(() => {
    document.title = `${pageName} · ${t('platform.app.name')}`;
  }, [pageName, t]);

  const back = <BackLink {...page.back}>{t('quotes.back')}</BackLink>;
  if (quote === undefined || load !== 'ready') {
    return <NotLoaded load={load} retry={page.retry} back={back} of="quotes" />;
  }
  const { status, number, customer, missing, unprintable, invoice } = quote;
  const { country } = session.workspace;
  const isMissing = missing.quote.length + missing.company.length + unprintable.length > 0;

  const send = (total: number, updatedAt: string) =>
    act('send', async () => {
      set(await api.post<Quote>(`${path}/send`, { updatedAt, total } satisfies QuoteSend));
      page.say('sent');
    });

  const answer = (body: QuoteAnswer) =>
    act('answer', async () => {
      set(await api.post<Quote>(`${path}/answer`, body));
      page.say(body.to === 'sent' ? 'undone' : body.to);
    });

  const makeInvoice = () =>
    act('invoice', async () => {
      const made = await api.post<Invoice>(`${path}/invoice`);
      void navigate(documentHref('invoices', workspace, made.id), {
        state: { done: 'converted' } satisfies DocumentState,
      });
    });

  const said: Record<Said | 'failed', string> = {
    added: t('quotes.detail.wasAdded'),
    saved: t('sales.detail.wasSaved'),
    copied: t('quotes.detail.wasCopied'),
    sent: t('quotes.detail.wasSent', { number: number ?? '' }),
    accepted: t('quotes.detail.wasAccepted'),
    rejected: t('quotes.detail.wasRejected'),
    undone: t('quotes.detail.wasUndone'),
    meanwhile: t('quotes.detail.meanwhile'),
    notReady: t('quotes.detail.notReady'),
    customerDeleted: t('quotes.detail.customerDeleted'),
    alreadyInvoiced: t('quotes.detail.alreadyInvoiced'),
    pdfDamaged: t('sales.detail.pdfDamaged'),
    failed: t('sales.detail.actionFailed'),
  };

  const dayOf = (moment: string) =>
    new Intl.DateTimeFormat(language, { dateStyle: 'long' }).format(new Date(moment));

  const copyButton = (main: boolean) => (
    <ActionButton icon={Copy} main={main} busy={busy === 'copy'} onClick={() => void page.copy()}>
      {t('sales.detail.copy')}
    </ActionButton>
  );
  const downloadButton = (
    <ActionButton icon={Download} busy={busy === 'download'} onClick={() => void page.download()}>
      {t('sales.detail.download')}
    </ActionButton>
  );
  // Without the customer there's nobody to wait for, and with an invoice the answer is a fact.
  const undoButton = customer !== null &&
    invoice === null &&
    (status === 'accepted' || status === 'rejected') && (
      <ActionButton
        icon={Undo2}
        busy={busy === 'answer'}
        onClick={() => void answer({ from: status, to: 'sent' })}
      >
        {t('quotes.detail.undo')}
      </ActionButton>
    );

  return (
    <div className="members-page customer-page">
      <div className="customer-header">
        <div className="customer-who">
          {back}
          <h2 className="members-title customer-title">
            {number === null ? t('quotes.detail.draft') : <bdi dir="ltr">{number}</bdi>}
          </h2>
          <p className="customer-kind project-status">
            <QuoteStatusTag status={status} />
            <DocumentFor document={quote} workspace={workspace} />
          </p>
        </div>
        <div className="customer-actions">
          {status === 'draft' && (
            <>
              <ActionButton
                buttonRef={mainButton}
                icon={Send}
                main
                busy={busy === 'send'}
                // With something missing, it leads to what that is.
                onClick={() => (isMissing ? missingTitle.current?.focus() : ask('send'))}
              >
                {t('quotes.detail.send')}
              </ActionButton>
              <Link
                to={editDocumentHref('quotes', workspace, id)}
                state={opened}
                className="button-secondary"
              >
                <Pencil className="button-icon" aria-hidden="true" />
                {t('sales.detail.edit')}
              </Link>
            </>
          )}
          {(status === 'sent' || status === 'expired') && (
            <>
              <ActionButton
                buttonRef={mainButton}
                icon={CircleCheck}
                main
                busy={busy === 'answer'}
                onClick={() =>
                  status === 'expired'
                    ? ask('acceptExpired')
                    : void answer({ from: 'sent', to: 'accepted' })
                }
              >
                {t('quotes.detail.accept')}
              </ActionButton>
              <ActionButton
                icon={CircleX}
                busy={busy === 'answer'}
                onClick={() => void answer({ from: 'sent', to: 'rejected' })}
              >
                {t('quotes.detail.reject')}
              </ActionButton>
              {downloadButton}
            </>
          )}
          {status === 'accepted' && (
            <>
              {invoice === null ? (
                <ActionButton
                  icon={ReceiptText}
                  main
                  busy={busy === 'invoice'}
                  onClick={() => void makeInvoice()}
                >
                  {t('quotes.detail.invoice')}
                </ActionButton>
              ) : (
                <Link
                  to={documentHref('invoices', workspace, invoice.id)}
                  className="button-primary"
                >
                  <ReceiptText className="button-icon" aria-hidden="true" />
                  {t('quotes.detail.openInvoice')}
                </Link>
              )}
              {downloadButton}
              {undoButton}
              {copyButton(false)}
            </>
          )}
          {status === 'rejected' && (
            <>
              {copyButton(true)}
              {downloadButton}
              {undoButton}
            </>
          )}
          {status !== 'accepted' && status !== 'rejected' && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <IconButton ref={more} label={t('quotes.detail.more')}>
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
                {status === 'draft' && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem className="menu-item-danger" onSelect={() => ask('delete')}>
                      <Trash2 className="menu-item-icon" aria-hidden="true" />
                      {t('sales.detail.delete')}
                    </DropdownMenuItem>
                  </>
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

      {page.asking === 'send' && (
        <Question
          titleRef={page.question}
          title={t('quotes.detail.sendTitle')}
          text={t('quotes.detail.sendBody')}
          yes={busy === 'send' ? t('quotes.detail.sending') : t('quotes.detail.send')}
          no={t('sales.detail.notYet')}
          busy={busy === 'send'}
          onYes={() => void send(quote.totals?.total ?? 0, quote.updatedAt)}
          onNo={() => {
            page.stopAsking();
            mainButton.current?.focus();
          }}
        />
      )}
      {page.asking === 'acceptExpired' && (
        <Question
          titleRef={page.question}
          title={t('quotes.detail.expiredTitle')}
          text={t('quotes.detail.expiredBody', {
            date: quote.validUntil === null ? '' : formatDay(quote.validUntil, language),
          })}
          yes={t('quotes.detail.accept')}
          no={t('sales.detail.notYet')}
          busy={busy === 'answer'}
          onYes={() => void answer({ from: 'sent', to: 'accepted' })}
          onNo={() => {
            page.stopAsking();
            mainButton.current?.focus();
          }}
        />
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

      <Missing
        of="quotes"
        workspace={workspace}
        id={id}
        gaps={missing.quote}
        company={missing.company}
        unprintable={unprintable}
        customerId={customer?.id ?? null}
        opened={opened}
        titleRef={missingTitle}
      />

      {status === 'draft' && <p className="members-intro">{t('quotes.detail.preview')}</p>}
      <QuoteDocument quote={quote} country={country} />

      <div className="customer-dates">
        <p>
          {quote.createdBy === null
            ? t('quotes.detail.createdByFormer', { date: dayOf(quote.createdAt) })
            : t('quotes.detail.createdBy', {
                name: quote.createdBy,
                date: dayOf(quote.createdAt),
              })}
        </p>
        {quote.sentOn !== null && (
          <p>
            {quote.sentBy === null
              ? t('quotes.detail.sentByFormer', { date: formatDay(quote.sentOn, language) })
              : t('quotes.detail.sentBy', {
                  name: quote.sentBy,
                  date: formatDay(quote.sentOn, language),
                })}
          </p>
        )}
        {quote.answeredOn !== null && (
          <p>
            {status === 'rejected'
              ? t('quotes.detail.rejectedOn', { date: formatDay(quote.answeredOn, language) })
              : t('quotes.detail.acceptedOn', { date: formatDay(quote.answeredOn, language) })}
          </p>
        )}
      </div>
    </div>
  );
}
