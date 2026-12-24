// The quote list (SPEC-sales §14, §16, T42), at /c/<workspace>/quotes: a table on wide screens and
// one card per quote on phones, from the same markup.
// - The filters and the page are in the address (quote-view.ts). What's searched for isn't, since
//   it's often a customer's name: it stays in the history's own state.
// - The server searches, sorts and counts, newest first; the page shows 50 at a time.
// - Whoever may open the quotes may also change them: Owners and Managers (ModuleGate).
import { FileText, Plus, Search } from 'lucide-react';
import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { formatMoney } from '../../../shared/sales/amounts.ts';
import {
  quotePageSize,
  type QuoteListItem,
  type QuotePage,
  type ShownQuoteStatus,
} from '../../../shared/sales/quote.ts';
import { SelectField } from '../../components/ui/fields.tsx';
import { Pager } from '../../components/ui/Pager.tsx';
import { ApiError, api } from '../../lib/api.ts';
import { formatDay } from '../../lib/dates.ts';
import { usePreferences } from '../../lib/PreferencesProvider.tsx';
import { CustomerPicker } from '../customers/CustomerPicker.tsx';
import { loginHref } from '../identity/paths.ts';
import { useSession, type LoginState } from '../identity/session.tsx';
import { Money } from './Money.tsx';
import { newQuoteHref, quoteHref, type QuotesState, type QuoteState } from './paths.ts';
import {
  everyQuote,
  isNarrowed,
  quoteQueryOf,
  quoteViewOf,
  statusChoices,
  yearsOf,
  type QuoteView,
} from './quote-view.ts';
import { QuoteStatusTag } from './QuoteStatusTag.tsx';

/** Long enough that a word being typed is one search, short enough to feel immediate. */
const searchDelayMs = 300;
const maxSearch = 100;

