// One customer (SPEC-customers §7, §10, T32), at /c/<workspace>/customers/<id>: their details with
// links to write and call, their tags, what can be done, and two tabs: the notes about them (T33),
// and everything that has happened with them (T55), which is a page of insights at …/<id>/history.
// - Archiving hides them from the list; an archived customer can only be read until they're
//   restored.
// - The Owner can also export their data and delete them. The export needs a fresh code (ADM-2),
//   asked for here when the server wants one.
// The buttons follow the role, and the server checks every action again (ADM-1).
import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  Download,
  Ellipsis,
  Pencil,
  Trash2,
} from 'lucide-react';
import { Suspense, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useNavigate, useOutlet, useParams } from 'react-router';
import { addressLines, countryName } from '../../../shared/customers/address.ts';
import type { Customer, CustomerStatus } from '../../../shared/customers/customer.ts';
import { can } from '../../../shared/identity/permissions.ts';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../../components/ui/dropdown-menu.tsx';
import { IconButton } from '../../components/ui/icon-button.tsx';
import { ApiError, api } from '../../lib/api.ts';
import { telOf } from '../../lib/phone.ts';
import { usePreferences } from '../../lib/PreferencesProvider.tsx';
import { minutesAndSeconds } from '../identity/countdown.ts';
import { useSession, useSessionEnded } from '../identity/session.tsx';
import { downloadExport } from '../privacy/download.ts';
import { mailtoOf } from '../privacy/paths.ts';
import { ReauthPrompt } from '../privacy/ReauthPrompt.tsx';
import { CustomerNotes } from './CustomerNotes.tsx';
import { firstView, queryOf } from './list-view.ts';
import {
  customerHistoryHref,
  customerHref,
  customersHref,
  deleteCustomerHref,
  editCustomerHref,
  type CustomersState,
  type CustomerState,
  type CustomerTab,
} from './paths.ts';

/** Where numbers can be checked by hand; the app never asks it itself (§5). */
const viesUrl = 'https://ec.europa.eu/taxation_customs/vies/';

type Load = 'loading' | 'ready' | 'gone' | 'failed';
type Message =
  | { tone: 'notice'; done: 'added' | 'saved' | 'archived' | 'restored' | 'exported' }
  | { tone: 'alert'; problem: 'failed' | 'throttled' }
  | { tone: 'alert'; problem: 'limit'; retryAfterSeconds: number };

