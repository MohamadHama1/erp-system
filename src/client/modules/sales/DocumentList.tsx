// The list of quotes and the one of invoices (SPEC-sales §14, §16, T42, T43): a table on wide screens
// and one card per document on phones, from the same markup.
// - The filters and the page are in the address (list-view.ts). What's searched for isn't, since
//   it's often a customer's name: it stays in the history's own state.
// - The server searches, sorts and counts, newest first; the page shows 50 at a time.
// - Whoever may open these pages may also change what's on them: Owners and Managers (ModuleGate).
import { FileText, Plus, Search } from 'lucide-react';
import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { formatMoney } from '../../../shared/sales/amounts.ts';
import { documentPageSize, type DocumentPage } from '../../../shared/sales/document.ts';
import { SelectField } from '../../components/ui/fields.tsx';
import { Pager } from '../../components/ui/Pager.tsx';
import { ApiError, api } from '../../lib/api.ts';
import { formatDay } from '../../lib/dates.ts';
import { usePreferences } from '../../lib/PreferencesProvider.tsx';
import { CustomerPicker } from '../customers/CustomerPicker.tsx';
import { useSession, useSessionEnded } from '../identity/session.tsx';
import { Money } from './Money.tsx';
import {
  everything,
  isNarrowed,
  listQueryOf,
  listViewOf,
  yearsOf,
  type ListView,
} from './list-view.ts';
import {
  documentHref,
  newDocumentHref,
  type DocumentKind,
  type DocumentState,
  type ListState,
} from './paths.ts';

/** Long enough that a word being typed is one search, short enough to feel immediate. */
const searchDelayMs = 300;
const maxSearch = 100;

/** What a quote and an invoice have in common on their list. */
interface ListItem {
  id: string;
  number: string | null;
  customerName: string | null;
  reference: string | null;
  datedOn: string;
  total: number | null;
}

interface DocumentListProps<Item extends ListItem, Status extends string> {
  of: DocumentKind;
  /** In the order a document goes through them. The same array every time it's drawn. */
  statuses: readonly Status[];
  statusName: (status: Status) => string;
  statusTag: (item: Item) => ReactNode;
  /** Said under the date: until when it's valid, or when it's due. */
  until: (item: Item) => string | null;
}

