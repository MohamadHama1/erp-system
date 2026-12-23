// A page of leave (SPEC-staff §11, §13, T35), as the staff list looks: a table on wide screens and one
// card per leave on phones. While another page or status loads, the one before it stays.
import { useEffect, useRef, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useParams } from 'react-router';
import { leavePageSize, type LeaveItem, type LeavePage } from '../../../shared/staff/leave.ts';
import { Pager } from '../../components/ui/Pager.tsx';
import { usePreferences } from '../../lib/PreferencesProvider.tsx';
import { daysText } from './draft.ts';
import { spanText } from './leave-format.ts';
import { pageInstead } from './leave-view.ts';
import { LeaveStatusTag } from './LeaveStatusTag.tsx';
import { leaveDetailHref, type LeaveState } from './paths.ts';
import { useLoaded } from '../../components/useLoaded.tsx';

interface LeaveListProps {
  /** The list's name, for screen readers. */
  label: string;
  /** What it lists: the API's own query, without the page. */
  query: string;
  page: number;
  /** `corrects` when the page asked for isn't there, so it's no step to go back to. */
  onTurn: (page: number, corrects: boolean) => void;
  /** Whether the rows say whose leave it is. */
  named: boolean;
  /** What it says when there's nothing in it. */
  empty: ReactNode;
  onTotal?: (total: number) => void;
}

export function LeaveList({ label, query, page, onTurn, named, empty, onTotal }: LeaveListProps) {
  const { t } = useTranslation();
  const { workspace = '' } = useParams();
  const { pathname, search } = useLocation();
  const region = useRef<HTMLDivElement>(null);
  const params = [query, page > 1 ? `page=${page}` : ''].filter(Boolean).join('&');
  const { load, data, retry } = useLoaded<LeavePage>(
    `/api/c/${encodeURIComponent(workspace)}/leave?${params}`,
    { keep: true },
  );
  const shown = load === 'ready' ? data : undefined;

  useEffect(() => {
    if (shown === undefined) return;
    onTotal?.(shown.total);
    const instead = pageInstead(shown, page);
    if (instead !== undefined) onTurn(instead, true);
  }, [shown, page, onTotal, onTurn]);

  if (load === 'failed' || load === 'gone') {
    return (
      <div className="card customers-none">
        <p className="members-intro">{t('staff.leave.list.failed')}</p>
        <button type="button" className="button-secondary" onClick={retry}>
          {t('identity.twoFactor.retry')}
        </button>
      </div>
    );
  }
  if (data === undefined) {
    return (
      <p className="page-loading" role="status">
        {t('staff.leave.loading')}
      </p>
    );
  }
  if (data.items.length === 0) return <p className="members-intro leave-none">{empty}</p>;

  const state: LeaveState = { from: `${pathname}${search}` };
  return (
    <div
      ref={region}
      tabIndex={-1}
      className="customers-results"
      role="group"
      aria-label={label}
      aria-busy={load === 'loading'}
    >
      <table className="customers-table leave-table" aria-label={label} role="table">
        <thead role="rowgroup">
          <tr className="customers-row customers-head" role="row">
            {([named ? 'person' : 'type', 'days', 'workingDays', 'status'] as const).map(
              (column) => (
                <th key={column} role="columnheader" scope="col">
                  {t(`staff.leave.fields.${column}`)}
                </th>
              ),
            )}
          </tr>
        </thead>
        <tbody role="rowgroup">
          {data.items.map((leave) => (
            <LeaveRow
              key={leave.id}
              leave={leave}
              named={named}
              href={leaveDetailHref(workspace, leave.id)}
              state={state}
            />
          ))}
        </tbody>
      </table>
      <Pager
        page={page}
        shown={data.items.length}
        total={data.total}
        pageSize={leavePageSize}
        onTurn={(next) => {
          onTurn(next, false);
          region.current?.focus();
        }}
      />
    </div>
  );
}

function LeaveRow({
  leave,
  named,
  href,
  state,
}: {
  leave: LeaveItem;
  named: boolean;
  href: string;
  state: LeaveState;
}) {
  const { t } = useTranslation();
  const { language } = usePreferences();
  const type = t(`staff.leave.types.${leave.type}`);
  return (
    <tr className="customers-row" role="row">
      <td className="customers-name" role="cell">
        {/* The link covers the row, so a tap anywhere on it opens the leave. */}
        <Link to={href} state={state} className="customers-link">
          {named ? <bdi>{leave.person.name}</bdi> : type}
        </Link>
        {named && <span className="customers-sub">{type}</span>}
      </td>
      <td className="leave-days" role="cell">
        {spanText(leave, language, t)}
      </td>
      <td className="customers-city" role="cell">
        <span className="staff-label" aria-hidden="true">
          {t('staff.leave.fields.workingDays')}:{' '}
        </span>
        {daysText(leave.halfDays, language)}
      </td>
      <td className="customers-tags" role="cell">
        <LeaveStatusTag leave={leave} />
      </td>
    </tr>
  );
}
