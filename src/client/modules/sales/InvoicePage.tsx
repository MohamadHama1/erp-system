// One invoice (SPEC-sales §5, §16, T43), at /c/<workspace>/invoices/<id>: the document as it's
// printed, where it stands, and the next step as the main button.
// - A draft lists what's missing, with the way to the page that fixes it. It's issued on a page of
//   its own (InvoiceReviewPage), after a last look.
// - An issued one never changes. Its PDF is what the customer gets (T44), and a copy is how the next
//   one starts.
import { ClipboardCheck, Copy, Download, Ellipsis, Pencil, Trash2 } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import type { Invoice } from '../../../shared/sales/invoice.ts';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../../components/ui/dropdown-menu.tsx';
import { IconButton } from '../../components/ui/icon-button.tsx';
import { NotLoaded } from '../../components/useLoaded.tsx';
import { formatDay } from '../../lib/dates.ts';
import { usePreferences } from '../../lib/PreferencesProvider.tsx';
import { useSession } from '../identity/session.tsx';
import {
  ActionButton,
  BackLink,
  DocumentFor,
  Missing,
  PageMessage,
  Question,
} from './DocumentParts.tsx';
import { documentHref, editDocumentHref, issueInvoiceHref } from './paths.ts';
import { InvoiceDocument } from './SaleDocument.tsx';
import { InvoiceStatusTag } from './StatusTag.tsx';
import { useDocumentPage } from './useDocumentPage.ts';

type Said = 'added' | 'saved' | 'copied' | 'converted' | 'issued' | 'meanwhile' | 'pdfDamaged';

const problems: Partial<Record<string, Said>> = {
  CHANGED_MEANWHILE: 'meanwhile',
  ALREADY_ISSUED: 'meanwhile',
  PDF_DAMAGED: 'pdfDamaged',
};

export default function InvoicePage() {
  const { t } = useTranslation();
  const { language } = usePreferences();
  const { session } = useSession();
  const page = useDocumentPage<Invoice, Said, never, 'delete'>('invoices', problems);
  const { load, data: invoice, workspace, id, opened, message, busy } = page;
  const more = useRef<HTMLButtonElement>(null);

  const pageName = invoice?.number ?? t('platform.modules.invoices.title');
  useEffect(() => {
    document.title = `${pageName} · ${t('platform.app.name')}`;
  }, [pageName, t]);

  const back = <BackLink {...page.back}>{t('invoices.back')}</BackLink>;
  if (invoice === undefined || load !== 'ready') {
    return <NotLoaded load={load} retry={page.retry} back={back} of="invoices" />;
  }
  const { status, number, customer, missing, quote, confirmed } = invoice;

  const said: Record<Said | 'failed', string> = {
    added: t('invoices.detail.wasAdded'),
    saved: t('sales.detail.wasSaved'),
    copied: t('invoices.detail.wasCopied'),
    converted: t('invoices.detail.wasConverted'),
    issued: t('invoices.detail.wasIssued', { number: number ?? '' }),
    meanwhile: t('invoices.detail.meanwhile'),
    pdfDamaged: t('sales.detail.pdfDamaged'),
    failed: t('sales.detail.actionFailed'),
  };

  const dayOf = (moment: string) =>
    new Intl.DateTimeFormat(language, { dateStyle: 'long' }).format(new Date(moment));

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
          {status === 'draft' ? (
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
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    className="menu-item-danger"
                    onSelect={() => page.ask('delete')}
                  >
                    <Trash2 className="menu-item-icon" aria-hidden="true" />
                    {t('sales.detail.delete')}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </>
          ) : (
            <>
              <ActionButton
                icon={Download}
                main
                busy={busy === 'download'}
                onClick={() => void page.download()}
              >
                {t('sales.detail.download')}
              </ActionButton>
              <ActionButton icon={Copy} busy={busy === 'copy'} onClick={() => void page.copy()}>
                {t('sales.detail.copy')}
              </ActionButton>
            </>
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
        {confirmed !== null && <p>{t(`invoices.detail.confirmed.${confirmed}`)}</p>}
      </div>
    </div>
  );
}
