// The Owner's security log page (SPEC-identity §11, "T24: design", part 2), in the app shell at
// /c/<workspace>/settings/security-log: the company's security events, newest first, 50 at a time,
// filtered by person, event and dates. Read only: the database refuses changes to the log (LOG-4).
// The server decides who may read it (the Owner) and which details each event shows; the page only
// puts them in plain words.
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams } from 'react-router';
import type { MembersInfo } from '../../../shared/identity/members.ts';
import type {
  LogPerson,
  SecurityLogEntry,
  SecurityLogPage as LogPage,
} from '../../../shared/identity/security-log.ts';
import type { SessionRole } from '../../../shared/identity/session.ts';
import type { SecurityEvent } from '../../../shared/security-events.ts';
import { browserOf } from '../../../shared/user-agent.ts';
import { ApiError, api } from '../../lib/api.ts';
import { usePreferences } from '../../lib/PreferencesProvider.tsx';
import { loginHref } from './paths.ts';
import {
  alertKinds,
  exportScopes,
  eventGroups,
  signInMethods,
  windowOf,
  type AlertKind,
  type EventGroup,
  type ExportScopeName,
  type SignInMethod,
} from './security-log-format.ts';
import { useSession, type LoginState } from './session.tsx';

type Load = 'loading' | 'ready' | 'forbidden' | 'failed';

interface Filters {
  person: string;
  event: '' | SecurityEvent;
  /** `YYYY-MM-DD` in the Owner's own time zone, or empty. */
  from: string;
  to: string;
}

const noFilters: Filters = { person: '', event: '', from: '', to: '' };
const roles: readonly string[] = ['owner', 'manager', 'employee'] satisfies SessionRole[];

function queryOf(filters: Filters, before?: string): string {
  const params = new URLSearchParams();
  if (filters.person !== '') params.set('person', filters.person);
  if (filters.event !== '') params.set('event', filters.event);
  const window = windowOf(filters.from, filters.to);
  if (window.from !== undefined) params.set('from', window.from);
  if (window.to !== undefined) params.set('to', window.to);
  if (before !== undefined) params.set('before', before);
  const query = params.toString();
  return query === '' ? '' : `?${query}`;
}

