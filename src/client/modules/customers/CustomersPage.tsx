// The customer list (SPEC-customers §4, §10, T32), at /c/<workspace>/customers: a table on wide
// screens and one card per customer on phones, from the same markup.
// - The filters, sorting and page are in the address (list-view.ts). What's searched for isn't,
//   since it's often a person's name: it stays in the history's own state, so the back button and
//   a customer's "back to the list" still find it.
// - The server searches, sorts and counts; the page shows 50 at a time.
import { ChevronLeft, ChevronRight, Plus, Search, Users } from 'lucide-react';
import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import {
  customerPageSize,
  tagKey,
  type CustomerKind,
  type CustomerListItem,
  type CustomerPage,
  type CustomerTag,
  type CustomerTags,
} from '../../../shared/customers/customer.ts';
import { can } from '../../../shared/identity/permissions.ts';
import { SelectField } from '../../components/ui/fields.tsx';
import { ApiError, api } from '../../lib/api.ts';
import { usePreferences } from '../../lib/PreferencesProvider.tsx';
import { loginHref } from '../identity/paths.ts';
import { useSession, type LoginState } from '../identity/session.tsx';
import {
  firstView,
  isNarrowed,
  queryOf,
  sortChoices,
  sortingOf,
  viewOf,
  type ListView,
  type SortChoice,
} from './list-view.ts';
import { customerHref, newCustomerHref, type CustomersState, type CustomerState } from './paths.ts';

/** Long enough that a word being typed is one search, short enough to feel immediate. */
const searchDelayMs = 300;
const maxSearch = 100;
/** Tags shown per customer in the list; the rest are counted. */
const shownTags = 3;