export default function QuotesPage() {
  const { t } = useTranslation();
  const { workspace = '' } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const id = useId();
  const apiBase = `/api/c/${encodeURIComponent(workspace)}`;

  const query = location.search;
  const view = useMemo(() => quoteViewOf(query), [query]);
  const { search = '', deleted } = (location.state ?? {}) as QuotesState;

  const [page, setPage] = useState<QuotePage | undefined>();
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [attempt, setAttempt] = useState(0);
  const [typed, setTyped] = useState(search);
  const [typedCustomer, setTypedCustomer] = useState('');
  const [wasDeleted] = useState(deleted === true);
  // What this page last searched for. Anything else in the history came from the back button.
  const searched = useRef(search);
  // Counts up with every list asked for, so a slow answer to an earlier one is dropped.
  const listNumber = useRef(0);
  const list = useRef<HTMLElement>(null);

  const title = t('platform.modules.quotes.title');
  useEffect(() => {
    document.title = `${title} · ${t('platform.app.name')}`;
  }, [title, t]);

  const sessionEnded = useCallback(() => {
    void navigate(loginHref(workspace), {
      replace: true,
      state: { notice: 'ended', from: window.location.pathname } satisfies LoginState,
    });
  }, [navigate, workspace]);

  const show = useCallback(
    (next: QuoteView, nextSearch: string, { push = false } = {}) => {
      searched.current = nextSearch;
      void navigate(
        { search: quoteQueryOf(next) },
        { replace: !push, state: { search: nextSearch } satisfies QuotesState },
      );
    },
    [navigate],
  );

  // "The draft was deleted" is said once: going back or reloading doesn't say it again.
  useEffect(() => {
    if (deleted !== undefined) show(view, search);
  }, [deleted, show, view, search]);

  // Going back to another search puts its text back in the field.
  useEffect(() => {
    if (search === searched.current) return;
    searched.current = search;
    setTyped(search);
  }, [search]);

  // Searches once the typing pauses.
  useEffect(() => {
    const wanted = typed.trim();
    if (wanted === searched.current) return;
    const timer = window.setTimeout(() => show({ ...view, page: 1 }, wanted), searchDelayMs);
    return () => window.clearTimeout(timer);
  }, [typed, view, show]);

  useEffect(() => {
    listNumber.current += 1;
    const number = listNumber.current;
    setStatus('loading');
    api
      .post<QuotePage>(`${apiBase}/quotes/search`, { ...view, search })
      .then((found) => {
        if (number !== listNumber.current) return;
        const last = Math.max(1, Math.ceil(found.total / quotePageSize));
        if (view.page > last) {
          show({ ...view, page: last }, search); // the last page has gone, or never was
          return;
        }
        setPage(found);
        setStatus('ready');
      })
      .catch((error: unknown) => {
        if (number !== listNumber.current) return;
        if (error instanceof ApiError && error.status === 401) sessionEnded();
        else setStatus('failed');
      });
  }, [apiBase, view, search, attempt, show, sessionEnded]);

  const { language } = usePreferences();
  const number = new Intl.NumberFormat(language);
  const filter = (change: Partial<QuoteView>) =>
    show({ ...view, ...change, page: 1 }, typed.trim());
  const turnTo = (next: number) => {
    show({ ...view, page: next }, search, { push: true });
    list.current?.focus();
  };

  const opened: QuoteState = { list: { query, search } };
  const total = page?.total ?? 0;
  // The address holds the customer's ID, and the answer their name. One who was deleted has none.
  const customer =
    view.customerId === null
      ? null
      : {
          id: view.customerId,
          name: page?.customer?.id === view.customerId ? page.customer.name : '…',
          archived: false,
        };

  function clear(): void {
    setTyped('');
    setTypedCustomer('');
    show(everyQuote, '');
  }

  function results(): ReactNode {
    if (status === 'failed') {
      return (
        <div className="card customers-none">
          <p className="members-intro">{t('quotes.list.failed')}</p>
          <button
            type="button"
            className="button-secondary"
            onClick={() => setAttempt((count) => count + 1)}
          >
            {t('identity.twoFactor.retry')}
          </button>
        </div>
      );
    }
    if (page === undefined) {
      return (
        <p className="page-loading" role="status">
          {t('quotes.list.loading')}
        </p>
      );
    }
    if (page.items.length === 0) return nothing();
    return (
      <>
        <table
          className="customers-table quotes-table"
          aria-label={t('quotes.list.label')}
          role="table"
        >
          <thead role="rowgroup">
            <tr className="customers-row customers-head" role="row">
              {(['number', 'customer', 'date', 'status', 'amount'] as const).map((column) => (
                <th
                  key={column}
                  role="columnheader"
                  scope="col"
                  className={column === 'amount' ? 'quotes-total' : undefined}
                >
                  {t(`quotes.list.${column}`)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody role="rowgroup">
            {page.items.map((quote) => (
              <QuoteRow
                key={quote.id}
                quote={quote}
                href={quoteHref(workspace, quote.id)}
                state={opened}
              />
            ))}
          </tbody>
        </table>
        <Pager
          page={view.page}
          shown={page.items.length}
          total={total}
          pageSize={quotePageSize}
          onTurn={turnTo}
        />
      </>
    );
  }

  function nothing(): ReactNode {
    const narrowed = isNarrowed(view, search);
    return (
      <div className="card customers-none">
        <FileText className="customers-none-icon" aria-hidden="true" />
        <h2 className="members-card-title">
          {narrowed ? t('quotes.list.noMatchTitle') : t('quotes.list.emptyTitle')}
        </h2>
        <p className="members-card-intro">
          {narrowed ? t('quotes.list.noMatch') : t('quotes.list.empty')}
        </p>
        {narrowed && (
          <button type="button" className="button-secondary" onClick={clear}>
            {t('quotes.list.clear')}
          </button>
        )}
        {!narrowed && (
          <Link to={newQuoteHref(workspace)} state={opened} className="button-secondary">
            {t('quotes.list.addFirst')}
          </Link>
        )}
      </div>
    );
  }

  return (
    <div className="customers-page">
      {wasDeleted && (
        <p className="form-notice" role="status">
          {t('quotes.list.deleted')}
        </p>
      )}

      <div className="customers-tools">
        <div className="customers-search">
          <label className="field-label" htmlFor={`${id}-search`}>
            {t('quotes.list.search')}
          </label>
          <div className="customers-search-box">
            <Search className="customers-search-icon" aria-hidden="true" />
            <input
              id={`${id}-search`}
              type="search"
              className="input"
              // An empty field follows the page, so the hint starts where the reader does.
              dir={typed === '' ? undefined : 'auto'}
              autoComplete="off"
              spellCheck={false}
              maxLength={maxSearch}
              placeholder={t('quotes.list.searchHint')}
              value={typed}
              onChange={(event) => setTyped(event.target.value)}
            />
          </div>
        </div>
        <Link to={newQuoteHref(workspace)} state={opened} className="button-primary customers-add">
          <Plus className="button-icon" aria-hidden="true" />
          {t('quotes.list.add')}
        </Link>
      </div>

      <div
        className="customers-filters quotes-filters"
        role="group"
        aria-label={t('quotes.list.filters')}
      >
        <SelectField<ShownQuoteStatus>
          id={`${id}-status`}
          label={t('quotes.list.status')}
          value={view.status ?? ''}
          placeholder={t('quotes.list.everyStatus')}
          options={statusChoices.map((value) => ({ value, label: t(`quotes.statuses.${value}`) }))}
          onChange={(chosen) => filter({ status: chosen === '' ? null : chosen })}
        />
        <SelectField<string>
          id={`${id}-year`}
          label={t('quotes.list.year')}
          value={view.year === null ? '' : String(view.year)}
          placeholder={t('quotes.list.everyYear')}
          options={yearsOf(page?.years, view.year).map((year) => ({
            value: String(year),
            label: String(year),
          }))}
          onChange={(chosen) => filter({ year: chosen === '' ? null : Number(chosen) })}
        />
        <CustomerPicker
          id={`${id}-customer`}
          apiBase={apiBase}
          label={t('quotes.list.customer')}
          error={undefined}
          customer={customer}
          typed={typedCustomer}
          onChange={(change) => {
            setTypedCustomer(change.typed);
            const customerId = change.customer?.id ?? null;
            if (customerId !== view.customerId) filter({ customerId });
          }}
        />
      </div>

      <section
        ref={list}
        tabIndex={-1}
        className="customers-results"
        aria-label={t('quotes.list.label')}
        aria-busy={status === 'loading'}
      >
        <p className="log-summary" role="status">
          {page !== undefined && status !== 'failed' && total > 0
            ? t('quotes.list.total', { total: number.format(total) })
            : ''}
        </p>
        {results()}
      </section>
    </div>
  );
}

function QuoteRow({
  quote,
  href,
  state,
}: {
  quote: QuoteListItem;
  href: string;
  state: QuoteState;
}) {
  const { t } = useTranslation();
  const { language } = usePreferences();
  const { session } = useSession();
  const { validUntil, total } = quote;
  return (
    <tr className="customers-row" role="row">
      <td className="quotes-number" role="cell">
        {/* The link covers the row, so a tap anywhere on it opens the quote. */}
        <Link to={href} state={state} className="customers-link">
          {quote.number === null ? t('quotes.list.noNumber') : <bdi dir="ltr">{quote.number}</bdi>}
        </Link>
      </td>
      <td className="quotes-customer" role="cell">
        {quote.customerName === null ? (
          <span className="staff-empty">{t('quotes.list.noCustomer')}</span>
        ) : (
          <bdi>{quote.customerName}</bdi>
        )}
        {quote.reference !== null && (
          <span className="customers-sub">
            <bdi>{quote.reference}</bdi>
          </span>
        )}
      </td>
      <td className="quotes-date" role="cell">
        {formatDay(quote.datedOn, language, 'medium')}
        {validUntil !== null && (
          <span className="customers-sub">
            {t('quotes.list.validUntilDay', { date: formatDay(validUntil, language, 'medium') })}
          </span>
        )}
      </td>
      <td className="quotes-status" role="cell">
        <QuoteStatusTag status={quote.status} />
      </td>
      <td className="quotes-total" role="cell">
        {total === null ? (
          '–'
        ) : (
          <Money>{formatMoney(total, session.workspace.country, language)}</Money>
        )}
      </td>
    </tr>
  );
}