export function DocumentList<Item extends ListItem, Status extends string>({
  of,
  statuses,
  statusName,
  statusTag,
  until,
}: DocumentListProps<Item, Status>) {
  const { t } = useTranslation();
  const { workspace = '' } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const id = useId();
  const apiBase = `/api/c/${encodeURIComponent(workspace)}`;

  const query = location.search;
  const view = useMemo(() => listViewOf(query, statuses), [query, statuses]);
  const { search = '', deleted } = (location.state ?? {}) as ListState;

  const [page, setPage] = useState<DocumentPage<Item> | undefined>();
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

  const title = t(`platform.modules.${of}.title`);
  useEffect(() => {
    document.title = `${title} · ${t('platform.app.name')}`;
  }, [title, t]);

  const sessionEnded = useSessionEnded();

  const show = useCallback(
    (next: ListView<Status>, nextSearch: string, { push = false } = {}) => {
      searched.current = nextSearch;
      void navigate(
        { search: listQueryOf(next) },
        { replace: !push, state: { search: nextSearch } satisfies ListState },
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
      .post<DocumentPage<Item>>(`${apiBase}/${of}/search`, { ...view, search })
      .then((found) => {
        if (number !== listNumber.current) return;
        const last = Math.max(1, Math.ceil(found.total / documentPageSize));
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
  }, [apiBase, of, view, search, attempt, show, sessionEnded]);

  const { language } = usePreferences();
  const number = new Intl.NumberFormat(language);
  const filter = (change: Partial<ListView<Status>>) =>
    show({ ...view, ...change, page: 1 }, typed.trim());
  const turnTo = (next: number) => {
    show({ ...view, page: next }, search, { push: true });
    list.current?.focus();
  };

  const opened: DocumentState = { list: { query, search } };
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
    show(everything, '');
  }

  function results(): ReactNode {
    if (status === 'failed') {
      return (
        <div className="card customers-none">
          <p className="members-intro">{t(`${of}.list.failed`)}</p>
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
          {t(`${of}.list.loading`)}
        </p>
      );
    }
    if (page.items.length === 0) return nothing();
    return (
      <>
        <table
          className="customers-table quotes-table"
          aria-label={t(`${of}.list.label`)}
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
                  {t(`sales.list.${column}`)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody role="rowgroup">
            {page.items.map((item) => (
              <Row
                key={item.id}
                item={item}
                href={documentHref(of, workspace, item.id)}
                state={opened}
                status={statusTag(item)}
                until={until(item)}
              />
            ))}
          </tbody>
        </table>
        <Pager
          page={view.page}
          shown={page.items.length}
          total={total}
          pageSize={documentPageSize}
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
          {narrowed ? t(`${of}.list.noMatchTitle`) : t(`${of}.list.emptyTitle`)}
        </h2>
        <p className="members-card-intro">
          {narrowed ? t(`${of}.list.noMatch`) : t(`${of}.list.empty`)}
        </p>
        {narrowed && (
          <button type="button" className="button-secondary" onClick={clear}>
            {t('sales.list.clear')}
          </button>
        )}
        {!narrowed && (
          <Link to={newDocumentHref(of, workspace)} state={opened} className="button-secondary">
            {t(`${of}.list.addFirst`)}
          </Link>
        )}
      </div>
    );
  }

  return (
    <div className="customers-page">
      {wasDeleted && (
        <p className="form-notice" role="status">
          {t('sales.list.deleted')}
        </p>
      )}

      <div className="customers-tools">
        <div className="customers-search">
          <label className="field-label" htmlFor={`${id}-search`}>
            {t('sales.list.search')}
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
              placeholder={t('sales.list.searchHint')}
              value={typed}
              onChange={(event) => setTyped(event.target.value)}
            />
          </div>
        </div>
        <Link
          to={newDocumentHref(of, workspace)}
          state={opened}
          className="button-primary customers-add"
        >
          <Plus className="button-icon" aria-hidden="true" />
          {t(`${of}.list.add`)}
        </Link>
      </div>

      <div
        className="customers-filters quotes-filters"
        role="group"
        aria-label={t('sales.list.filters')}
      >
        <SelectField<Status>
          id={`${id}-status`}
          label={t('sales.list.status')}
          value={view.status ?? ''}
          placeholder={t('sales.list.everyStatus')}
          options={statuses.map((value) => ({ value, label: statusName(value) }))}
          onChange={(chosen) => filter({ status: chosen === '' ? null : chosen })}
        />
        <SelectField<string>
          id={`${id}-year`}
          label={t('sales.list.year')}
          value={view.year === null ? '' : String(view.year)}
          placeholder={t('sales.list.everyYear')}
          options={yearsOf(page?.years, view.year).map((year) => ({
            value: String(year),
            label: String(year),
          }))}
          onChange={(chosen) => filter({ year: chosen === '' ? null : Number(chosen) })}
        />
        <CustomerPicker
          id={`${id}-customer`}
          apiBase={apiBase}
          label={t('sales.list.customer')}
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
        aria-label={t(`${of}.list.label`)}
        aria-busy={status === 'loading'}
      >
        <p className="log-summary" role="status">
          {page !== undefined && status !== 'failed' && total > 0
            ? t(`${of}.list.total`, { total: number.format(total) })
            : ''}
        </p>
        {results()}
      </section>
    </div>
  );
}

function Row({
  item: { number, customerName, reference, datedOn, total },
  href,
  state,
  status,
  until,
}: {
  item: ListItem;
  href: string;
  state: DocumentState;
  status: ReactNode;
  until: string | null;
}) {
  const { t } = useTranslation();
  const { language } = usePreferences();
  const { session } = useSession();
  return (
    <tr className="customers-row" role="row">
      <td className="quotes-number" role="cell">
        {/* The link covers the row, so a tap anywhere on it opens the document. */}
        <Link to={href} state={state} className="customers-link">
          {number === null ? t('sales.list.noNumber') : <bdi dir="ltr">{number}</bdi>}
        </Link>
      </td>
      <td className="quotes-customer" role="cell">
        {customerName === null ? (
          <span className="staff-empty">{t('sales.list.noCustomer')}</span>
        ) : (
          <bdi>{customerName}</bdi>
        )}
        {reference !== null && (
          <span className="customers-sub">
            <bdi>{reference}</bdi>
          </span>
        )}
      </td>
      <td className="quotes-date" role="cell">
        {formatDay(datedOn, language, 'medium')}
        {until !== null && <span className="customers-sub">{until}</span>}
      </td>
      <td className="quotes-status" role="cell">
        {status}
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
