// How pressing a task is, where it stands and whether it's late (SPEC-tasks §4): in words, with an
// icon, never by colour alone.
import {
  ChevronDown,
  ChevronsUp,
  ChevronUp,
  Circle,
  CircleAlert,
  CircleCheck,
  CircleDot,
  Clock,
  Equal,
  type LucideIcon,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { Due, TaskPriority, TaskStatus } from '../../../shared/tasks/task.ts';

type Tone = 'success' | 'warning' | 'danger';

export const statusIcons: Record<TaskStatus, LucideIcon> = {
  todo: Circle,
  in_progress: CircleDot,
  done: CircleCheck,
};

const priorityLooks: Record<TaskPriority, { icon: LucideIcon; tone?: Tone }> = {
  low: { icon: ChevronDown },
  normal: { icon: Equal },
  high: { icon: ChevronUp, tone: 'warning' },
  urgent: { icon: ChevronsUp, tone: 'danger' },
};

function Tag({ icon: Icon, tone, label }: { icon: LucideIcon; tone?: Tone; label: string }) {
  return (
    <span className="member-tag staff-tag" data-tone={tone}>
      <Icon className="staff-tag-icon" aria-hidden="true" />
      {label}
    </span>
  );
}

export function TaskStatusTag({ status }: { status: TaskStatus }) {
  const { t } = useTranslation();
  return (
    <Tag
      icon={statusIcons[status]}
      label={t(`tasks.statuses.${status}`)}
      {...(status === 'done' ? { tone: 'success' as const } : {})}
    />
  );
}

export function PriorityTag({ priority }: { priority: TaskPriority }) {
  const { t } = useTranslation();
  return <Tag {...priorityLooks[priority]} label={t(`tasks.priorities.${priority}`)} />;
}

/** Beside the date, for a task that's late or due today. */
export function DueTag({ due }: { due: Due }) {
  const { t } = useTranslation();
  if (due === null) return null;
  return due === 'overdue' ? (
    <Tag icon={CircleAlert} tone="danger" label={t('tasks.due.overdue')} />
  ) : (
    <Tag icon={Clock} tone="warning" label={t('tasks.due.today')} />
  );
}
