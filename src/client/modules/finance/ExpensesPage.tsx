// The list of expenses, at /c/<workspace>/expenses (SPEC-finance §9, §14, T50): a table on wide screens
// and one card for each on phones, from the same markup.
// - Owners and Managers start with what waits for them, and an Employee with their own: the server
//   gives an Employee nothing else.
// - The filters and the page are in the address (expense-view.ts), and what's searched for isn't: it
//   can be a supplier's name (LOG-2).
// - The sum is of everything that matches. With "To pay back" and a person, that's one bank transfer.
import { Plus, ReceiptText } from 'lucide-react';
import { useCallback, useEffect, useId, useMemo, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useParams } from 'react-router';
import {
  earliestExpenseDay,
  expenseFilters,
  expensePageSize,
  type ExpenseBasis,
  type ExpenseFilter,
  type ExpenseListItem,
  type ExpensePage,
} from '../../../shared/finance/expense.ts';
import { dayIn } from '../../../shared/days.ts';
import { can } from '../../../shared/identity/permissions.ts';
import { getJurisdiction } from '../../../shared/jurisdiction/index.ts';
import { formatMoney } from '../../../shared/sales/amounts.ts';
import { SelectField } from '../../components/ui/fields.tsx';
import { Pager } from '../../components/ui/Pager.tsx';
import { SearchField } from '../../components/ui/SearchField.tsx';
import { useLoaded } from '../../components/useLoaded.tsx';
import { useSearchedList } from '../../components/useSearchedList.ts';
import { apart, asWritten } from '../../lib/apart.ts';
import { api } from '../../lib/api.ts';
import { formatDay } from '../../lib/dates.ts';
import { usePreferences } from '../../lib/PreferencesProvider.tsx';
import { useSession } from '../identity/session.tsx';
import { Money } from '../sales/Money.tsx';
import {
  everything,
  expenseQueryOf,
  expenseViewOf,
  isNarrowed,
  monthsToChoose,
  type ExpenseView,
} from './expense-view.ts';
import { ExpenseTabs } from './ExpenseTabs.tsx';
import { ExpenseTags } from './ExpenseTags.tsx';
import { expenseHref, newExpenseHref, type ExpensesState, type ExpenseState } from './paths.ts';