export default function CustomersPage() {
  const { t } = useTranslation();
  const { language } = usePreferences();
  const { session } = useSession();
  const { workspace = '' } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const id = useId();
  const apiBase = `/api/c/${encodeURIComponent(workspace)}`;
  const canManage = can(session.role, 'customers:manage');

  const query = location.search;
  const view = useMemo(() => viewOf(query), [query]);
  const { search = '', deleted } = (location.state ?? {}) as CustomersState;

  const [page, setPage] = useState<CustomerPage | undefined>();
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [attempt, setAttempt] = useState(0);
  const [tags, setTags] = useState<readonly CustomerTag[]>([]);
  const [typed, setTyped] = useState(search);
  const [deletedName] = useState(deleted);
  // What this page last searched for. Anything else in the history came from the back button.
  const searched = useRef(search);
  // Counts up with every list asked for, so a slow answer to an earlier one is dropped.
  const listNumber = useRef(0);
  const list = useRef<HTMLElement>(null);

  const title = t('platform.modules.customers.title');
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
    (next: ListView, nextSearch: string, { push = false } = {}) => {
      searched.current = nextSearch;
      void navigate(
        { search: queryOf(next) },
        { replace: !push, state: { search: nextSearch } satisfies CustomersState },
      );
    },
    [navigate],
  );

  // "<name> was deleted" is said once: going back or reloading doesn't say it again.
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
      .post<CustomerPage>(`${apiBase}/customers/search`, { ...view, search, language })
      .then((found) => {
        if (number !== listNumber.current) return;
        const last = Math.max(1, Math.ceil(found.total / customerPageSize));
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
  }, [apiBase, view, search, language, attempt, show, sessionEnded]);

  // Without the tags, the filter offers only "All tags".
  useEffect(() => {
    api
      .get<CustomerTags>(`${apiBase}/customers/tags`)
      .then((found) => setTags(found.tags))
      .catch(() => undefined);
  }, [apiBase]);

  const number = new Intl.NumberFormat(language);
  const filter = (change: Partial<ListView>) => show({ ...view, ...change, page: 1 }, typed.trim());
  const turnTo = (next: number) => {
    show({ ...view, page: next }, search, { push: true });
    list.current?.focus();
  };

  const tagOptions = tags
    .map(({ tag, active, archived }) => ({ tag, count: view.archived ? archived : active }))
    .filter(({ count }) => count > 0)
    .sort((a, b) => a.tag.localeCompare(b.tag, language))
    .map(({ tag, count }) => ({
      value: tag,
      label: t('customers.list.tagCount', { tag, count: number.format(count) }),
    }));
  // The address can hold a tag in other capitals, or one that nobody here has.
  let chosenTag = view.tag ?? '';
  if (chosenTag !== '') {
    const known = tagOptions.find(({ value }) => tagKey(value) === tagKey(chosenTag));
    if (known === undefined) tagOptions.unshift({ value: chosenTag, label: chosenTag });
    else chosenTag = known.value;
  }

  const opened: CustomerState = { list: { query, search } };
  const total = page?.total ?? 0;

  function results(): ReactNode {
    if (status === 'failed') {
      return (
        <div className="card customers-none">
          <p className="members-intro">{t('customers.list.failed')}</p>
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
          {t('customers.list.loading')}
        </p>
      );
    }
    if (page.items.length === 0) return nothing();
    return (
      <>
        <table className="customers-table" aria-label={t('customers.list.label')} role="table">
          <thead role="rowgroup">
            <tr className="customers-row customers-head" role="row">
              {(['name', 'contact', 'city', 'tags'] as const).map((column) => (
                <th key={column} role="columnheader" scope="col">
                  {t(`customers.list.${column}`)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody role="rowgroup">
            {page.items.map((customer) => (
              <CustomerRow
                key={customer.id}
                customer={customer}
                href={customerHref(workspace, customer.id)}
                state={opened}
              />
            ))}
          </tbody>
        </table>
        {total > customerPageSize && (
          <nav className="customers-pages" aria-label={t('customers.list.pages')}>
            <button
              type="button"
              className="button-secondary"
              disabled={view.page <= 1}
              onClick={() => turnTo(view.page - 1)}
            >
              <ChevronLeft className="button-icon icon-directional" aria-hidden="true" />
              {t('customers.list.previous')}
            </button>
            <p className="log-summary">
              {t('customers.list.range', {
                from: number.format((page.page - 1) * customerPageSize + 1),
                to: number.format((page.page - 1) * customerPageSize + page.items.length),
                total: number.format(total),
              })}
            </p>
            <button
              type="button"
              className="button-secondary"
              disabled={view.page * customerPageSize >= total}
              onClick={() => turnTo(view.page + 1)}
            >
              {t('customers.list.next')}
              <ChevronRight className="button-icon icon-directional" aria-hidden="true" />
            </button>
          </nav>
        )}
      </>
    );
  }

  function nothing(): ReactNode {
    if (isNarrowed(view, search)) {
      return (
        <Nothing title={t('customers.list.noMatchTitle')} text={t('customers.list.noMatch')}>
          <button
            type="button"
            className="button-secondary"
            onClick={() => {
              setTyped('');
              show({ ...view, kind: null, tag: null, page: 1 }, '');
            }}
          >
            {t('customers.list.clear')}
          </button>
        </Nothing>
      );
    }
    if (view.archived) {
      return (
        <Nothing title={t('customers.list.noArchivedTitle')} text={t('customers.list.noArchived')}>
          <button
            type="button"
            className="button-secondary"
            onClick={() => filter({ archived: false })}
          >
            {t('customers.list.showActive')}
          </button>
        </Nothing>
      );
    }
    return (
      <Nothing
        title={t('customers.list.emptyTitle')}
        text={
          canManage
            ? t('customers.list.emptyManage', { company: session.workspace.name })
            : t('customers.list.emptyRead')
        }
      >
        {canManage && (
          <Link to={newCustomerHref(workspace)} state={opened} className="button-secondary">
            {t('customers.list.addFirst')}
          </Link>
        )}
      </Nothing>
    );
  }

  return (
    <div className="customers-page">
      {deletedName !== undefined && (
        <p className="form-notice" role="status">
          {t('customers.list.deleted', { name: deletedName })}
        </p>
      )}

      <div className="customers-tools">
        <div className="customers-search">
          <label className="field-label" htmlFor={`${id}-search`}>
            {t('customers.list.search')}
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
              placeholder={t('customers.list.searchHint')}
              value={typed}
              onChange={(event) => setTyped(event.target.value)}
            />
          </div>
        </div>
        {canManage && (
          <Link
            to={newCustomerHref(workspace)}
            state={opened}
            className="button-primary customers-add"
          >
            <Plus className="button-icon" aria-hidden="true" />
            {t('customers.list.add')}
          </Link>
        )}
      </div>

      <div className="customers-filters" role="group" aria-label={t('customers.list.filters')}>
        <SelectField<CustomerKind>
          id={`${id}-kind`}
          label={t('customers.list.kind')}
          value={view.kind ?? ''}
          placeholder={t('customers.list.everyKind')}
          options={[
            { value: 'person', label: t('customers.list.people') },
            { value: 'company', label: t('customers.list.companies') },
          ]}
          onChange={(kind) => filter({ kind: kind === '' ? null : kind })}
        />
        <SelectField<string>
          id={`${id}-tag`}
          label={t('customers.list.tag')}
          value={chosenTag}
          placeholder={t('customers.list.everyTag')}
          options={tagOptions}
          onChange={(tag) => filter({ tag: tag === '' ? null : tag })}
        />
        <SelectField<'active' | 'archived'>
          id={`${id}-status`}
          label={t('customers.list.status')}
          value={view.archived ? 'archived' : 'active'}
          options={[
            { value: 'active', label: t('customers.list.active') },
            { value: 'archived', label: t('customers.list.archived') },
          ]}
          onChange={(chosen) => filter({ archived: chosen === 'archived' })}
        />
        <SelectField<SortChoice>
          id={`${id}-sort`}
          label={t('customers.list.sort')}
          value={`${view.sort}-${view.direction}`}
          options={sortChoices.map((value) => ({
            value,
            label: t(`customers.list.sorts.${value}`),
          }))}
          onChange={(choice) =>
            filter(sortingOf(choice === '' ? `${firstView.sort}-${firstView.direction}` : choice))
          }
        />
      </div>

      <section
        ref={list}
        tabIndex={-1}
        className="customers-results"
        aria-label={t('customers.list.label')}
        aria-busy={status === 'loading'}
      >
        <p className="log-summary" role="status">
          {page !== undefined && status !== 'failed' && total > 0
            ? t('customers.list.total', { total: number.format(total) })
            : ''}
        </p>
        {results()}
      </section>
    </div>
  );
}

function CustomerRow({
  customer,
  href,
  state,
}: {
  customer: CustomerListItem;
  href: string;
  state: CustomerState;
}) {
  const { t } = useTranslation();
  const more = customer.tags.length - shownTags;
  return (
    <tr className="customers-row" role="row">
      <td className="customers-name" role="cell">
        {/* The link covers the row, so a tap anywhere on it opens the customer. */}
        <Link to={href} state={state} className="customers-link">
          <bdi>{customer.name}</bdi>
        </Link>
        {customer.contactPerson !== null && (
          <span className="customers-sub">
            <bdi>{customer.contactPerson}</bdi>
          </span>
        )}
      </td>
      <td className="customers-contact" role="cell">
        {customer.email !== null && <bdi dir="ltr">{customer.email}</bdi>}
        {customer.phone !== null && (
          <span className="customers-sub">
            <bdi dir="ltr">{customer.phone}</bdi>
          </span>
        )}
      </td>
      <td className="customers-city" role="cell">
        {customer.city !== null && <bdi>{customer.city}</bdi>}
      </td>
      <td className="customers-tags" role="cell">
        {customer.tags.length > 0 && (
          <ul className="tag-list">
            {customer.tags.slice(0, shownTags).map((tag) => (
              <li key={tag} className="member-tag">
                <bdi>{tag}</bdi>
              </li>
            ))}
            {more > 0 && (
              <li className="customers-sub">{t('customers.list.moreTags', { count: more })}</li>
            )}
          </ul>
        )}
      </td>
    </tr>
  );
}

function Nothing({ title, text, children }: { title: string; text: string; children?: ReactNode }) {
  return (
    <div className="card customers-none">
      <Users className="customers-none-icon" aria-hidden="true" />
      <h2 className="members-card-title">{title}</h2>
      <p className="members-card-intro">{text}</p>
      {children}
    </div>
  );
}
