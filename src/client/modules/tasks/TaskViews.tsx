// The tasks of a page, as a list or a board, with the filters both share (SPEC-tasks §6, §7, §13):
// on the task page, and on a project's page for that project's.
// - What's shown is in the address (task-view.ts), as IDs and codes, so going back from a task finds
//   it as it was left.
// - The board comes with a library for dragging, so it's fetched when someone first opens it.
import { List, SquareKanban } from 'lucide-react';
import { lazy, Suspense, useCallback, useMemo, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation, useNavigate } from 'react-router';
import { TasksLoading, type TasksShown } from './TaskStates.tsx';
import type { TaskOrigin } from './paths.ts';
import { TaskFilters } from './TaskFilters.tsx';
import { TaskList } from './TaskList.tsx';
import { myTasks, taskQueryOf, taskViewOf, type TaskView } from './task-view.ts';

const TaskBoard = lazy(() => import('./TaskBoard.tsx'));

const layouts = [
  { layout: 'list', icon: List },
  { layout: 'board', icon: SquareKanban },
] as const;

interface TaskViewsProps {
  /** What it shows before anyone filters it. */
  start: TaskView;
  /** The project is archived, so its tasks can only be read (§3). */
  readOnly?: boolean;
  /** A task has moved on the board, so what the page says about them may be different. */
  onChanged?: () => void;
  /** The heading above it, where the page has one. */
  heading?: ReactNode;
  /** What else can be done here, beside the choice between list and board. */
  actions?: ReactNode;
}

export function TaskViews({
  start,
  readOnly = false,
  onChanged = () => undefined,
  heading,
  actions,
}: TaskViewsProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const { search } = location;
  const state = location.state as unknown;
  const view = useMemo(() => taskViewOf(search, start), [search, start]);
  const inProject = start.project !== myTasks.project;

  // What the page was told on the way here stays with it, such as the list a project came from.
  const show = useCallback(
    (next: TaskView, { push = false } = {}) =>
      void navigate({ search: taskQueryOf(next, start) }, { replace: !push, state }),
    [navigate, start, state],
  );
  const shown: TasksShown = {
    view,
    start,
    inProject,
    show,
    opened: {
      from: {
        query: search,
        ...(inProject ? { project: start.project } : {}),
      } satisfies TaskOrigin,
    },
  };

  return (
    <>
      <div className="tasks-bar">
        {heading}
        <div className="segmented" role="group" aria-label={t('tasks.board.layout')}>
          {layouts.map(({ layout, icon: Icon }) => (
            <button
              key={layout}
              type="button"
              className="segment"
              aria-pressed={view.layout === layout}
              onClick={() => show({ ...view, layout, page: 1 })}
            >
              <Icon className="segment-icon" aria-hidden="true" />
              {t(`tasks.board.${layout}`)}
            </button>
          ))}
        </div>
        {actions}
      </div>
      <TaskFilters view={view} start={start} inProject={inProject} onChange={show} />
      {view.layout === 'board' ? (
        <Suspense fallback={<TasksLoading />}>
          <TaskBoard {...shown} readOnly={readOnly} onChanged={onChanged} />
        </Suspense>
      ) : (
        <TaskList {...shown} />
      )}
    </>
  );
}