export default function ExpensesPage() {
  const { t } = useTranslation();
  const { language } = usePreferences();
  const { session } = useSession();
  const { workspace = '' } = useParams();
  const { deleted } = (useLocation().state ?? {}) as ExpensesState;
  const [wasDeleted] = useState(deleted === true);
  const id = useId();
  const apiBase = `/api/c/${encodeURIComponent(workspace)}`;
  const { country, name: company } = session.workspace;
  const approves = can(session.role, 'expenses:approve');

  const viewOf = useCallback((query: string) => expenseViewOf(query, approves), [approves]);
  const queryOf = useCallback((view: ExpenseView) => expenseQueryOf(view, approves), [approves]);
  const find = useCallback(
    (view: ExpenseView, search: string) =>
      api.post<ExpensePage>(`${apiBase}/expenses/search`, { ...view, search }),
    [apiBase],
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
  } = useSearchedList({ find, pageSize: expensePageSize, viewOf, queryOf });
  // For the names in the filter. Without them it offers only everyone.
  const { data: basis } = useLoaded<ExpenseBasis>(`${apiBase}/expenses/basis`);

  const title = t('platform.modules.expenses.title');
  useEffect(() => {
    document.title = `${title} · ${t('platform.app.name')}`;
  }, [title, t]);

  const months = useMemo(() => {
    const today = dayIn(getJurisdiction(country).timeZone, new Date());
    const name = new Intl.DateTimeFormat(language, {
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    });
    return monthsToChoose(today, earliestExpenseDay(country, today), view.month).map((month) => ({
      value: month,
      label: name.format(new Date(`${month}-01T00:00:00Z`)),
    }));
  }, [country, language, view.month]);

  const people = (basis?.people ?? []).map(({ id: value, name }) => ({ value, label: name }));
  const { person } = view;
  // The address can name someone who isn't there any more.
  if (person !== null && !people.some(({ value }) => value === person)) {
    const name = page?.person?.id === person ? page.person.name : '…';
    people.push({ value: person, label: name });
  }

  const total = page?.total ?? 0;
  const number = new Intl.NumberFormat(language);

  function results(): ReactNode {
    if (status === 'failed') {
      return (
        <div className="card customers-none">
          <p className="members-intro">{t('expenses.list.failed')}</p>
          <button type="button" className="button-secondary" onClick={retry}>
            {t('identity.twoFactor.retry')}
          </button>
        </div>
      );
    }
    if (page === undefined) {
      return (
        <p className="page-loading" role="status">
          {t('expenses.list.loading')}
        </p>
      );
    }
    if (page.items.length === 0) return nothing();
    return (
      <>
        <table
          className="customers-table quotes-table expenses-table"
          aria-label={t('expenses.list.label')}
          role="table"
        >
          <thead role="rowgroup">
            <tr className="customers-row customers-head" role="row">
              {(['supplier', 'paidBy', 'date', 'status', 'amount'] as const).map((column) => (
                <th
                  key={column}
                  role="columnheader"
                  scope="col"
                  className={column === 'amount' ? 'quotes-total' : undefined}
                >
                  {t(`expenses.list.${column}`)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody role="rowgroup">
            {page.items.map((item) => (
              <Row
                key={item.id}
                item={item}
                href={expenseHref(workspace, item.id)}
                state={opened}
              />
            ))}
          </tbody>
        </table>
        <Pager
          page={view.page}
          shown={page.items.length}
          total={total}
          pageSize={expensePageSize}
          onTurn={turnTo}
        />
      </>
    );
  }

  function nothing(): ReactNode {
    const showAll = () => {
      setTyped('');
      show(everything, '');
    };
    // Nothing waits: that's good news, and there may be plenty besides.
    if (view.status === 'waiting' && !isNarrowed({ ...view, status: null }, search)) {
      return (
        <Nothing title={t('expenses.list.waitingTitle')} text={t('expenses.list.waiting')}>
          <button type="button" className="button-secondary" onClick={showAll}>
            {t('expenses.list.showAll')}
          </button>
        </Nothing>
      );
    }
    if (isNarrowed(view, search)) {
      return (
        <Nothing title={t('expenses.list.noMatchTitle')} text={t('expenses.list.noMatch')}>
          <button type="button" className="button-secondary" onClick={showAll}>
            {t('sales.list.clear')}
          </button>
        </Nothing>
      );
    }
    return (
      <Nothing
        title={t('expenses.list.emptyTitle')}
        text={
          approves
            ? t('expenses.list.emptyAll', { company })
            : t('expenses.list.emptyOwn', { company })
        }
      >
        <Link to={newExpenseHref(workspace)} state={opened} className="button-secondary">
          {t('expenses.list.addFirst')}
        </Link>
      </Nothing>
    );
  }

  return (
    <div className="customers-page">
      <ExpenseTabs />
      {wasDeleted && (
        <p className="form-notice" role="status">
          {t('expenses.list.deleted')}
        </p>
      )}

      <div className="customers-tools">
        <SearchField
          id={`${id}-search`}
          label={t('sales.list.search')}
          placeholder={t('expenses.list.searchHint')}
          value={typed}
          onChange={setTyped}
        />
        <Link
          to={newExpenseHref(workspace)}
          state={opened}
          className="button-primary customers-add"
        >
          <Plus className="button-icon" aria-hidden="true" />
          {t('expenses.list.add')}
        </Link>
      </div>

      <div
        className="customers-filters"
        role="group"
        aria-label={t('sales.list.filters')}
        data-filters={approves ? '3' : '2'}
      >
        <SelectField<ExpenseFilter>
          id={`${id}-status`}
          label={t('sales.list.status')}
          value={view.status ?? ''}
          placeholder={t('sales.list.everyStatus')}
          options={expenseFilters.map((value) => ({
            value,
            label: t(`expenses.statuses.${value}`),
          }))}
          onChange={(chosen) => filter({ status: chosen === '' ? null : chosen })}
        />
        <SelectField<string>
          id={`${id}-month`}
          label={t('expenses.list.month')}
          value={view.month ?? ''}
          placeholder={t('expenses.list.everyMonth')}
          options={months}
          onChange={(chosen) => filter({ month: chosen === '' ? null : chosen })}
        />
        {approves && (
          <SelectField<string>
            id={`${id}-person`}
            label={t('expenses.list.person')}
            value={person ?? ''}
            placeholder={t('expenses.list.everyone')}
            options={people}
            onChange={(chosen) => filter({ person: chosen === '' ? null : chosen })}
          />
        )}
      </div>

      <section
        ref={list}
        tabIndex={-1}
        className="customers-results"
        aria-label={t('expenses.list.label')}
        aria-busy={status === 'loading'}
      >
        <p className="log-summary" role="status">
          {page !== undefined && status !== 'failed' && total > 0
            ? t('expenses.list.total', {
                total: number.format(total),
                sum: apart(formatMoney(page.sum, country, language)),
              })
            : ''}
        </p>
        {results()}
      </section>
    </div>
  );
}

function Nothing({ title, text, children }: { title: string; text: string; children: ReactNode }) {
  return (
    <div className="card customers-none">
      <ReceiptText className="customers-none-icon" aria-hidden="true" />
      <h2 className="members-card-title">{title}</h2>
      <p className="members-card-intro">{text}</p>
      {children}
    </div>
  );
}

function Row({ item, href, state }: { item: ExpenseListItem; href: string; state: ExpenseState }) {
  const { t } = useTranslation();
  const { language } = usePreferences();
  const { session } = useSession();
  const { supplier, paidBy, enteredBy, spentOn, amount } = item;
  // Who entered it is worth a line only when that's someone else than who paid.
  const isOwn = paidBy.payer === 'person' && paidBy.person?.id === enteredBy?.id;
  return (
    <tr className="customers-row" role="row">
      <td className="quotes-number" role="cell">
        {/* The link covers the row, so a tap anywhere on it opens the expense. */}
        <Link to={href} state={state} className="customers-link">
          <bdi>{supplier}</bdi>
        </Link>
      </td>
      <td className="quotes-customer" role="cell">
        {paidBy.payer === 'company' && t('expenses.company')}
        {paidBy.payer === 'person' && (
          <bdi>{paidBy.person?.name ?? t('notifications.formerMember')}</bdi>
        )}
        {!isOwn && (
          <span className="customers-sub">
            {enteredBy === null
              ? t('expenses.list.enteredByFormer')
              : t('expenses.list.enteredBy', { name: asWritten(enteredBy.name) })}
          </span>
        )}
      </td>
      <td className="quotes-date" role="cell">
        {formatDay(spentOn, language, 'medium')}
      </td>
      <td className="quotes-status" role="cell">
        <ExpenseTags expense={item} />
      </td>
      <td className="quotes-total" role="cell">
        <Money>{formatMoney(amount, session.workspace.country, language)}</Money>
      </td>
    </tr>
  );
}
