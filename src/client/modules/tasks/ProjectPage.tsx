// One project (SPEC-tasks §3, §13, T38), at /c/<workspace>/projects/<id>: what it's about, whom it's
// for, who's on it, and its tasks (T39).
// - Owners and Managers mark it as done or reopen it, archive or restore it, and delete it after a
//   question. Each change says which status it started from, so a page that's behind changes nothing
//   and shows how the project looks now instead.
// - Marking it as done or archiving it asks first while tasks in it are open, and a project with
//   tasks can't be deleted: the page says so, and offers to archive it.
// - The buttons follow the role, and the server checks every action again (ADM-1).
import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  CircleCheck,
  Ellipsis,
  Pencil,
  Plus,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { can } from '../../../shared/identity/permissions.ts';
import type { Project, ProjectStatus, ProjectStatusChange } from '../../../shared/tasks/project.ts';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../../components/ui/dropdown-menu.tsx';
import { IconButton } from '../../components/ui/icon-button.tsx';
import { NotLoaded, useLoaded } from '../../components/useLoaded.tsx';
import { ApiError, api } from '../../lib/api.ts';
import { usePreferences } from '../../lib/PreferencesProvider.tsx';
import { customerHref } from '../customers/paths.ts';
import { useSession } from '../identity/session.tsx';
import {
  editProjectHref,
  newTaskHref,
  projectsHref,
  type ProjectsState,
  type ProjectState,
  type TaskState,
} from './paths.ts';
import { ProjectStatusTag, SwitchedOff } from './ProjectTags.tsx';
import { TaskViews } from './TaskViews.tsx';
import { tasksOf } from './task-view.ts';

type Message =
  | { tone: 'notice'; done: 'added' | 'saved' | 'done' | 'reopened' | 'archived' | 'restored' }
  | { tone: 'alert'; problem: 'failed' | 'meanwhile' };

/** What's asked before it's done, or said instead of a question: `hasTasks` can't be deleted. */
type Asked = 'delete' | 'done' | 'archive' | 'hasTasks';

