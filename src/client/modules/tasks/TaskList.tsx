// A list of tasks with its filters (SPEC-tasks §6, T39): on the task page, where it opens on the
// reader's own open tasks, and on a project's page, for that project's. A table on wide screens and
// one card per task on phones, as the customer list looks.
// - The server lists what the reader may see (§5), so the filters only ever narrow that.
// - The filters and the page are in the address (task-view.ts), as IDs and codes.
import { ListChecks } from 'lucide-react';
import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { reachOf } from '../../../shared/identity/permissions.ts';
import type { AssignablePeople } from '../../../shared/tasks/project.ts';
import {
  dueFilters,
  statusFilters,
  taskPageSize,
  type ProjectChoices,
  type TaskListItem,
  type TaskPage,
} from '../../../shared/tasks/task.ts';
import { SelectField } from '../../components/ui/fields.tsx';
import { Pager } from '../../components/ui/Pager.tsx';
import { useLoaded } from '../../components/useLoaded.tsx';
import { api } from '../../lib/api.ts';
import { formatDay } from '../../lib/dates.ts';
import { pageInstead } from '../../lib/pages.ts';
import { usePreferences } from '../../lib/PreferencesProvider.tsx';
import { useSession } from '../identity/session.tsx';
import { taskHref, type TaskOrigin, type TaskState } from './paths.ts';
import { SwitchedOff } from './ProjectTags.tsx';
import { DueTag, PriorityTag, TaskStatusTag } from './TaskTags.tsx';
import {
  askFor,
  isNarrowed,
  myTasks,
  taskQueryOf,
  taskViewOf,
  type TaskView,
} from './task-view.ts';

/** What a filter offers. Without it, the filter has only its fixed choices: the list still works. */
function useChoices<T>(path: string | undefined): { waiting: boolean; choices: T | undefined } {
  const [found, setFound] = useState<{ path: string; choices: T | undefined }>();
  useEffect(() => {
    if (path === undefined) return;
    let current = true;
    const show = (choices: T | undefined) => {
      if (current) setFound({ path, choices });
    };
    api.get<T>(path).then(show, () => show(undefined));
    return () => {
      current = false;
    };
  }, [path]);
  const known = found !== undefined && found.path === path;
  return { waiting: path !== undefined && !known, choices: known ? found.choices : undefined };
}

interface Option {
  value: string;
  label: string;
}

