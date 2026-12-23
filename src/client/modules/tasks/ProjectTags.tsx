// Where a project stands, and who on it is switched off (SPEC-tasks §3, §5): in words, with an icon,
// never by colour alone.
import { Archive, CircleCheck, CircleDot, CircleOff, type LucideIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { ProjectStatus } from '../../../shared/tasks/project.ts';

const looks: Record<ProjectStatus, { icon: LucideIcon; tone?: 'warning' | 'success' }> = {
  active: { icon: CircleDot },
  done: { icon: CircleCheck, tone: 'success' },
  archived: { icon: Archive, tone: 'warning' },
};

export function ProjectStatusTag({ status }: { status: ProjectStatus }) {
  const { t } = useTranslation();
  const { icon: Icon, tone } = looks[status];
  return (
    <span className="member-tag staff-tag" data-tone={tone}>
      <Icon className="staff-tag-icon" aria-hidden="true" />
      {t(`projects.statuses.${status}`)}
    </span>
  );
}

/** Someone whose account was switched off after they were put on the project. */
export function SwitchedOff() {
  const { t } = useTranslation();
  return (
    <span className="member-tag staff-tag">
      <CircleOff className="staff-tag-icon" aria-hidden="true" />
      {t('identity.members.switchedOffTag')}
    </span>
  );
}