export default function ProjectPage() {
  const { t } = useTranslation();
  const { language } = usePreferences();
  const { session } = useSession();
  const { workspace = '', id = '' } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const { list, done, deletedTask } = (location.state ?? {}) as ProjectState;
  const path = `/api/c/${encodeURIComponent(workspace)}/projects/${encodeURIComponent(id)}`;
  const { load, data: project, set, update, gone, retry, sessionEnded } = useLoaded<Project>(path);
  const counts = useRef(0);

  /** Shows what a change here answered. A count still on its way would be from before it. */
  function replace(next: Project): void {
    counts.current += 1;
    set(next);
  }

  /** Tasks have moved on the board, so the open ones are counted again. If that fails, it can wait. */
  function countAgain(): void {
    counts.current += 1;
    const mine = counts.current;
    api
      .get<Project>(path)
      .then((found) => {
        if (counts.current === mine) update((now) => (now.id === found.id ? found : now));
      })
      .catch(() => undefined);
  }

  const [message, setMessage] = useState<Message | undefined>(
    done === undefined ? undefined : { tone: 'notice', done },
  );
  const [busy, setBusy] = useState<'status' | 'delete' | undefined>();
  const [asking, setAsking] = useState<Asked | undefined>();
  const [deletedTitle] = useState(deletedTask);
  const messageBox = useRef<HTMLParagraphElement>(null);
  const question = useRef<HTMLHeadingElement>(null);
  const more = useRef<HTMLButtonElement>(null);
  const statusButton = useRef<HTMLButtonElement>(null);
  const canManage = can(session.role, 'projects:manage');

  const pageName = project?.name ?? t('platform.modules.projects.title');
  useEffect(() => {
    document.title = `${pageName} · ${t('platform.app.name')}`;
  }, [pageName, t]);

  // "Saved" is said once: going back or reloading doesn't say it again.
  useEffect(() => {
    if (done === undefined && deletedTask === undefined) return;
    void navigate(
      { search: location.search },
      { replace: true, state: (list === undefined ? {} : { list }) satisfies ProjectState },
    );
  }, [done, deletedTask, list, location.search, navigate]);

  // The button that was pressed may have made way for another, so the message takes the focus.
  useEffect(() => {
    if (message !== undefined) messageBox.current?.focus();
  }, [message]);

  // The question has the focus, whether it was asked from the menu or a button.
  useEffect(() => {
    if (asking !== undefined) question.current?.focus();
  }, [asking]);

  const tasksHere = useMemo(() => tasksOf(id), [id]);
  const people = useMemo(() => {
    const { compare } = new Intl.Collator(language);
    return [...(project?.members ?? [])].sort((a, b) => compare(a.name, b.name));
  }, [project, language]);

  const back = (
    <Link to={`${projectsHref(workspace)}${list ?? ''}`} className="text-link privacy-back">
      <ArrowLeft className="button-icon" aria-hidden="true" />
      {t('projects.back')}
    </Link>
  );
  if (project === undefined || load !== 'ready') {
    return <NotLoaded load={load} retry={retry} back={back} of="projects" />;
  }
  const { name, status, customer, createdBy, tasks, openTasks } = project;
  const archived = status === 'archived';

  /** What went wrong with an action. A page that was behind shows how the project looks now. */
  async function refused(error: unknown): Promise<void> {
    if (error instanceof ApiError && error.status === 401) return sessionEnded();
    if (error instanceof ApiError && error.status === 404) return gone();
    const hasTasks = error instanceof ApiError && error.code === 'PROJECT_HAS_TASKS';
    if (hasTasks || (error instanceof ApiError && error.code === 'CHANGED_MEANWHILE')) {
      try {
        replace(await api.get<Project>(path));
        return hasTasks
          ? setAsking('hasTasks')
          : setMessage({ tone: 'alert', problem: 'meanwhile' });
      } catch {
        // It can't be shown either, so the action has simply failed.
      }
    }
    setMessage({ tone: 'alert', problem: 'failed' });
  }

  async function change(to: ProjectStatus, says: 'done' | 'reopened' | 'archived' | 'restored') {
    if (busy !== undefined) return;
    setMessage(undefined);
    setAsking(undefined);
    setBusy('status');
    try {
      const body: ProjectStatusChange = { from: status, to };
      replace(await api.post<Project>(`${path}/status`, body));
      setMessage({ tone: 'notice', done: says });
    } catch (error) {
      await refused(error);
    } finally {
      setBusy(undefined);
    }
  }

  async function remove(): Promise<void> {
    if (busy !== undefined) return;
    setMessage(undefined);
    setBusy('delete');
    try {
      await api.delete(path);
      void navigate(`${projectsHref(workspace)}${list ?? ''}`, {
        replace: true,
        state: { deleted: name } satisfies ProjectsState,
      });
    } catch (error) {
      setAsking(undefined);
      await refused(error);
    } finally {
      setBusy(undefined);
    }
  }

  function ask(what: Asked): void {
    setMessage(undefined);
    setAsking(what);
  }

  /** Finishing or archiving it asks first, if tasks in it are still open. */
  function finish(to: 'done' | 'archived'): void {
    if (openTasks > 0) ask(to === 'done' ? 'done' : 'archive');
    else void change(to, to);
  }

  function textOf(shown: Message): string {
    if (shown.tone === 'alert') {
      return shown.problem === 'meanwhile'
        ? t('projects.detail.meanwhile')
        : t('projects.detail.actionFailed');
    }
    return {
      added: t('projects.detail.wasAdded', { name }),
      saved: t('projects.detail.wasSaved'),
      done: t('projects.detail.wasDone', { name }),
      reopened: t('projects.detail.wasReopened', { name }),
      archived: t('projects.detail.wasArchived', { name }),
      restored: t('projects.detail.wasRestored', { name }),
    }[shown.done];
  }

  const number = new Intl.NumberFormat(language);
  const day = (iso: string) =>
    new Intl.DateTimeFormat(language, { dateStyle: 'long' }).format(new Date(iso));
  const created = day(project.createdAt);
  // The next step: a finished project opens again, and an archived one comes back.
  const next = {
    active: { icon: CircleCheck, label: 'markDone', to: 'done', says: 'done' },
    done: { icon: RotateCcw, label: 'reopen', to: 'active', says: 'reopened' },
    archived: { icon: ArchiveRestore, label: 'restore', to: 'active', says: 'restored' },
  } as const;
  const { icon: NextIcon, label, to, says } = next[status];

  return (
    <div className="members-page customer-page">
      <div className="customer-header">
        <div className="customer-who">
          {back}
          <h2 className="members-title customer-title">
            <bdi>{name}</bdi>
          </h2>
          <p className="customer-kind project-status">
            <ProjectStatusTag status={status} />
          </p>
        </div>
        {canManage && (
          <div className="customer-actions">
            {!archived && (
              <Link
                to={editProjectHref(workspace, id)}
                state={(list === undefined ? {} : { list }) satisfies ProjectState}
                className="button-secondary"
              >
                <Pencil className="button-icon" aria-hidden="true" />
                {t('projects.detail.edit')}
              </Link>
            )}
            <button
              ref={statusButton}
              type="button"
              className="button-secondary"
              aria-busy={busy === 'status'}
              onClick={() => (to === 'done' ? finish(to) : void change(to, says))}
            >
              <NextIcon className="button-icon" aria-hidden="true" />
              {t(`projects.detail.${label}`)}
            </button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <IconButton ref={more} label={t('projects.detail.more', { name })}>
                  <Ellipsis className="size-5" aria-hidden="true" />
                </IconButton>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                onCloseAutoFocus={(event) => {
                  // The question asked from the menu has the focus, not the menu's button.
                  if (question.current === null) return;
                  event.preventDefault();
                  question.current.focus();
                }}
              >
                {!archived && (
                  <>
                    <DropdownMenuItem onSelect={() => finish('archived')}>
                      <Archive className="menu-item-icon" aria-hidden="true" />
                      {t('projects.detail.archive')}
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                  </>
                )}
                <DropdownMenuItem
                  className="menu-item-danger"
                  onSelect={() => ask(tasks > 0 ? 'hasTasks' : 'delete')}
                >
                  <Trash2 className="menu-item-icon" aria-hidden="true" />
                  {t('projects.detail.delete')}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        )}
      </div>

      {message !== undefined && (
        <p
          ref={messageBox}
          tabIndex={-1}
          className={message.tone === 'alert' ? 'form-alert' : 'form-notice'}
          role={message.tone === 'alert' ? 'alert' : 'status'}
        >
          {textOf(message)}
        </p>
      )}
      {message === undefined && deletedTitle !== undefined && (
        <p className="form-notice" role="status">
          {t('tasks.list.deleted', { title: deletedTitle })}
        </p>
      )}

      {asking !== undefined && (
        <section className="card members-card project-question" aria-labelledby="project-question">
          <h3 id="project-question" ref={question} tabIndex={-1} className="members-card-title">
            {
              {
                delete: t('projects.detail.deleteTitle', { name }),
                done: t('projects.detail.doneTitle', { name }),
                archive: t('projects.detail.archiveTitle', { name }),
                hasTasks: t('projects.detail.hasTasksTitle', { name }),
              }[asking]
            }
          </h3>
          {(asking === 'done' || asking === 'archive') && (
            <p className="members-card-intro">
              {t('projects.detail.openTasks', { open: number.format(openTasks) })}
            </p>
          )}
          <p className="members-card-intro">
            {
              {
                delete: t('projects.detail.deleteBody'),
                done: t('projects.detail.doneBody'),
                archive: t('projects.detail.archiveBody'),
                hasTasks: archived
                  ? t('projects.detail.hasTasksArchived')
                  : t('projects.detail.hasTasks'),
              }[asking]
            }
          </p>
          <div className="button-row">
            {asking === 'delete' && (
              <button
                type="button"
                className="button-primary button-danger"
                aria-busy={busy === 'delete'}
                onClick={() => void remove()}
              >
                {busy === 'delete'
                  ? t('projects.detail.deleting')
                  : t('projects.detail.deleteConfirm')}
              </button>
            )}
            {asking === 'done' && (
              <button
                type="button"
                className="button-primary"
                onClick={() => void change('done', 'done')}
              >
                {t('projects.detail.markDone')}
              </button>
            )}
            {(asking === 'archive' || (asking === 'hasTasks' && !archived)) && (
              <button
                type="button"
                className="button-primary"
                onClick={() =>
                  asking === 'archive' ? void change('archived', 'archived') : finish('archived')
                }
              >
                {t('projects.detail.archive')}
              </button>
            )}
            <button
              type="button"
              className="button-secondary"
              onClick={() => {
                setAsking(undefined);
                // Back to the button it was asked from.
                (asking === 'done' ? statusButton : more).current?.focus();
              }}
            >
              {asking === 'delete' || asking === 'hasTasks'
                ? t('projects.detail.keep')
                : t('projects.form.cancel')}
            </button>
          </div>
        </section>
      )}

      <section className="card members-card" aria-labelledby="project-about">
        <h3 id="project-about" className="members-card-title">
          {t('projects.detail.aboutTitle')}
        </h3>
        {archived && <p className="members-card-intro">{t('projects.detail.isArchived')}</p>}
        {project.description === null ? (
          <p className="project-text staff-empty">{t('projects.detail.noDescription')}</p>
        ) : (
          <p className="note-body project-text" dir="auto">
            {project.description}
          </p>
        )}
        <dl className="customer-details">
          <div className="customer-detail">
            <dt>{t('projects.detail.customer')}</dt>
            <dd>
              {customer === null ? (
                <span className="staff-empty">{t('projects.detail.noCustomer')}</span>
              ) : (
                <span className="staff-name">
                  <Link className="customer-link" to={customerHref(workspace, customer.id)}>
                    <bdi>{customer.name}</bdi>
                  </Link>
                  {customer.archived && (
                    <span className="member-tag" data-tone="warning">
                      {t('customers.archived')}
                    </span>
                  )}
                </span>
              )}
            </dd>
          </div>
          <div className="customer-detail">
            <dt>{t('projects.detail.tasks')}</dt>
            <dd>
              {tasks === 0 ? (
                <span className="staff-empty">{t('projects.detail.noTasks')}</span>
              ) : (
                t('projects.detail.taskCount', {
                  open: number.format(openTasks),
                  all: number.format(tasks),
                })
              )}
            </dd>
          </div>
        </dl>
        <p className="customer-dates">
          <span>
            {createdBy === undefined && t('projects.detail.created', { date: created })}
            {createdBy === null && t('projects.detail.createdByFormer', { date: created })}
            {typeof createdBy === 'string' &&
              t('projects.detail.createdBy', { name: createdBy, date: created })}
          </span>
          {project.updatedAt !== project.createdAt && (
            <span>{t('projects.detail.changed', { date: day(project.updatedAt) })}</span>
          )}
        </p>
      </section>

      <section className="card members-card" aria-labelledby="project-people">
        <h3 id="project-people" className="members-card-title">
          {t('projects.detail.peopleTitle')}
        </h3>
        {people.length === 0 ? (
          <p className="members-card-intro">
            {archived ? t('projects.detail.nobodyArchived') : t('projects.detail.nobody')}
          </p>
        ) : (
          <ul className="project-people">
            {people.map((person) => (
              <li key={person.id} className="staff-name">
                <bdi>{person.name}</bdi>
                {!person.active && <SwitchedOff />}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="leave-section" aria-labelledby="project-tasks">
        <TaskViews
          start={tasksHere}
          readOnly={archived}
          onChanged={countAgain}
          heading={
            <h3 id="project-tasks" className="members-card-title">
              {t('projects.detail.tasks')}
            </h3>
          }
          actions={
            status === 'active' && (
              <Link
                to={newTaskHref(workspace, id)}
                state={{ from: { project: id, query: location.search } } satisfies TaskState}
                className="button-secondary"
              >
                <Plus className="button-icon" aria-hidden="true" />
                {t('tasks.list.add')}
              </Link>
            )
          }
        />
      </section>
    </div>
  );
}
