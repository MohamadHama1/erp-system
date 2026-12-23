// One task on the board (SPEC-tasks §7, T40): what it is, whose and until when, with the same tags
// as the list. The card opens the task, can be dragged, and has a menu that moves it.
import { Ellipsis } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { taskStatuses, type TaskListItem, type TaskStatus } from '../../../shared/tasks/task.ts';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '../../components/ui/dropdown-menu.tsx';
import { IconButton } from '../../components/ui/icon-button.tsx';
import { formatDay } from '../../lib/dates.ts';
import { usePreferences } from '../../lib/PreferencesProvider.tsx';
import { useDragCard } from './BoardDragging.tsx';
import type { TaskState } from './paths.ts';
import { SwitchedOff } from './ProjectTags.tsx';
import { DueTag, PriorityTag, statusIcons } from './TaskTags.tsx';

/** What's under the title, on the card and while it's carried. */
function CardDetails({ task, withProject }: { task: TaskListItem; withProject: boolean }) {
  const { t } = useTranslation();
  const { language } = usePreferences();
  const { project, assignee, dueOn, due, priority, doneAt } = task;
  return (
    <>
      {withProject && project !== null && (
        <p className="customers-sub">
          <bdi>{project.name}</bdi>
        </p>
      )}
      <p className="customers-sub">
        {assignee === null ? (
          t('tasks.unassigned')
        ) : (
          <>
            <bdi>{assignee.name}</bdi> {!assignee.active && <SwitchedOff />}
          </>
        )}
      </p>
      <div className="board-card-tags">
        <PriorityTag priority={priority} />
        {doneAt !== null ? (
          <span className="customers-sub">
            {t('tasks.list.finished', {
              date: new Intl.DateTimeFormat(language, { dateStyle: 'medium' }).format(
                new Date(doneAt),
              ),
            })}
          </span>
        ) : (
          dueOn !== null && (
            <span className="board-card-due">
              <span className="visually-hidden">{t('tasks.fields.dueOn')}: </span>
              {formatDay(dueOn, language)} <DueTag due={due} />
            </span>
          )
        )}
      </div>
    </>
  );
}

/** The card while it's carried: a picture of it, as the card itself stays where it was. */
export function CarriedCard({ task, withProject }: { task: TaskListItem; withProject: boolean }) {
  return (
    <div className="board-card" aria-hidden="true">
      <div className="board-card-top">
        <span className="customers-link">
          <bdi>{task.title}</bdi>
        </span>
      </div>
      <CardDetails task={task} withProject={withProject} />
    </div>
  );
}

interface TaskCardProps {
  task: TaskListItem;
  href: string;
  state: TaskState;
  withProject: boolean;
  /** For giving the focus back once the card has moved. */
  ids: { link: string; menu: string };
  /** Absent where tasks can only be read. */
  onMove?: (to: TaskStatus) => void;
}

export function TaskCard({ task, href, state, withProject, ids, onMove }: TaskCardProps) {
  const { t } = useTranslation();
  const { canDrag, dragging, card, handle } = useDragCard(task);
  return (
    <li
      className="board-card"
      data-draggable={canDrag || undefined}
      data-dragging={dragging || undefined}
      {...card}
    >
      <div className="board-card-top">
        {/* The link covers the card, so a tap anywhere on it opens the task. */}
        <Link
          id={ids.link}
          to={href}
          state={state}
          className="customers-link"
          draggable={false}
          {...handle}
        >
          <bdi>{task.title}</bdi>
        </Link>
        {onMove !== undefined && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <IconButton
                id={ids.menu}
                label={t('tasks.board.move', { title: task.title })}
                className="board-card-menu"
                // Pressing it isn't the start of a drag.
                onMouseDown={(event) => event.stopPropagation()}
                onTouchStart={(event) => event.stopPropagation()}
              >
                <Ellipsis className="size-5" aria-hidden="true" />
              </IconButton>
            </DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuLabel>{t('tasks.board.moveTo')}</DropdownMenuLabel>
              {taskStatuses
                .filter((status) => status !== task.status)
                .map((status) => {
                  const Icon = statusIcons[status];
                  return (
                    <DropdownMenuItem key={status} onSelect={() => onMove(status)}>
                      <Icon className="menu-item-icon" aria-hidden="true" />
                      {t(`tasks.statuses.${status}`)}
                    </DropdownMenuItem>
                  );
                })}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
      <CardDetails task={task} withProject={withProject} />
    </li>
  );
}
