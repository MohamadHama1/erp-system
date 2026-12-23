// One person's profile (SPEC-staff §13, T34), at /c/<workspace>/staff/<id>: their work details,
// their vacation days (T36) and their leave (T35), for themselves, their manager and the Owners. To
// anyone else it's a page that doesn't exist (§11).
import { ArrowLeft } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import type { StaffMember } from '../../../shared/staff/balance.ts';
import { staffHref, type ProfileState } from './paths.ts';
import { Person } from './Person.tsx';
import { useLoaded } from '../../components/useLoaded.tsx';

export default function StaffProfilePage() {
  const { t } = useTranslation();
  const { workspace = '', id = '' } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const { pathname } = location;
  const { done } = (location.state ?? {}) as ProfileState;
  const [saved] = useState(done === 'saved');
  const person = useLoaded<StaffMember>(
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
  return <Person loaded={person} back={back} saved={saved} />;
}
