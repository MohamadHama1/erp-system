// The Leave tab (SPEC-staff §13, T35), at /c/<workspace>/staff/leave, for Owners and Managers: the
// requests that wait for them first, the soonest on top, then everyone's leave or their own. An
// Employee's leave is on their own staff page.
import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate, useLocation, useNavigate, useParams } from 'react-router';
import { can, reachOf } from '../../../shared/identity/permissions.ts';
import { leaveStatuses, type LeaveStatus } from '../../../shared/staff/leave.ts';
import { SelectField } from '../../components/ui/fields.tsx';
import { useSession } from '../identity/session.tsx';
import { leaveQueryOf, leaveViewOf, type LeaveView } from './leave-view.ts';
import { LeaveButtons } from './LeaveButtons.tsx';
import { LeaveList } from './LeaveList.tsx';
import { staffHref } from './paths.ts';
import { StaffTabs } from './StaffTabs.tsx';

export default function LeavePage() {
  const { session } = useSession();
  const { workspace = '' } = useParams();
  if (!can(session.role, 'leave:approve')) return <Navigate to={staffHref(workspace)} replace />;
  return <TeamLeave />;
}

function TeamLeave() {
  const { t } = useTranslation();
  const { session } = useSession();
  const navigate = useNavigate();
  const { search } = useLocation();
  const id = useId();
  const view = useMemo(() => leaveViewOf(search), [search]);
  const [waiting, setWaiting] = useState(0);
  const [waitingPage, setWaitingPage] = useState(1);

  const title = t('staff.leave.title');
  useEffect(() => {
    document.title = `${title} · ${t('platform.app.name')}`;
  }, [title, t]);

  const show = useCallback(
    (change: Partial<LeaveView>, { push = false } = {}) =>
      void navigate({ search: leaveQueryOf({ ...view, ...change }) }, { replace: !push }),
    [navigate, view],
  );
  const turn = useCallback(
    (page: number, corrects: boolean) => show({ page }, { push: !corrects }),
    [show],
  );

  const team = reachOf(session.role, 'leave:approve') === 'team' ? 'team' : 'everyone';
  const query = [`view=${view.whose}`, view.status === null ? '' : `status=${view.status}`]
    .filter(Boolean)
    .join('&');
  return (
    <div className="customers-page">
      <div className="staff-bar">
        <StaffTabs waiting={waiting} />
        <LeaveButtons />
      </div>

      <section className="leave-section" aria-labelledby={`${id}-waiting`}>
        <h2 id={`${id}-waiting`} className="members-card-title">
          {t('staff.leave.list.waiting')}
        </h2>
        <LeaveList
          label={t('staff.leave.list.waiting')}
          query="view=team&status=pending"
          page={waitingPage}
          onTurn={setWaitingPage}
          named
          empty={t('staff.leave.list.waitingNone')}
          onTotal={setWaiting}
        />
      </section>

      <section className="leave-section" aria-labelledby={`${id}-all`}>
        <h2 id={`${id}-all`} className="members-card-title">
          {t('staff.leave.list.all')}
        </h2>
        <div className="customers-filters leave-filters">
          <SelectField<LeaveView['whose']>
            id={`${id}-whose`}
            label={t('staff.leave.list.whose')}
            value={view.whose}
            options={[
              { value: 'team', label: t(`staff.leave.list.${team}`) },
              { value: 'mine', label: t('staff.leave.list.mine') },
            ]}
            onChange={(whose) => show({ whose: whose === 'mine' ? 'mine' : 'team', page: 1 })}
          />
          <SelectField<LeaveStatus>
            id={`${id}-status`}
            label={t('staff.leave.list.status')}
            value={view.status ?? ''}
            placeholder={t('staff.leave.list.everyStatus')}
            options={leaveStatuses.map((status) => ({
              value: status,
              label: t(`staff.leave.statuses.${status}`),
            }))}
            onChange={(status) => show({ status: status === '' ? null : status, page: 1 })}
          />
        </div>
        <LeaveList
          // The team's rows have names and one's own don't, so neither stands in for the other.
          key={view.whose}
          label={t('staff.leave.list.all')}
          query={query}
          page={view.page}
          onTurn={turn}
          named={view.whose === 'team'}
          empty={t(
            view.status === null ? 'staff.leave.list.none' : 'staff.leave.list.noneWithStatus',
          )}
        />
      </section>
    </div>
  );
}