export default function CustomerPage() {
  const { t } = useTranslation();
  const { language } = usePreferences();
  const { session } = useSession();
  const { workspace = '', id = '' } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const apiBase = `/api/c/${encodeURIComponent(workspace)}`;
  const path = `${apiBase}/customers/${encodeURIComponent(id)}`;
  const { list, done } = (location.state ?? {}) as CustomerState;

  const [load, setLoad] = useState<Load>('loading');
  const [customer, setCustomer] = useState<Customer | undefined>();
  const [attempt, setAttempt] = useState(0);
  const [message, setMessage] = useState<Message | undefined>(
    done === undefined ? undefined : { tone: 'notice', done },
  );
  const [busy, setBusy] = useState<'status' | 'export' | undefined>();
  const [askingCode, setAskingCode] = useState(false);
  const messageBox = useRef<HTMLParagraphElement>(null);
  // Counts up when the code prompt has gone: the message takes focus instead.
  const [focusMessage, setFocusMessage] = useState(0);

  const canManage = can(session.role, 'customers:manage');
  const canExport = can(session.role, 'privacy:export');
  const canDelete = can(session.role, 'privacy:delete');

  const sessionEnded = useSessionEnded();

  const gone = useCallback(() => setLoad('gone'), []);
  // The history, when the address names it; the notes otherwise.
  const history = useOutlet({ onGone: gone } satisfies CustomerTab);
  const tab = history === null ? 'notes' : 'history';

  const customerName = customer?.name ?? t('platform.modules.customers.title');
  const pageName =
    tab === 'notes' ? customerName : `${t('customers.tabs.history')} · ${customerName}`;
  useEffect(() => {
    document.title = `${pageName} · ${t('platform.app.name')}`;
  }, [pageName, t]);

  useEffect(() => {
    let current = true;
    setLoad('loading');
    setCustomer(undefined);
    api
      .get<Customer>(path)
      .then((found) => {
        if (!current) return;
        setCustomer(found);
        setLoad('ready');
      })
      .catch((error: unknown) => {
        if (!current) return;
        const status = error instanceof ApiError ? error.status : 0;
        if (status === 401) sessionEnded();
        // 422: an address that isn't a customer's at all.
        else setLoad(status === 404 || status === 422 ? 'gone' : 'failed');
      });
    return () => {
      current = false;
    };
  }, [path, attempt, sessionEnded]);

  // "Saved" is said once: going back or reloading doesn't say it again.
  useEffect(() => {
    if (done === undefined) return;
    void navigate(location.pathname, {
      replace: true,
      state: (list === undefined ? {} : { list }) satisfies CustomerState,
    });
  }, [done, list, location.pathname, navigate]);

  useEffect(() => {
    if (focusMessage > 0) messageBox.current?.focus();
  }, [focusMessage]);

  const back = (
    <Link
      to={`${customersHref(workspace)}${list?.query ?? ''}`}
      state={{ search: list?.search ?? '' } satisfies CustomersState}
      className="text-link privacy-back"
    >
      <ArrowLeft className="button-icon" aria-hidden="true" />
      {t('customers.back')}
    </Link>
  );

  if (load === 'loading' && customer === undefined) {
    return (
      <p className="page-loading" role="status">
        {t('customers.detail.loading')}
      </p>
    );
  }
  if (customer === undefined || load === 'gone' || load === 'failed') {
    return (
      <section className="card members-blocked" aria-labelledby="customer-blocked">
        <h2 id="customer-blocked" className="members-title">
          {load === 'failed' ? t('customers.detail.failedTitle') : t('customers.detail.goneTitle')}
        </h2>
        <p className="members-intro">
          {load === 'failed' ? t('customers.detail.failed') : t('customers.detail.gone')}
        </p>
        <div className="button-row">
          {load === 'failed' && (
            <button
              type="button"
              className="button-secondary"
              onClick={() => setAttempt((count) => count + 1)}
            >
              {t('identity.twoFactor.retry')}
            </button>
          )}
          {back}
        </div>
      </section>
    );
  }

  const { name, archivedAt } = customer;

  function refused(error: unknown): void {
    if (error instanceof ApiError && error.status === 401) sessionEnded();
    else if (error instanceof ApiError && error.status === 404) setLoad('gone');
    else if (error instanceof ApiError && error.status === 429) {
      setMessage({
        tone: 'alert',
        problem: 'limit',
        retryAfterSeconds: error.retryAfterSeconds ?? 60,
      });
    } else setMessage({ tone: 'alert', problem: 'failed' });
  }

  async function change(status: CustomerStatus): Promise<void> {
    if (busy !== undefined) return;
    setMessage(undefined);
    setBusy('status');
    try {
      setCustomer(await api.post<Customer>(`${path}/status`, { status }));
      setMessage({ tone: 'notice', done: status === 'archived' ? 'archived' : 'restored' });
    } catch (error) {
      refused(error);
    } finally {
      setBusy(undefined);
    }
  }

  async function exportData(): Promise<void> {
    if (busy !== undefined) return;
    const afterCode = askingCode;
    setMessage(undefined);
    setBusy('export');
    try {
      await downloadExport(apiBase, { scope: 'customer', customerId: id, language });
      setAskingCode(false);
      setMessage({ tone: 'notice', done: 'exported' });
      if (afterCode) setFocusMessage((count) => count + 1);
    } catch (error) {
      if (error instanceof ApiError && error.code === 'REAUTH_REQUIRED') setAskingCode(true);
      else {
        setAskingCode(false);
        refused(error);
      }
    } finally {
      setBusy(undefined);
    }
  }

  function textOf(shown: Message): string {
    if (shown.tone === 'alert') {
      if (shown.problem === 'limit') {
        return t('privacy.erase.limit', { time: minutesAndSeconds(shown.retryAfterSeconds) });
      }
      return shown.problem === 'throttled'
        ? t('identity.twoFactor.reauth.throttled')
        : t('customers.detail.actionFailed');
    }
    return {
      added: t('customers.detail.wasAdded', { name }),
      saved: t('customers.detail.wasSaved'),
      archived: t('customers.detail.wasArchived', { name }),
      restored: t('customers.detail.wasRestored', { name }),
      exported: t('customers.detail.exported', { name }),
    }[shown.done];
  }

  const day = (iso: string) =>
    new Intl.DateTimeFormat(language, { dateStyle: 'long' }).format(new Date(iso));
  const address = addressLines(customer);
  const { contactPerson, email, phone, vatId } = customer;
  const opened: CustomerState = list === undefined ? {} : { list };

  return (
    <div className="members-page customer-page">
      <div className="customer-header">
        <div className="customer-who">
          {back}
          <h2 className="members-title customer-title">
            <bdi>{name}</bdi>
          </h2>
          <p className="customer-kind">
            {t(`customers.kinds.${customer.kind}`)}
            {archivedAt !== null && (
              <span className="member-tag" data-tone="warning">
                {t('customers.archived')}
              </span>
            )}
          </p>
        </div>
        {canManage && (
          <div className="customer-actions">
            {archivedAt === null && (
              <Link
                to={editCustomerHref(workspace, id)}
                state={opened}
                className="button-secondary"
              >
                <Pencil className="button-icon" aria-hidden="true" />
                {t('customers.detail.edit')}
              </Link>
            )}
            <button
              type="button"
              className="button-secondary"
              aria-busy={busy === 'status'}
              onClick={() => void change(archivedAt === null ? 'archived' : 'active')}
            >
              {archivedAt === null ? (
                <Archive className="button-icon" aria-hidden="true" />
              ) : (
                <ArchiveRestore className="button-icon" aria-hidden="true" />
              )}
              {archivedAt === null ? t('customers.detail.archive') : t('customers.detail.restore')}
            </button>
            {(canExport || canDelete) && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <IconButton label={t('customers.detail.more', { name })}>
                    <Ellipsis className="size-5" aria-hidden="true" />
                  </IconButton>
                </DropdownMenuTrigger>
                <DropdownMenuContent>
                  {canExport && (
                    <DropdownMenuItem onSelect={() => void exportData()}>
                      <Download className="menu-item-icon" aria-hidden="true" />
                      {t('customers.detail.export')}
                    </DropdownMenuItem>
                  )}
                  {canExport && canDelete && <DropdownMenuSeparator />}
                  {canDelete && (
                    <DropdownMenuItem
                      className="menu-item-danger"
                      onSelect={() => void navigate(deleteCustomerHref(workspace, id))}
                    >
                      <Trash2 className="menu-item-icon" aria-hidden="true" />
                      {t('customers.detail.delete')}
                    </DropdownMenuItem>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
        )}
      </div>

      {message !== undefined && (
        <p
          ref={messageBox}
          tabIndex={-1}
          className={message.tone === 'alert' ? 'form-alert' : 'form-notice'}
          role={message.tone === 'alert' ? 'alert' : 'status'}
        >
          {textOf(message)}
        </p>
      )}

      {askingCode && (
        <section className="card members-card" aria-label={t('customers.detail.export')}>
          <ReauthPrompt
            apiBase={apiBase}
            intro={t('customers.detail.exportReauth', { name })}
            onConfirmed={exportData}
            onCancel={() => setAskingCode(false)}
            onProblem={(problem) => setMessage({ tone: 'alert', problem })}
            onSessionEnded={sessionEnded}
          />
        </section>
      )}

      <section className="card members-card" aria-labelledby="customer-contact">
        <h3 id="customer-contact" className="members-card-title">
          {t('customers.detail.contactTitle')}
        </h3>
        {archivedAt !== null && (
          <p className="members-card-intro">
            {t('customers.detail.archivedOn', { date: day(archivedAt) })}
          </p>
        )}
        <dl className="customer-details">
          {contactPerson !== null && (
            <Detail term={t('customers.form.contactPerson')}>
              <bdi>{contactPerson}</bdi>
            </Detail>
          )}
          {email !== null && (
            <Detail term={t('customers.form.email')}>
              <a className="customer-link" href={mailtoOf(email)}>
                <bdi dir="ltr">{email}</bdi>
              </a>
            </Detail>
          )}
          {phone !== null && (
            <Detail term={t('customers.form.phone')}>
              <a className="customer-link" href={telOf(phone)}>
                <bdi dir="ltr">{phone}</bdi>
              </a>
            </Detail>
          )}
          {address.length > 0 ? (
            <Detail term={t('customers.detail.address')}>
              {address.map((line, index) => (
                // The lines never move, so their place names them.
                <span key={index} className="customer-address-line">
                  <bdi>{line}</bdi>
                </span>
              ))}
              <span className="customer-address-line">
                {countryName(customer.country, language)}
              </span>
            </Detail>
          ) : (
            <Detail term={t('customers.detail.country')}>
              {countryName(customer.country, language)}
            </Detail>
          )}
          {vatId !== undefined && vatId !== null && (
            <Detail term={t('customers.form.vatId')}>
              <bdi dir="ltr" className="customer-vat-id">
                {vatId}
              </bdi>
              <a
                className="customer-link customer-vies"
                href={viesUrl}
                target="_blank"
                rel="noreferrer"
              >
                {t('customers.detail.checkVatId')}
              </a>
            </Detail>
          )}
          {customer.tags.length > 0 && (
            <Detail term={t('customers.detail.tagsTitle')}>
              <ul className="tag-list">
                {customer.tags.map((tag) => (
                  <li key={tag}>
                    <Link
                      className="member-tag tag-link"
                      to={`${customersHref(workspace)}${queryOf({ ...firstView, tag, archived: archivedAt !== null })}`}
                    >
                      <bdi>{tag}</bdi>
                    </Link>
                  </li>
                ))}
              </ul>
            </Detail>
          )}
        </dl>
        <p className="customer-dates">
          <span>{t('customers.detail.added', { date: day(customer.createdAt) })}</span>
          {customer.updatedAt !== customer.createdAt && (
            <span>{t('customers.detail.changed', { date: day(customer.updatedAt) })}</span>
          )}
        </p>
      </section>

      <nav className="staff-tabs" aria-label={t('customers.tabs.label')}>
        {(
          [
            ['notes', customerHref(workspace, id)],
            ['history', customerHistoryHref(workspace, id)],
          ] as const
        ).map(([of, to]) => (
          <Link
            key={of}
            to={to}
            state={opened}
            className="staff-tab"
            aria-current={of === tab ? 'page' : undefined}
          >
            {t(`customers.tabs.${of}`)}
          </Link>
        ))}
      </nav>

      {history === null ? (
        <CustomerNotes
          key={path}
          path={path}
          archived={archivedAt !== null}
          canManage={canManage}
          onSessionEnded={sessionEnded}
          onGone={gone}
        />
      ) : (
        <Suspense fallback={<p className="page-loading">{t('platform.app.loading')}</p>}>
          {history}
        </Suspense>
      )}
    </div>
  );
}

function Detail({ term, children }: { term: string; children: ReactNode }) {
  return (
    <div className="customer-detail">
      <dt>{term}</dt>
      <dd>{children}</dd>
    </div>
  );
}
