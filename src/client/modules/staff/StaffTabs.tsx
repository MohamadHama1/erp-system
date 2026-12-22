// The two halves of Staff & leave for Owners and Managers (SPEC-staff §13, T35): the people, and
// their leave, with how many requests wait for the reader. Links, since each is a page of its own.
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { NavLink, useParams } from 'react-router';
import type { LeavePage } from '../../../shared/staff/leave.ts';
import { api } from '../../lib/api.ts';
import { usePreferences } from '../../lib/PreferencesProvider.tsx';
import { leaveHref, staffHref } from './paths.ts';

/** `waiting` from a page that knows it already; otherwise the tabs ask. */
export function StaffTabs({ waiting }: { waiting?: number }) {
  const { t } = useTranslation();
  const { language } = usePreferences();
  const { workspace = '' } = useParams();
  const known = waiting !== undefined;
  const [asked, setAsked] = useState(0);

  useEffect(() => {
    if (known) return;
    let current = true;
    // Without an answer the tab only lacks its number.
    api
      .get<LeavePage>(`/api/c/${encodeURIComponent(workspace)}/leave?view=team&status=pending`)
      .then((page) => {
        if (current) setAsked(page.total);
      })
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [workspace, known]);

  const count = waiting ?? asked;
  const total = new Intl.NumberFormat(language).format(count);
  return (
    <nav className="staff-tabs" aria-label={t('staff.tabs.label')}>
      <NavLink to={staffHref(workspace)} end className="staff-tab">
        {t('staff.tabs.people')}
      </NavLink>
      <NavLink to={leaveHref(workspace)} end className="staff-tab">
        {t('staff.tabs.leave')}
        {count > 0 && (
          <>
            <span className="staff-tab-count" aria-hidden="true">
              {total}
            </span>
            <span className="visually-hidden">({t('staff.tabs.waiting', { total })})</span>
          </>
        )}
      </NavLink>
    </nav>
  );
}
