// The list of quotes and the one of invoices (SPEC-sales §14, §16, T42, T43): a table on wide screens
// and one card per document on phones, from the same markup.
// - The filters and the page are in the address (list-view.ts). What's searched for isn't, since
//   it's often a customer's name: it stays in the history's own state.
// - The server searches, sorts and counts, newest first; the page shows 50 at a time.
// - Whoever may open these pages may also change what's on them: Owners and Managers (ModuleGate).
import { FileText, Plus } from 'lucide-react';
import { useCallback, useEffect, useId, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useParams } from 'react-router';
import { formatMoney } from '../../../shared/sales/amounts.ts';
import { documentPageSize, type DocumentPage } from '../../../shared/sales/document.ts';
import { SelectField } from '../../components/ui/fields.tsx';
import { Pager } from '../../components/ui/Pager.tsx';
import { SearchField } from '../../components/ui/SearchField.tsx';
import { useSearchedList } from '../../components/useSearchedList.ts';
import { api } from '../../lib/api.ts';
import { formatDay } from '../../lib/dates.ts';
import { usePreferences } from '../../lib/PreferencesProvider.tsx';
import { CustomerPicker } from '../customers/CustomerPicker.tsx';
import { useSession } from '../identity/session.tsx';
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
  const location = useLocation();
  const id = useId();
  const apiBase = `/api/c/${encodeURIComponent(workspace)}`;

  const { deleted } = (location.state ?? {}) as ListState;
  const [wasDeleted] = useState(deleted === true);
  const [typedCustomer, setTypedCustomer] = useState('');

  const viewOf = useCallback((query: string) => listViewOf(query, statuses), [statuses]);
  const find = useCallback(
    (view: ListView<Status>, search: string) =>
      api.post<DocumentPage<Item>>(`${apiBase}/${of}/search`, { ...view, search }),
    [apiBase, of],
  );
  const {
    view,
    search,
    found: page,
    status,
    retry,
    typed,
    setTyped,
    show,
    filter,
    turnTo,
    list,
    opened,
  } = useSearchedList({ find, pageSize: documentPageSize, viewOf, queryOf: listQueryOf });

  const title = t(`platform.modules.${of}.title`);
  useEffect(() => {
    document.title = `${title} · ${t('platform.app.name')}`;
  }, [title, t]);

  const { language } = usePreferences();
  const number = new Intl.NumberFormat(language);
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
          <button type="button" className="button-secondary" onClick={retry}>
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
        <SearchField
          id={`${id}-search`}
          label={t('sales.list.search')}
          placeholder={t('sales.list.searchHint')}
          value={typed}
          onChange={setTyped}
        />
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
