// One person's work details (SPEC-staff §3, §13, T34): what everyone who may see them sees, and the
// one thing they change themselves, their phone number. The Owner's changes are on a form of their
// own. What's not filled in says so, and the page says who else can see it.
import { Pencil } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router';
import { can } from '../../../shared/identity/permissions.ts';
import type { StaffProfile } from '../../../shared/staff/profile.ts';
import { formatDay } from '../../lib/dates.ts';
import { telOf } from '../../lib/phone.ts';
import { usePreferences } from '../../lib/PreferencesProvider.tsx';
import { useSession } from '../identity/session.tsx';
import { mailtoOf, privacyNoticeHref } from '../privacy/paths.ts';
import { daysText } from './draft.ts';
import { OwnPhone } from './OwnPhone.tsx';
import { editProfileHref } from './paths.ts';
import { PersonTags } from './PersonTags.tsx';

interface ProfileViewProps {
  profile: StaffProfile;
  /** The way back to the list, for those who have one. */
  back?: ReactNode;
  /** Said once, after the form saved it. */
  saved?: boolean;
  onChange: (profile: StaffProfile) => void;
  onSessionEnded: () => void;
  /** Under the work details: their vacation days and their leave. */
  children?: ReactNode;
}

export function ProfileView({
  profile,
  back,
  saved = false,
  onChange,
  onSessionEnded,
  children,
}: ProfileViewProps) {
  const { t } = useTranslation();
  const { language } = usePreferences();
  const { session } = useSession();
  const { workspace = '' } = useParams();
  const { name, email, phone, position, startDate, manager, role } = profile;
  const own = profile.userId === session.user.id;
  const canManage = can(session.role, 'staff:manage');
  const company = session.workspace.name;
  const empty = <span className="staff-empty">{t('staff.detail.empty')}</span>;

  function managerOf(): ReactNode {
    if (role === 'owner') return <span className="staff-empty">{t('staff.detail.isOwner')}</span>;
    if (manager !== null) return <bdi>{manager.name}</bdi>;
    return t('staff.detail.noManager', { company });
  }

  return (
    <div className="members-page customer-page">
      <div className="customer-header">
        <div className="customer-who">
          {back}
          <h2 className="members-title customer-title">
            <bdi>{name}</bdi>
          </h2>
          <p className="customer-kind">
            {t(`identity.account.roles.${role}`)}
            <PersonTags person={profile} />
          </p>
        </div>
        {canManage && (
          <div className="customer-actions">
            <Link to={editProfileHref(workspace, profile.id)} className="button-secondary">
              <Pencil className="button-icon" aria-hidden="true" />
              {t('staff.detail.edit')}
            </Link>
          </div>
        )}
      </div>

      {saved && (
        <p className="form-notice" role="status">
          {t('staff.detail.saved')}
        </p>
      )}

      <section className="card members-card" aria-labelledby="staff-details">
        <h3 id="staff-details" className="members-card-title">
          {t('staff.detail.title')}
        </h3>
        <dl className="customer-details">
          <Detail term={t('staff.fields.position')}>
            {position === null ? empty : <bdi>{position}</bdi>}
          </Detail>
          <Detail term={t('staff.fields.manager')}>{managerOf()}</Detail>
          <Detail term={t('staff.fields.startDate')}>
            {startDate === null ? empty : formatDay(startDate, language)}
          </Detail>
          <Detail term={t('staff.fields.leaveDays')}>
            {daysText(profile.leaveHalfDays, language)}
          </Detail>
          <Detail term={t('staff.fields.phone')}>
            {phone === null ? (
              empty
            ) : (
              <a className="customer-link" href={telOf(phone)}>
                <bdi dir="ltr">{phone}</bdi>
              </a>
            )}
            {own && !canManage && (
              <OwnPhone
                apiBase={`/api/c/${encodeURIComponent(workspace)}`}
                phone={phone}
                onSaved={onChange}
                onSessionEnded={onSessionEnded}
              />
            )}
          </Detail>
          <Detail term={t('staff.fields.email')}>
            <a className="customer-link" href={mailtoOf(email)}>
              <bdi dir="ltr">{email}</bdi>
            </a>
          </Detail>
        </dl>
        <p className="customer-dates">
          {own ? (
            <>
              <span>{t('staff.detail.seenOwn', { company })}</span>
              <Link to={privacyNoticeHref(workspace)} className="customer-link">
                {t('staff.detail.notice')}
              </Link>
            </>
          ) : (
            <span>{t('staff.detail.seen', { company, name })}</span>
          )}
        </p>
      </section>

      {children}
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
