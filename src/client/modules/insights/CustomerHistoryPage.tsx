// A customer's history (SPEC-insights §6, T55), at /c/<workspace>/customers/<id>/history: the second tab
// of their page, which shows their name and contact details above it. What's coming up is on top, and
// below it everything that has happened, the newest first, 20 at a time. It only reads: every entry
// leads to the page where something can be changed. The server leaves out what the role may not see
// (ADM-1); here the role only decides which words fit.
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useOutletContext, useParams } from 'react-router';
import { dayOf } from '../../../shared/calendar/period.ts';
import { can } from '../../../shared/identity/permissions.ts';
import type { CustomerHistory } from '../../../shared/insights/history.ts';
import { useLoaded } from '../../components/useLoaded.tsx';
import { ApiError, api } from '../../lib/api.ts';
import { usePreferences } from '../../lib/PreferencesProvider.tsx';
import { ZoneNote } from '../calendar/ZoneNote.tsx';
import type { CustomerTab } from '../customers/paths.ts';
import { useSession } from '../identity/session.tsx';
import { everything, listQueryOf } from '../sales/list-view.ts';
import { documentsHref } from '../sales/paths.ts';
import { withOlderEntries } from './history-list.ts';
import { HistoryEntries } from './HistoryEntries.tsx';

export default function CustomerHistoryPage() {
  const { t } = useTranslation();
  const { language } = usePreferences();
  const { session } = useSession();
  const { workspace = '', id = '' } = useParams();
  const { onGone } = useOutletContext<CustomerTab>();
  const path = `/api/c/${encodeURIComponent(workspace)}/customers/${encodeURIComponent(id)}/history`;
  const { load, data, update, retry, sessionEnded } = useLoaded<CustomerHistory>(path);
  const [older, setOlder] = useState<'idle' | 'loading' | 'failed'>('idle');
  // The first of the older ones takes the focus: the button may be gone.
  const firstOlder = useRef<string | undefined>(undefined);
  const list = useRef<HTMLElement>(null);

  useEffect(() => {
    if (load === 'gone') onGone();
  }, [load, onGone]);

  useEffect(() => {
    const next = firstOlder.current;
    if (next === undefined) return;
    firstOlder.current = undefined;
    list.current?.querySelector<HTMLElement>(`[data-entry="${next}"]`)?.focus();
  }, [data]);

  async function showOlder(before: string): Promise<void> {
    if (older === 'loading') return;
    setOlder('loading');
    try {
      const page = await api.get<CustomerHistory>(`${path}?before=${encodeURIComponent(before)}`);
      firstOlder.current = page.entries[0]?.id;
      update((shown) => withOlderEntries(shown, page, before));
      setOlder('idle');
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) sessionEnded();
      else if (error instanceof ApiError && error.status === 404) onGone();
      else setOlder('failed');
    }
  }

  const seesSales = can(session.role, 'sales:read');
  const words = seesSales ? 'all' : 'some';
  const { entries = [], comingUp, next = null, timeZone } = data ?? {};
  const [soon] = comingUp?.items ?? [];
  const latest = entries.find((one) => one.kind === 'appointment');
  const withTimes = soon ?? latest;

  return (
    <>
      {timeZone !== undefined && withTimes !== undefined && (
        <ZoneNote timeZone={timeZone} day={dayOf(withTimes.from)} />
      )}
      {comingUp !== undefined && comingUp.total > 0 && (
        <section className="card members-card" aria-labelledby="history-coming-up">
          <h3 id="history-coming-up" className="members-card-title">
            {t('insights.history.comingUp')}
          </h3>
          <HistoryEntries workspace={workspace} customerId={id} entries={comingUp.items} />
          {comingUp.total > comingUp.items.length && (
            <p className="history-end">
              {t('insights.history.moreToCome', {
                total: new Intl.NumberFormat(language).format(
                  comingUp.total - comingUp.items.length,
                ),
              })}
            </p>
          )}
        </section>
      )}

      <section ref={list} className="card members-card" aria-labelledby="history-title">
        <div className="history-header">
          <h3 id="history-title" className="members-card-title">
            {t('insights.history.title')}
          </h3>
          {seesSales && (
            <div className="history-lists">
              {(['quotes', 'invoices'] as const).map((of) => (
                <Link
                  key={of}
                  className="dashboard-more"
                  to={`${documentsHref(of, workspace)}${listQueryOf({ ...everything, customerId: id })}`}
                >
                  {t(`insights.history.${of}`)}
                </Link>
              ))}
            </div>
          )}
        </div>

        {load === 'loading' && data === undefined && (
          <p className="members-empty" role="status">
            {t('insights.history.loading')}
          </p>
        )}
        {load === 'failed' && (
          <div className="remarks-failed">
            <p className="form-alert" role="alert">
              {t('insights.history.failed')}
            </p>
            <button type="button" className="button-secondary" onClick={retry}>
              {t('identity.twoFactor.retry')}
            </button>
          </div>
        )}
        {data !== undefined && entries.length === 0 && (
          <p className="members-empty">{t(`insights.history.none.${words}`)}</p>
        )}
        <HistoryEntries workspace={workspace} customerId={id} entries={entries} />

        {older === 'failed' && (
          <p className="form-alert note-older-failed" role="alert">
            {t('insights.history.olderFailed')}
          </p>
        )}
        {next !== null && (
          <div className="button-row">
            <button
              type="button"
              className="button-secondary"
              aria-disabled={older === 'loading' || undefined}
              onClick={() => void showOlder(next)}
            >
              {older === 'loading'
                ? t('insights.history.loadingOlder')
                : t('insights.history.older')}
            </button>
          </div>
        )}
        {data !== undefined && next === null && (
          <p className="history-end">{t(`insights.history.end.${words}`)}</p>
        )}
      </section>
    </>
  );
}
