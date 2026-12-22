// One person's profile (SPEC-staff §13, T34), at /c/<workspace>/staff/<id>: their work details
// and their leave (T35), for themselves, their manager and the Owners. To anyone else it's a page
// that doesn't exist (§11).
import { ArrowLeft } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import type { StaffProfile } from '../../../shared/staff/profile.ts';
import { useSession } from '../identity/session.tsx';
import { staffHref, type ProfileState } from './paths.ts';
import { PersonLeave } from './PersonLeave.tsx';
import { ProfileView } from './ProfileView.tsx';
import { NotLoaded, useLoaded } from './useLoaded.tsx';

export default function StaffProfilePage() {
  const { t } = useTranslation();
  const { session } = useSession();
  const { workspace = '', id = '' } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const { pathname } = location;
  const { done } = (location.state ?? {}) as ProfileState;
  const [saved] = useState(done === 'saved');
  const person = useLoaded<StaffProfile>(
    `/api/c/${encodeURIComponent(workspace)}/staff/${encodeURIComponent(id)}`,
  );

  const title = person.data?.name ?? t('platform.modules.staff.title');
  useEffect(() => {
    document.title = `${title} · ${t('platform.app.name')}`;
  }, [title, t]);

  // "Saved" is said once: going back or reloading doesn't say it again.
  useEffect(() => {
    if (done !== undefined) void navigate(pathname, { replace: true });
  }, [done, pathname, navigate]);

  const back = (
    <Link to={staffHref(workspace)} className="text-link privacy-back">
      <ArrowLeft className="button-icon" aria-hidden="true" />
      {t('staff.back')}
    </Link>
  );
  if (person.load !== 'ready' || person.data === undefined) {
    return <NotLoaded load={person.load} retry={person.retry} back={back} />;
  }
  return (
    <ProfileView
      profile={person.data}
      back={back}
      saved={saved}
      onChange={person.set}
      onSessionEnded={person.sessionEnded}
    >
      <PersonLeave
        {...(person.data.userId === session.user.id ? {} : { personId: person.data.id })}
      />
    </ProfileView>
  );
}
