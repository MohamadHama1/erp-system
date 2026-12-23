// One task (SPEC-tasks §4, §13, T39), at /c/<workspace>/tasks/<id>: where it stands, what's to be
// done, whose it is and until when, and what people say about it (§8, T41).
// - Its status is the main thing to change, so it's changed right here. The change says which status
//   it started from, so a page that's behind changes nothing and shows the task as it is now.
// - In an archived project a task can only be read.
// - Whoever created it, and any Owner or Manager, can delete it. The server checks each action
//   again (ADM-1).
import { ArrowLeft, Ellipsis, Pencil, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { reachOf } from '../../../shared/identity/permissions.ts';
import {
  taskStatuses,
  type Task,
  type TaskStatus,
  type TaskStatusChange,
} from '../../../shared/tasks/task.ts';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../../components/ui/dropdown-menu.tsx';
import { IconButton } from '../../components/ui/icon-button.tsx';
import { NotLoaded, useLoaded } from '../../components/useLoaded.tsx';
import { ApiError, api } from '../../lib/api.ts';
import { formatDay } from '../../lib/dates.ts';
import { usePreferences } from '../../lib/PreferencesProvider.tsx';
import { useSession } from '../identity/session.tsx';
import {
  editTaskHref,
  originHref,
  projectHref,
  type ProjectState,
  type TasksState,
  type TaskState,
} from './paths.ts';
import { ProjectStatusTag, SwitchedOff } from './ProjectTags.tsx';
import { TaskComments } from './TaskComments.tsx';
import { DueTag, PriorityTag, statusIcons, TaskStatusTag } from './TaskTags.tsx';

type Message = 'added' | 'saved' | 'failed' | 'meanwhile';

export default function TaskPage() {
  const { t } = useTranslation();
  const { language } = usePreferences();
  const { workspace = '', id = '' } = useParams();
  const { session } = useSession();
  const navigate = useNavigate();
  const location = useLocation();
  const { from, done } = (location.state ?? {}) as TaskState;
  const path = `/api/c/${encodeURIComponent(workspace)}/tasks/${encodeURIComponent(id)}`;
  const { load, data: task, set, gone, retry, sessionEnded } = useLoaded<Task>(path);

  const [message, setMessage] = useState<Message | undefined>(done);
  /** Said beside the status, which stays where it is: the button pressed keeps the focus. */
  const [statusSaved, setStatusSaved] = useState(false);
  const [busy, setBusy] = useState<TaskStatus | 'delete' | undefined>();
  const [asking, setAsking] = useState(false);
  const messageBox = useRef<HTMLParagraphElement>(null);
  const question = useRef<HTMLHeadingElement>(null);
  const more = useRef<HTMLButtonElement>(null);
  /** Leaving a task that's just been deleted asks nothing about a half-written comment on it. */
  const deleted = useRef(false);

  const pageName = task?.title ?? t('platform.modules.tasks.title');
  useEffect(() => {
    document.title = `${pageName} · ${t('platform.app.name')}`;
  }, [pageName, t]);

  // "Saved" is said once: going back or reloading doesn't say it again.
  useEffect(() => {
    if (done === undefined) return;
    void navigate(location.pathname, {
      replace: true,
      state: (from === undefined ? {} : { from }) satisfies TaskState,
    });
  }, [done, from, location.pathname, navigate]);

  useEffect(() => {
    if (message !== undefined) messageBox.current?.focus();
  }, [message]);

  const back = (
    <Link to={originHref(workspace, from)} className="text-link privacy-back">
      <ArrowLeft className="button-icon" aria-hidden="true" />
      {from?.project === undefined ? t('tasks.back') : t('tasks.backToProject')}
    </Link>
  );
  if (task === undefined || load !== 'ready') {
    return <NotLoaded load={load} retry={retry} back={back} of="tasks" />;
  }
  const { title, project, assignee, dueOn, status, createdBy, updatedBy } = task;
  const archived = project?.status === 'archived';
  const kept: TaskState = from === undefined ? {} : { from };

  /** What went wrong with an action. A page that was behind shows how the task looks now. */
  async function refused(error: unknown): Promise<void> {
    if (error instanceof ApiError && error.status === 401) return sessionEnded();
    if (error instanceof ApiError && error.status === 404) return gone();
    if (error instanceof ApiError && error.status === 409) {
      try {
        set(await api.get<Task>(path));
        return setMessage('meanwhile');
      } catch {
        // It can't be shown either, so the action has simply failed.
      }
    }
    setMessage('failed');
  }

  async function move(to: TaskStatus): Promise<void> {
    if (busy !== undefined || to === status) return;
    setMessage(undefined);
    setAsking(false);
    setStatusSaved(false);
    setBusy(to);
    try {
      const body: TaskStatusChange = { from: status, to };
      set(await api.post<Task>(`${path}/status`, body));
      setStatusSaved(true);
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
      deleted.current = true;
      void navigate(originHref(workspace, from), {
        replace: true,
        state:
          from?.project === undefined
            ? ({ deleted: title } satisfies TasksState)
            : ({ deletedTask: title } satisfies ProjectState),
      });
    } catch (error) {
      setAsking(false);
      await refused(error);
    } finally {
      setBusy(undefined);
    }
  }

  const day = (iso: string) =>
    new Intl.DateTimeFormat(language, { dateStyle: 'long' }).format(new Date(iso));
  const isAlert = message === 'failed' || message === 'meanwhile';

  return (
    <div className="members-page customer-page">
      <div className="customer-header">
        <div className="customer-who">
          {back}
          <h2 className="members-title customer-title">
            <bdi>{title}</bdi>
          </h2>
        </div>
        {!archived && (
          <div className="customer-actions">
            <Link to={editTaskHref(workspace, id)} state={kept} className="button-secondary">
              <Pencil className="button-icon" aria-hidden="true" />
              {t('projects.detail.edit')}
            </Link>
            {task.canDelete && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <IconButton ref={more} label={t('tasks.detail.more', { title })}>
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
                  <DropdownMenuItem
                    className="menu-item-danger"
                    onSelect={() => {
                      setMessage(undefined);
                      setAsking(true);
                    }}
                  >
                    <Trash2 className="menu-item-icon" aria-hidden="true" />
                    {t('projects.detail.delete')}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
        )}
      </div>

      {message !== undefined && (
        <p
          ref={messageBox}
          tabIndex={-1}
          className={isAlert ? 'form-alert' : 'form-notice'}
          role={isAlert ? 'alert' : 'status'}
        >
          {
            {
              added: t('tasks.detail.wasAdded', { title }),
              saved: t('projects.detail.wasSaved'),
              failed: t('projects.detail.actionFailed'),
              meanwhile: t('tasks.detail.meanwhile'),
            }[message]
          }
        </p>
      )}

      {asking && (
        <section className="card members-card project-question" aria-labelledby="task-delete">
          <h3 id="task-delete" ref={question} tabIndex={-1} className="members-card-title">
            {t('tasks.detail.deleteTitle', { title })}
          </h3>
          <p className="members-card-intro">{t('tasks.detail.deleteBody')}</p>
          <div className="button-row">
            <button
              type="button"
              className="button-primary button-danger"
              aria-busy={busy === 'delete'}
              onClick={() => void remove()}
            >
              {busy === 'delete' ? t('projects.detail.deleting') : t('tasks.detail.deleteConfirm')}
            </button>
            <button
              type="button"
              className="button-secondary"
              onClick={() => {
                setAsking(false);
                more.current?.focus();
              }}
            >
              {t('tasks.detail.keep')}
            </button>
          </div>
        </section>
      )}

      {archived ? (
        <div className="task-status">
          <TaskStatusTag status={status} />
          <p className="task-status-note">{t('tasks.detail.isArchived')}</p>
        </div>
      ) : (
        <div className="task-status">
          <div className="segmented" role="group" aria-label={t('tasks.fields.status')}>
            {taskStatuses.map((one) => {
              const Icon = statusIcons[one];
              return (
                <button
                  key={one}
                  type="button"
                  className="segment"
                  aria-pressed={one === status}
                  aria-busy={busy === one}
                  onClick={() => void move(one)}
                >
                  <Icon className="segment-icon" aria-hidden="true" />
                  {t(`tasks.statuses.${one}`)}
                </button>
              );
            })}
          </div>
          <p className="task-status-note" role="status">
            {statusSaved && t('projects.detail.wasSaved')}
          </p>
        </div>
      )}

      <section className="card members-card" aria-labelledby="task-about">
        <h3 id="task-about" className="members-card-title">
          {t('tasks.detail.aboutTitle')}
        </h3>
        {task.description === null ? (
          <p className="project-text staff-empty">{t('projects.detail.noDescription')}</p>
        ) : (
          <p className="note-body project-text" dir="auto">
            {task.description}
          </p>
        )}
        <dl className="customer-details">
          <div className="customer-detail">
            <dt>{t('tasks.fields.assignee')}</dt>
            <dd>
              {assignee === null ? (
                <span className="staff-empty">{t('tasks.unassigned')}</span>
              ) : (
                <span className="staff-name">
                  <bdi>{assignee.name}</bdi>
                  {!assignee.active && <SwitchedOff />}
                </span>
              )}
            </dd>
          </div>
          <div className="customer-detail">
            <dt>{t('tasks.fields.dueOn')}</dt>
            <dd>
              {dueOn === null ? (
                <span className="staff-empty">{t('tasks.noDate')}</span>
              ) : (
                <span className="staff-name">
                  {formatDay(dueOn, language)}
                  <DueTag due={task.due} />
                </span>
              )}
            </dd>
          </div>
          <div className="customer-detail">
            <dt>{t('tasks.fields.project')}</dt>
            <dd>
              {project === null ? (
                <span className="staff-empty">{t('tasks.noProject')}</span>
              ) : (
                <span className="staff-name">
                  <Link className="customer-link" to={projectHref(workspace, project.id)}>
                    <bdi>{project.name}</bdi>
                  </Link>
                  {project.status !== 'active' && <ProjectStatusTag status={project.status} />}
                </span>
              )}
            </dd>
          </div>
          <div className="customer-detail">
            <dt>{t('tasks.fields.priority')}</dt>
            <dd>
              <PriorityTag priority={task.priority} />
            </dd>
          </div>
        </dl>
        <p className="customer-dates">
          <span>
            {createdBy === null
              ? t('tasks.detail.createdByFormer', { date: day(task.createdAt) })
              : t('tasks.detail.createdBy', { name: createdBy, date: day(task.createdAt) })}
          </span>
          {task.updatedAt !== task.createdAt && (
            <span>
              {updatedBy === null
                ? t('tasks.detail.changedByFormer', { date: day(task.updatedAt) })
                : t('tasks.detail.changedBy', { name: updatedBy, date: day(task.updatedAt) })}
            </span>
          )}
          {task.doneAt !== null && (
            <span>{t('tasks.list.finished', { date: day(task.doneAt) })}</span>
          )}
        </p>
      </section>

      <TaskComments
        key={path}
        path={path}
        inProject={project !== null}
        archived={archived}
        canManage={reachOf(session.role, 'tasks:write') === 'all'}
        letGo={deleted}
        onSessionEnded={sessionEnded}
        onGone={gone}
      />
    </div>
  );
}
