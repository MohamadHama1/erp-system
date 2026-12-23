// Staff (SPEC-staff §13, T34), at /c/<workspace>/staff. For Owners everyone, for Managers their team
// and themselves: a table on wide screens and one card per person on phones, from the same markup.
// For Employees it's their own work details, vacation days (T36) and leave (T35). The list and the
// reach are the server's (ADM-1).
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router';
import { can, reachOf } from '../../../shared/identity/permissions.ts';
import type { StaffMember } from '../../../shared/staff/balance.ts';
import { needsManager, type StaffList, type StaffProfile } from '../../../shared/staff/profile.ts';
import { usePreferences } from '../../lib/PreferencesProvider.tsx';
import { membersHref } from '../identity/paths.ts';
import { useSession } from '../identity/session.tsx';
import { byName, daysText } from './draft.ts';
import { profileHref } from './paths.ts';
import { Person } from './Person.tsx';
import { PersonTags } from './PersonTags.tsx';
import { StaffTabs } from './StaffTabs.tsx';
import { NotLoaded, useLoaded } from '../../components/useLoaded.tsx';

export default function StaffPage() {
  const { t } = useTranslation();
  const { language } = usePreferences();
  const { session } = useSession();
  const { workspace = '' } = useParams();
  const staff = useLoaded<StaffList>(`/api/c/${encodeURIComponent(workspace)}/staff`);

  const title = t('platform.modules.staff.title');
  useEffect(() => {
    document.title = `${title} · ${t('platform.app.name')}`;
  }, [title, t]);

  if (staff.load !== 'ready' || staff.data === undefined) {
    return <NotLoaded load={staff.load} retry={staff.retry} />;
  }

  const people = byName(staff.data.people, language);
  if (reachOf(session.role, 'staff:read') === 'own') {
    const own = people.find((person) => person.userId === session.user.id);
    if (own === undefined) return <NotLoaded load="gone" retry={staff.retry} />;
    return <OwnPage id={own.id} />;
  }

  const number = new Intl.NumberFormat(language);
  const waiting = people.filter(needsManager).length;
  const canManage = can(session.role, 'staff:manage');
  const label = t('staff.list.label');
  return (
    <div className="customers-page">
      <StaffTabs />
      <section className="customers-results" aria-label={label}>
        <p className="log-summary">
          {t('staff.list.total', { total: number.format(people.length) })}
          {waiting > 0 && ` · ${t('staff.list.waiting', { total: number.format(waiting) })}`}
        </p>
        <table className="customers-table staff-table" aria-label={label} role="table">
          <thead role="rowgroup">
            <tr className="customers-row customers-head" role="row">
              <th role="columnheader" scope="col">
                {t('staff.fields.name')}
              </th>
              <th role="columnheader" scope="col">
                {t('staff.list.contact')}
              </th>
              <th role="columnheader" scope="col">
                {t('staff.fields.manager')}
              </th>
              <th role="columnheader" scope="col">
                {t('staff.fields.leaveDays')}
              </th>
            </tr>
          </thead>
          <tbody role="rowgroup">
            {people.map((person) => (
              <PersonRow key={person.id} person={person} href={profileHref(workspace, person.id)} />
            ))}
          </tbody>
        </table>
        {people.length === 1 && (
          <p className="members-intro">
            {canManage ? (
              <>
                {t('staff.list.aloneOwner')}{' '}
                <Link to={membersHref(workspace)} className="customer-link">
                  {t('staff.list.invite')}
                </Link>
              </>
            ) : (
              t('staff.list.aloneManager')
            )}
          </p>
        )}
      </section>
    </div>
  );
}

/** An Employee's own page. The list told their membership's ID, and their balance comes with it. */
function OwnPage({ id }: { id: string }) {
  const { workspace = '' } = useParams();
  const path = `/api/c/${encodeURIComponent(workspace)}/staff/${encodeURIComponent(id)}`;
  return <Person loaded={useLoaded<StaffMember>(path)} />;
}

function PersonRow({ person, href }: { person: StaffProfile; href: string }) {
  const { t } = useTranslation();
  const { language } = usePreferences();
  return (
    <tr className="customers-row" role="row">
      <td className="customers-name" role="cell">
        <span className="staff-name">
          {/* The link covers the row, so a tap anywhere on it opens the person. */}
          <Link to={href} className="customers-link">
            <bdi>{person.name}</bdi>
          </Link>
          <PersonTags person={person} />
        </span>
        <span className="customers-sub">
          {person.position === null ? (
            t(`identity.account.roles.${person.role}`)
          ) : (
            <bdi>{person.position}</bdi>
          )}
        </span>
      </td>
      <td className="customers-contact" role="cell">
        <bdi dir="ltr">{person.email}</bdi>
        {person.phone !== null && (
          <span className="customers-sub">
            <bdi dir="ltr">{person.phone}</bdi>
          </span>
        )}
      </td>
      <td className="customers-city" role="cell">
        {person.manager !== null && (
          <>
            {/* On a phone the column's heading isn't in sight. */}
            <span className="staff-label" aria-hidden="true">
              {t('staff.fields.manager')}:{' '}
            </span>
            <bdi>{person.manager.name}</bdi>
          </>
        )}
      </td>
      <td className="customers-city" role="cell">
        <span className="staff-label" aria-hidden="true">
          {t('staff.fields.leaveDays')}:{' '}
        </span>
        {daysText(person.leaveHalfDays, language)}
      </td>
    </tr>
  );
}