export function TaskList({ start }: { start: TaskView }) {
  const { t } = useTranslation();
  const { language } = usePreferences();
  const { session } = useSession();
  const { workspace = '' } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const { search } = location;
  const state = location.state as unknown;
  const id = useId();
  const region = useRef<HTMLElement>(null);
  const view = useMemo(() => taskViewOf(search, start), [search, start]);
  const inProject = start.project !== myTasks.project;
  const base = `/api/c/${encodeURIComponent(workspace)}/tasks`;

  const { load, data, retry } = useLoaded<TaskPage>(`${base}?${askFor(view)}`, { keep: true });

  // Owners and Managers look for anyone's tasks. An Employee knows the people on a project of
  // theirs, so they can look for one of them once a project is chosen (§5).
  const oneProject = view.project !== 'any' && view.project !== 'none' ? view.project : undefined;
  const seesEveryone = reachOf(session.role, 'tasks:read') === 'all';
  const people = useChoices<AssignablePeople>(
    seesEveryone || oneProject !== undefined
      ? `${base}/people${seesEveryone ? '' : `?project=${encodeURIComponent(oneProject ?? '')}`}`
      : undefined,
  );
  const projects = useChoices<ProjectChoices>(inProject ? undefined : `${base}/projects`);

  // What the page was told on the way here stays with it, such as the list a project came from.
  const show = useCallback(
    (next: TaskView, { push = false } = {}) =>
      void navigate({ search: taskQueryOf(next, start) }, { replace: !push, state }),
    [navigate, start, state],
  );

  useEffect(() => {
    const instead =
      load === 'ready' && data !== undefined
        ? pageInstead(data, view.page, taskPageSize)
        : undefined;
    if (instead !== undefined) show({ ...view, page: instead });
  }, [load, data, view, show]);

  function filter(change: Partial<TaskView>): void {
    const next = { ...view, ...change, page: 1 };
    // Someone an Employee knows from one project may be nobody they know in another.
    if (!seesEveryone && next.project !== view.project && !isFixed(next.assignee)) {
      next.assignee = 'anyone';
    }
    show(next);
  }

  const { compare } = new Intl.Collator(language);
  const byLabel = (a: Option, b: Option) => compare(a.label, b.label);
  const you = people.choices?.you;
  const assignee = view.assignee === you ? 'me' : view.assignee;
  const assignees: Option[] = [
    { value: 'me', label: t('tasks.list.me') },
    { value: 'anyone', label: t('tasks.list.anyone') },
    { value: 'unassigned', label: t('tasks.unassigned') },
    ...(people.choices?.people ?? [])
      .filter((person) => person.id !== you)
      .map(({ id: value, name, active }) => ({
        value,
        label: active ? name : t('tasks.personOff', { name }),
      }))
      .sort(byLabel),
  ];
  const projectOptions: Option[] = [
    { value: 'any', label: t('tasks.list.anyProject') },
    { value: 'none', label: t('tasks.noProject') },
    ...(projects.choices?.projects ?? [])
      .map(({ id: value, name, status }) => ({
        value,
        label: status === 'done' ? t('tasks.list.projectDone', { name }) : name,
      }))
      .sort(byLabel),
  ];
  // The address can name someone or something the filter doesn't offer, or doesn't yet.
  if (!assignees.some(({ value }) => value === assignee)) {
    assignees.push({ value: assignee, label: people.waiting ? '…' : t('tasks.list.someone') });
  }
  if (!projectOptions.some(({ value }) => value === view.project)) {
    projectOptions.push({
      value: view.project,
      label: projects.waiting ? '…' : t('tasks.list.otherProject'),
    });
  }

  const opened: TaskState = {
    from: { query: search, ...(inProject ? { project: start.project } : {}) } satisfies TaskOrigin,
  };

  function results(): ReactNode {
    if (load === 'failed' || load === 'gone') {
      return (
        <div className="card customers-none">
          <p className="members-intro">{t('tasks.list.failed')}</p>
          <button type="button" className="button-secondary" onClick={retry}>
            {t('identity.twoFactor.retry')}
          </button>
        </div>
      );
    }
    if (data === undefined) {
      return (
        <p className="page-loading" role="status">
          {t('tasks.list.loading')}
        </p>
      );
    }
    // While other filters load, the list of the last ones stays, dimmed, rather than its empty state.
    if (data.items.length === 0) return load === 'loading' ? null : nothing();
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

  function nothing(): ReactNode {
    const heading = inProject ? 'h4' : 'h2';
    if (isNarrowed(view, start)) {
      return (
        <Nothing
          heading={heading}
          title={t('tasks.list.noMatchTitle')}
          text={t('tasks.list.noMatch')}
        >
          <button type="button" className="button-secondary" onClick={() => show(start)}>
            {t('tasks.list.clear')}
          </button>
        </Nothing>
      );
    }
    if (inProject) {
      return (
        <Nothing
          heading={heading}
          title={t('tasks.list.emptyProjectTitle')}
          text={t('tasks.list.emptyProject')}
        />
      );
    }
    return (
      <Nothing
        heading={heading}
        title={t('tasks.list.emptyMineTitle')}
        text={t('tasks.list.emptyMine')}
      >
        <button
          type="button"
          className="button-secondary"
          onClick={() => filter({ assignee: 'anyone' })}
        >
          {t('tasks.list.seeAll')}
        </button>
      </Nothing>
    );
  }

  return (
    <>
      <div
        className="customers-filters"
        data-filters={inProject ? '3' : '4'}
        role="group"
        aria-label={t('tasks.list.filters')}
      >
        <SelectField<string>
          id={`${id}-assignee`}
          label={t('tasks.fields.assignee')}
          value={assignee}
          options={assignees}
          onChange={(value) => filter({ assignee: value })}
        />
        {!inProject && (
          <SelectField<string>
            id={`${id}-project`}
            label={t('tasks.fields.project')}
            value={view.project}
            options={projectOptions}
            onChange={(value) => filter({ project: value })}
          />
        )}
        <SelectField
          id={`${id}-status`}
          label={t('tasks.fields.status')}
          value={view.status}
          options={statusFilters.map((value) => ({
            value,
            label: value === 'open' ? t('tasks.list.open') : t(`tasks.statuses.${value}`),
          }))}
          onChange={(value) => filter({ status: value === '' ? start.status : value })}
        />
        <SelectField
          id={`${id}-due`}
          label={t('tasks.fields.dueOn')}
          value={view.due}
          options={dueFilters.map((value) => ({
            value,
            label: {
              any: t('tasks.list.anyDate'),
              overdue: t('tasks.list.overdue'),
              today: t('tasks.list.today'),
              week: t('tasks.list.week'),
              none: t('tasks.list.without'),
            }[value],
          }))}
          onChange={(value) => filter({ due: value === '' ? start.due : value })}
        />
      </div>

      <section
        ref={region}
        tabIndex={-1}
        className="customers-results"
        aria-label={t('tasks.list.label')}
        aria-busy={load === 'loading'}
      >
        <p className="log-summary" role="status">
          {load === 'ready' && data !== undefined && data.total > 0
            ? t('tasks.list.total', { total: new Intl.NumberFormat(language).format(data.total) })
            : ''}
        </p>
        {results()}
      </section>
    </>
  );
}

/** Whether a choice of assignee is one of the filter's own, rather than a person. */
const isFixed = (assignee: string) => ['me', 'anyone', 'unassigned'].includes(assignee);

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

interface NothingProps {
  /** One below the heading it's under: the page's title, or the project's "Tasks". */
  heading: 'h2' | 'h4';
  title: string;
  text: string;
  children?: ReactNode;
}

function Nothing({ heading: Heading, title, text, children }: NothingProps) {
  return (
    <div className="card customers-none">
      <ListChecks className="customers-none-icon" aria-hidden="true" />
      <Heading className="members-card-title">{title}</Heading>
      <p className="members-card-intro">{text}</p>
      {children}
    </div>
  );
}