export default function SecurityLogPage() {
  const { t } = useTranslation();
  const { language } = usePreferences();
  const { session } = useSession();
  const { workspace = '' } = useParams();
  const navigate = useNavigate();
  const id = useId();
  const apiBase = `/api/c/${encodeURIComponent(workspace)}`;
  const company = session.workspace.name;

  const [load, setLoad] = useState<Load>('loading');
  const [filters, setFilters] = useState<Filters>(noFilters);
  const [events, setEvents] = useState<SecurityLogEntry[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [people, setPeople] = useState<{ id: string; name: string }[]>([]);
  // A list for other filters is on its way, or didn't come.
  const [listState, setListState] = useState<'ready' | 'loading' | 'failed'>('ready');
  const [older, setOlder] = useState<'idle' | 'loading' | 'failed'>('idle');
  const [attempt, setAttempt] = useState(0);
  // Counts up with every new list, so an answer for filters since changed is dropped.
  const listNumber = useRef(0);
  const list = useRef<HTMLUListElement>(null);
  // The first of the older events just shown: it takes focus, so keyboard and screen reader users
  // carry on reading from there, even when the button that asked for them has gone.
  const firstOlder = useRef<string | undefined>(undefined);

  const datesBackwards = filters.from !== '' && filters.to !== '' && filters.to < filters.from;
  const filtered =
    filters.person !== '' || filters.event !== '' || filters.from !== '' || filters.to !== '';

  const title = t('identity.securityLog.title');
  useEffect(() => {
    document.title = `${title} · ${t('platform.app.name')}`;
  }, [title, t]);

  const sessionEnded = useCallback(() => {
    void navigate(loginHref(workspace), {
      replace: true,
      state: { notice: 'ended', from: window.location.pathname } satisfies LoginState,
    });
  }, [navigate, workspace]);

  // The person filter lists the company's members. Without them, it offers only "Everyone". Asked
  // for once the log has loaded, so someone who may not read it isn't refused twice.
  const ready = load === 'ready';
  useEffect(() => {
    if (!ready) return;
    api
      .get<MembersInfo>(`${apiBase}/members`)
      .then((info) => {
        setPeople(
          info.members
            .map((member) => ({ id: member.userId, name: member.name }))
            .sort((a, b) => a.name.localeCompare(b.name, language)),
        );
      })
      .catch(() => undefined);
  }, [apiBase, language, ready]);

  useEffect(() => {
    if (datesBackwards) return;
    listNumber.current += 1;
    const number = listNumber.current;
    setListState('loading');
    setOlder('idle');
    api
      .get<LogPage>(`${apiBase}/security-log${queryOf(filters)}`)
      .then((page) => {
        if (number !== listNumber.current) return;
        setEvents(page.events);
        setNext(page.next);
        setListState('ready');
        setLoad('ready');
      })
      .catch((error: unknown) => {
        if (number !== listNumber.current) return;
        if (error instanceof ApiError && error.status === 401) sessionEnded();
        else if (error instanceof ApiError && error.status === 403) setLoad('forbidden');
        else {
          // A first load that failed says so in place of the page; later, in place of the list.
          setLoad((current) => (current === 'ready' ? current : 'failed'));
          setListState('failed');
        }
      });
  }, [apiBase, filters, datesBackwards, attempt, sessionEnded]);

  useEffect(() => {
    const first = firstOlder.current;
    if (first === undefined) return;
    firstOlder.current = undefined;
    list.current?.querySelector<HTMLElement>(`[data-event="${first}"]`)?.focus();
  }, [events]);

  async function showOlder() {
    if (next === null || older === 'loading') return;
    const number = listNumber.current;
    setOlder('loading');
    try {
      const page = await api.get<LogPage>(`${apiBase}/security-log${queryOf(filters, next)}`);
      if (number !== listNumber.current) return;
      firstOlder.current = page.events[0]?.id;
      setEvents((current) => [...current, ...page.events]);
      setNext(page.next);
      setOlder('idle');
    } catch (error) {
      if (number !== listNumber.current) return;
      if (error instanceof ApiError && error.status === 401) sessionEnded();
      else setOlder('failed');
    }
  }

  const change = (key: keyof Filters) => (value: string) =>
    setFilters((current) => ({ ...current, [key]: value }));

  const roleName = (value: string | number | undefined) =>
    typeof value === 'string' && roles.includes(value)
      ? t(`identity.account.roles.${value as SessionRole}`)
      : String(value ?? '');
  const timeFormat = new Intl.DateTimeFormat(language, { dateStyle: 'medium', timeStyle: 'short' });

  function who(person: LogPerson | null, kind: 'by' | 'about'): string | undefined {
    if (person === null) return undefined;
    if (person.name === null) {
      return t(
        kind === 'by' ? 'identity.securityLog.byFormer' : 'identity.securityLog.aboutFormer',
        {
          company,
        },
      );
    }
    return t(kind === 'by' ? 'identity.securityLog.by' : 'identity.securityLog.about', {
      name: person.name,
    });
  }

  /** What the event says, one short phrase each: who, whom, and the details it shows. */
  function facts(entry: SecurityLogEntry): { key: string; text: string; ltr?: boolean }[] {
    const out: { key: string; text: string; ltr?: boolean }[] = [];
    const by = who(entry.actor, 'by');
    if (by !== undefined) out.push({ key: 'by', text: by });
    if (entry.subject !== null && entry.subject.id !== entry.actor?.id) {
      const about = who(entry.subject, 'about');
      if (about !== undefined) out.push({ key: 'about', text: about });
    }
    const { alert, email, from, to, role, method, permission, limit, scope, sessionsEnded } =
      entry.details;
    if (alert !== undefined) {
      out.push({
        key: 'alert',
        text: alertKinds.includes(alert as AlertKind)
          ? t(`identity.securityLog.alerts.${alert as AlertKind}`)
          : String(alert),
      });
    }
    if (scope !== undefined) {
      out.push({
        key: 'scope',
        text: exportScopes.includes(scope as ExportScopeName)
          ? t(`identity.securityLog.scopes.${scope as ExportScopeName}`)
          : String(scope),
      });
    }
    if (email !== undefined) out.push({ key: 'email', text: String(email), ltr: true });
    if (from !== undefined && to !== undefined) {
      out.push({
        key: 'roles',
        text: t('identity.securityLog.roleChange', { from: roleName(from), to: roleName(to) }),
      });
    }
    if (role !== undefined) {
      out.push({ key: 'role', text: t('identity.securityLog.asRole', { role: roleName(role) }) });
    }
    if (method !== undefined) {
      out.push({
        key: 'method',
        text: signInMethods.includes(method as SignInMethod)
          ? t(`identity.securityLog.methods.${method as SignInMethod}`)
          : String(method),
      });
    }
    if (permission !== undefined) {
      out.push({
        key: 'permission',
        text: t('identity.securityLog.permission', { permission: String(permission) }),
      });
    }
    if (limit !== undefined) {
      out.push({ key: 'limit', text: t('identity.securityLog.limit', { limit: String(limit) }) });
    }
    if (sessionsEnded !== undefined) {
      out.push({
        key: 'sessions',
        text: t('identity.securityLog.sessionsEnded', { count: Number(sessionsEnded) }),
      });
    }
    return out;
  }

  function browserText(userAgent: string): string {
    const named = browserOf(userAgent);
    if (named === undefined) {
      return userAgent === '' ? t('identity.securityLog.unknownBrowser') : userAgent.slice(0, 60);
    }
    return named.system === undefined
      ? named.browser
      : t('identity.securityLog.browserOn', { browser: named.browser, system: named.system });
  }

  if (load === 'loading') {
    return (
      <p className="page-loading" role="status">
        {t('identity.securityLog.loading')}
      </p>
    );
  }

  if (load === 'forbidden' || load === 'failed') {
    const forbidden = load === 'forbidden';
    return (
      <section className="card members-blocked" aria-labelledby={`${id}-blocked`}>
        <h2 id={`${id}-blocked`} className="members-title">
          {forbidden ? t('identity.securityLog.ownerOnlyTitle') : title}
        </h2>
        <p className="members-intro">
          {forbidden
            ? t('identity.securityLog.ownerOnlyBody', { company })
            : t('identity.securityLog.failed')}
        </p>
        {!forbidden && (
          <div className="button-row">
            <button
              type="button"
              className="button-secondary"
              onClick={() => setAttempt((count) => count + 1)}
            >
              {t('identity.twoFactor.retry')}
            </button>
          </div>
        )}
      </section>
    );
  }

  let listText: string;
  if (listState === 'failed') listText = t('identity.securityLog.failed');
  else if (events.length === 0) {
    listText = filtered ? t('identity.securityLog.noMatch') : t('identity.securityLog.empty');
  } else listText = t('identity.securityLog.shown', { count: events.length });

  return (
    <div className="members-page">
      <div className="members-header">
        <h2 className="members-title">{title}</h2>
        <p className="members-intro">{t('identity.securityLog.intro', { company })}</p>
      </div>

      <form
        className="card members-card log-filters"
        role="search"
        aria-label={t('identity.securityLog.filtersLabel')}
        onSubmit={(event) => event.preventDefault()}
      >
        <div className="field">
          <label className="field-label" htmlFor={`${id}-person`}>
            {t('identity.securityLog.person')}
          </label>
          <select
            id={`${id}-person`}
            className="input"
            value={filters.person}
            onChange={(event) => change('person')(event.target.value)}
          >
            <option value="">{t('identity.securityLog.everyone')}</option>
            {people.map((person) => (
              <option key={person.id} value={person.id}>
                {person.name}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label className="field-label" htmlFor={`${id}-event`}>
            {t('identity.securityLog.event')}
          </label>
          <select
            id={`${id}-event`}
            className="input"
            value={filters.event}
            onChange={(event) => change('event')(event.target.value)}
          >
            <option value="">{t('identity.securityLog.allEvents')}</option>
            {(Object.keys(eventGroups) as EventGroup[]).map((group) => (
              <optgroup key={group} label={t(`identity.securityLog.groups.${group}`)}>
                {eventGroups[group].map((name) => (
                  <option key={name} value={name}>
                    {t(`identity.securityLog.events.${name}`)}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </div>
        <div className="field">
          <label className="field-label" htmlFor={`${id}-from`}>
            {t('identity.securityLog.from')}
          </label>
          <input
            id={`${id}-from`}
            className="input"
            type="date"
            value={filters.from}
            max={filters.to === '' ? undefined : filters.to}
            onChange={(event) => change('from')(event.target.value)}
          />
        </div>
        <div className="field">
          <label className="field-label" htmlFor={`${id}-to`}>
            {t('identity.securityLog.to')}
          </label>
          <input
            id={`${id}-to`}
            className="input"
            type="date"
            value={filters.to}
            min={filters.from === '' ? undefined : filters.from}
            aria-invalid={datesBackwards || undefined}
            aria-describedby={datesBackwards ? `${id}-dates-error` : undefined}
            onChange={(event) => change('to')(event.target.value)}
          />
        </div>
        {datesBackwards && (
          <p id={`${id}-dates-error`} className="field-error log-filters-error">
            {t('identity.securityLog.datesBackwards')}
          </p>
        )}
        {filtered && (
          <button
            type="button"
            className="text-link log-filters-clear"
            onClick={() => setFilters(noFilters)}
          >
            {t('identity.securityLog.clear')}
          </button>
        )}
      </form>

      <section
        className="card members-card"
        aria-labelledby={`${id}-events`}
        aria-busy={listState === 'loading'}
      >
        <div className="log-heading">
          <h3 id={`${id}-events`} className="members-card-title">
            {t('identity.securityLog.eventsTitle')}
          </h3>
          <p className="log-summary" role="status">
            {listText}
          </p>
        </div>
        {listState === 'failed' ? (
          <div className="button-row log-retry">
            <button
              type="button"
              className="button-secondary"
              onClick={() => setAttempt((count) => count + 1)}
            >
              {t('identity.twoFactor.retry')}
            </button>
          </div>
        ) : (
          events.length > 0 && (
            <ul ref={list} className="log-list" data-busy={listState === 'loading'}>
              {events.map((entry) => (
                <li key={entry.id} className="log-row" data-event={entry.id} tabIndex={-1}>
                  <div className="log-main">
                    <p className="log-what">
                      <span>{t(`identity.securityLog.events.${entry.event}`)}</span>
                      {entry.outcome !== 'succeeded' && (
                        <span className="member-tag" data-tone="warning">
                          {t(`identity.securityLog.outcomes.${entry.outcome}`)}
                        </span>
                      )}
                    </p>
                    {facts(entry).length > 0 && (
                      <p className="member-detail">
                        {facts(entry).map((fact) => (
                          <span key={fact.key}>
                            {fact.ltr === true ? <bdi dir="ltr">{fact.text}</bdi> : fact.text}
                          </span>
                        ))}
                      </p>
                    )}
                    <p className="member-detail log-source">
                      <span>
                        <bdi dir="ltr">{entry.ip}</bdi>
                      </span>
                      <span>{browserText(entry.userAgent)}</span>
                    </p>
                  </div>
                  <time className="log-when" dateTime={entry.at}>
                    {timeFormat.format(new Date(entry.at))}
                  </time>
                </li>
              ))}
            </ul>
          )
        )}
        {older === 'failed' && (
          <p className="form-alert log-older-failed" role="alert">
            {t('identity.securityLog.olderFailed')}
          </p>
        )}
        {next !== null && listState === 'ready' && (
          <div className="button-row log-older">
            <button
              type="button"
              className="button-secondary"
              aria-disabled={older === 'loading' || undefined}
              onClick={() => void showOlder()}
            >
              {older === 'loading'
                ? t('identity.securityLog.loadingOlder')
                : t('identity.securityLog.older')}
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
