// A list of tasks (SPEC-tasks §6, T39): on the task page, where it opens on the reader's own open
// tasks, and on a project's page, for that project's. A table on wide screens and one card per task
// on phones, as the customer list looks.
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router';
import { taskPageSize, type TaskListItem, type TaskPage } from '../../../shared/tasks/task.ts';
import { Pager } from '../../components/ui/Pager.tsx';
import { useLoaded } from '../../components/useLoaded.tsx';
import { formatDay } from '../../lib/dates.ts';
import { pageInstead } from '../../lib/pages.ts';
import { usePreferences } from '../../lib/PreferencesProvider.tsx';
import { NoTasks, TasksFailed, TasksLoading, TaskTotal, type TasksShown } from './TaskStates.tsx';
import { taskHref, type TaskState } from './paths.ts';
import { SwitchedOff } from './ProjectTags.tsx';
import { DueTag, PriorityTag, TaskStatusTag } from './TaskTags.tsx';
import { askFor } from './task-view.ts';

export function TaskList(shown: TasksShown) {
  const { view, inProject, opened, show } = shown;
  const { t } = useTranslation();
  const { workspace = '' } = useParams();
  const region = useRef<HTMLElement>(null);
  const base = `/api/c/${encodeURIComponent(workspace)}/tasks`;
  const { load, data, retry } = useLoaded<TaskPage>(`${base}?${askFor(view)}`, { keep: true });

  useEffect(() => {
    const instead =
      load === 'ready' && data !== undefined
        ? pageInstead(data, view.page, taskPageSize)
        : undefined;
    if (instead !== undefined) show({ ...view, page: instead });
  }, [load, data, view, show]);

  function results() {
    if (load === 'failed' || load === 'gone') return <TasksFailed retry={retry} />;
    if (data === undefined) return <TasksLoading />;
    // While other filters load, the list of the last ones stays, dimmed, rather than its empty state.
    if (data.items.length === 0) return load === 'loading' ? null : <NoTasks {...shown} />;
    return (
      <>
        <table
          className="customers-table tasks-table"
          aria-label={t('tasks.list.label')}
          role="table"
        >
          <thead role="rowgroup">
            <tr className="customers-row customers-head" role="row">
              {[
                t('tasks.list.task'),
                t('tasks.fields.assignee'),
                t('tasks.fields.dueOn'),
                t('tasks.fields.priority'),
                t('tasks.fields.status'),
              ].map((column) => (
                <th key={column} role="columnheader" scope="col">
                  {column}
                </th>
              ))}
            </tr>
          </thead>
          <tbody role="rowgroup">
            {data.items.map((task) => (
              <TaskRow
                key={task.id}
                task={task}
                href={taskHref(workspace, task.id)}
                state={opened}
                withProject={!inProject}
              />
            ))}
          </tbody>
        </table>
        <Pager
          page={view.page}
          shown={data.items.length}
          total={data.total}
          pageSize={taskPageSize}
          onTurn={(page) => {
            show({ ...view, page }, { push: true });
            region.current?.focus();
          }}
        />
      </>
    );
  }

  return (
    <section
      ref={region}
      tabIndex={-1}
      className="customers-results"
      aria-label={t('tasks.list.label')}
      aria-busy={load === 'loading'}
    >
      <TaskTotal total={load === 'ready' ? data?.total : undefined} />
      {results()}
    </section>
  );
}

function TaskRow({
  task,
  href,
  state,
  withProject,
}: {
  task: TaskListItem;
  href: string;
  state: TaskState;
  withProject: boolean;
}) {
  const { t } = useTranslation();
  const { language } = usePreferences();
  const { title, project, assignee, dueOn, due, priority, status, doneAt } = task;
  return (
    <tr className="customers-row" role="row">
      <td className="customers-name" role="cell">
        {/* The link covers the row, so a tap anywhere on it opens the task. */}
        <Link to={href} state={state} className="customers-link">
          <bdi>{title}</bdi>
        </Link>
        {withProject && project !== null && (
          <span className="customers-sub">
            <bdi>{project.name}</bdi>
          </span>
        )}
      </td>
      <td className="customers-contact" role="cell">
        {/* On a phone the column's heading isn't in sight. */}
        <span className="staff-label" aria-hidden="true">
          {t('tasks.fields.assignee')}:{' '}
        </span>
        {assignee === null ? (
          <span className="staff-empty">{t('tasks.unassigned')}</span>
        ) : (
          <>
            <bdi>{assignee.name}</bdi> {!assignee.active && <SwitchedOff />}
          </>
        )}
      </td>
      <td className="customers-contact" role="cell">
        {dueOn !== null && (
          <>
            <span className="staff-label" aria-hidden="true">
              {t('tasks.fields.dueOn')}:{' '}
            </span>
            {formatDay(dueOn, language)} <DueTag due={due} />
          </>
        )}
      </td>
      <td className="tasks-tag" role="cell">
        <PriorityTag priority={priority} />
      </td>
      <td className="tasks-tag" role="cell">
        <TaskStatusTag status={status} />
        {doneAt !== null && (
          <span className="customers-sub">
            {t('tasks.list.finished', {
              date: new Intl.DateTimeFormat(language, { dateStyle: 'medium' }).format(
                new Date(doneAt),
              ),
            })}
          </span>
        )}
      </td>
    </tr>
  );
}
