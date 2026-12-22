// What stands out about a person (SPEC-staff §3): their account is switched off, or nobody approves
// for them yet. In words, with an icon, never by colour alone.
import { CircleAlert, CircleOff } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { needsManager, type StaffProfile } from '../../../shared/staff/profile.ts';

export function PersonTags({ person }: { person: StaffProfile }) {
  const { t } = useTranslation();
  return (
    <>
      {person.status === 'disabled' && (
        <span className="member-tag staff-tag">
          <CircleOff className="staff-tag-icon" aria-hidden="true" />
          {t('identity.members.switchedOffTag')}
        </span>
      )}
      {needsManager(person) && (
        <span className="member-tag staff-tag" data-tone="warning">
          <CircleAlert className="staff-tag-icon" aria-hidden="true" />
          {t('staff.needsManager')}
        </span>
      )}
    </>
  );
}
