// Creating and editing a task (SPEC-tasks §4, §5, §13, T39), at /c/<workspace>/tasks/new and
// …/tasks/<id>/edit: one form.
// - It's checked with the server's own schema first, and the server's answer has the final say.
//   What's wrong shows next to its field, and the first such field takes focus.
// - Whom it can be given to depends on the project, so choosing another project brings its people,
//   and says when whoever had the task isn't one of them.
// - If someone else saved in between, nothing is overwritten: the page offers their version.
// - Leaving with unsaved changes asks first.
import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { cannotBeChosen, type AssignablePeople } from '../../../shared/tasks/project.ts';
import {
  firstDue,
  lastDue,
  maxTaskDescriptionLength,
  maxTitleLength,
  mustBeOwn,
  taskPriorities,
  taskStatuses,
  type ProjectChoices,
  type Task,
  type TaskSave,
} from '../../../shared/tasks/task.ts';
import { DateField, SelectField, TextField } from '../../components/ui/fields.tsx';
import { UnsavedChanges } from '../../components/ui/UnsavedChanges.tsx';
import { Blocked, NotLoaded, useLoaded, type Loaded } from '../../components/useLoaded.tsx';
import { ApiError, api } from '../../lib/api.ts';
import { fieldCodesFromServer, type FieldCodes } from '../../lib/field-codes.ts';
import { usePreferences } from '../../lib/PreferencesProvider.tsx';
import { useSession } from '../identity/session.tsx';
import { originHref, taskHref, type TaskState } from './paths.ts';
import {
  assigneeChoices,
  assigneeIn,
  bodyOfTask,
  checkTask,
  draftOfTask,
  emptyTaskDraft,
  projectChoices,
  sameTask,
  type TaskDraft,
} from './task-draft.ts';

type Problem = 'failed' | 'conflict' | 'archived';

/** The fields in the order they're shown, so the first wrong one takes focus. */
const fieldOrder = [
  'title',
  'description',
  'projectId',
  'assigneeId',
  'dueOn',
  'priority',
  'status',
] as const;

/** A longer text can be pasted and is then said to be too long, rather than cut without a word. */
const roomToPaste = maxTaskDescriptionLength * 10;

/** What the form needs before it can be filled in. */
interface FormData {
  choices: ProjectChoices;
  /** Whom it can be given to in its project, or undefined when that's out of reach by now. */
  people: AssignablePeople | undefined;
  projectId: string;
  /** Left out for a new task. */
  task: Task | undefined;
}

const baseOf = (workspace: string) => `/api/c/${encodeURIComponent(workspace)}/tasks`;

async function peopleIn(base: string, projectId: string): Promise<AssignablePeople | undefined> {
  const query = projectId === '' ? '' : `?project=${encodeURIComponent(projectId)}`;
  try {
    return await api.get<AssignablePeople>(`${base}/people${query}`);
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return undefined;
    throw error;
  }
}

async function formData(
  base: string,
  { id, wanted }: { id: string | undefined; wanted: string | null },
): Promise<FormData> {
  const [choices, task] = await Promise.all([
    api.get<ProjectChoices>(`${base}/projects`),
    id === undefined ? undefined : api.get<Task>(`${base}/${encodeURIComponent(id)}`),
  ]);
  // A new task can start in the project it was asked for from, while that takes new ones.
  const open = choices.projects.find(
    ({ id: one, status }) => one === wanted && status === 'active',
  );
  const projectId = (task === undefined ? open?.id : task.project?.id) ?? '';
  return { choices, task, projectId, people: await peopleIn(base, projectId) };
}

export default function TaskFormPage() {
  const { t } = useTranslation();
  const { workspace = '', id } = useParams();
  const location = useLocation();
  const { from } = (location.state ?? {}) as TaskState;
  const wanted = new URLSearchParams(location.search).get('project');
  const load = useCallback(
    () => formData(baseOf(workspace), { id, wanted }),
    [workspace, id, wanted],
  );
  const loaded = useLoaded(load);
  if (loaded.data === undefined || loaded.load !== 'ready') {
    const back = (
      <Link to={originHref(workspace, from)} className="text-link">
        {t('tasks.back')}
      </Link>
    );
    return <NotLoaded {...loaded} back={back} of="tasks" />;
  }
  const { task } = loaded.data;
  if (id !== undefined && task?.project?.status === 'archived') {
    return (
      <Blocked
        title={t('tasks.form.editTitle', { title: task.title })}
        text={t('tasks.form.isArchived')}
      >
        <Link to={taskHref(workspace, id)} className="button-secondary">
          {t('tasks.form.openTask')}
        </Link>
      </Blocked>
    );
  }
  return <TaskForm key={id ?? 'new'} workspace={workspace} loaded={loaded} data={loaded.data} />;
}

interface TaskFormProps {
  workspace: string;
  loaded: Loaded<FormData>;
  data: FormData;
}

function TaskForm({ workspace, loaded, data }: TaskFormProps) {
  const { t } = useTranslation();
  const { language } = usePreferences();
  const { role } = useSession().session;
  const navigate = useNavigate();
  const { from } = (useLocation().state ?? {}) as TaskState;
  const id = useId();
  const base = baseOf(workspace);

  const [original, setOriginal] = useState(() => startOf(data));
  const [draft, setDraft] = useState(original.draft);
  const [choices, setChoices] = useState(data.choices);
  const [people, setPeople] = useState(data.people);
  const [errors, setErrors] = useState<FieldCodes>({});
  const [problem, setProblem] = useState<Problem | undefined>();
  const [nowCurrent, setNowCurrent] = useState(false);
  const [dropped, setDropped] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const problemBox = useRef<HTMLDivElement>(null);
  // Counts up with every project chosen, so a slow answer about an earlier one is dropped.
  const projectNumber = useRef(0);
  // What's chosen by the time an answer arrives, rather than when it was asked for.
  const latest = useRef(draft);
  useEffect(() => {
    latest.current = draft;
  }, [draft]);
  // Set once a save has gone through, so leaving for the task's page doesn't ask.
  const saved = useRef(false);

  const { task } = original;
  const path = task === undefined ? base : `${base}/${encodeURIComponent(task.id)}`;
  const heading =
    task === undefined
      ? t('tasks.list.add')
      : t('tasks.form.editTitle', { title: original.draft.title });
  useEffect(() => {
    document.title = `${heading} · ${t('platform.app.name')}`;
  }, [heading, t]);

  useEffect(() => {
    if (problem !== undefined) problemBox.current?.focus();
  }, [problem]);

  const unsaved = useCallback(
    () => !saved.current && !sameTask(draft, original.draft),
    [draft, original],
  );

  /** The task as the form starts with it. An Employee's without a project is their own (§5). */
  function startOf(found: FormData) {
    const { task: existing, projectId, people: there } = found;
    if (existing !== undefined) return { task: existing, draft: draftOfTask(existing) };
    const assigneeId = there === undefined ? '' : assigneeIn(there, '', role, projectId || null);
    return { task: undefined, draft: { ...emptyTaskDraft, projectId, assigneeId } };
  }

  const kept: TaskState = from === undefined ? {} : { from };
  const back =
    task === undefined
      ? { to: originHref(workspace, from) }
      : { to: taskHref(workspace, task.id), state: kept };

  /** Its project hasn't changed, so what it had there can stay, whoever that is by now. */
  const inOwnProject = task !== undefined && draft.projectId === original.draft.projectId;
  const assignees = assigneeChoices(people, inOwnProject ? task.assignee : null, language);
  const own = mustBeOwn(role, draft.projectId || null);

  function edit(change: Partial<TaskDraft>): void {
    setDraft((current) => ({ ...current, ...change }));
    setNowCurrent(false);
    setDropped(undefined);
    setErrors((current) => {
      const rest = { ...current };
      for (const field of Object.keys(change)) delete rest[field];
      return rest;
    });
  }

  function showErrors(codes: FieldCodes): void {
    setErrors(codes);
    const first = fieldOrder.find((field) => codes[field] !== undefined);
    if (first === undefined) setProblem('failed');
    else document.getElementById(`${id}-${first}`)?.focus();
  }

  /** Another project has other people: whoever was chosen stays only if they're one of them. */
  async function moveTo(projectId: string): Promise<void> {
    projectNumber.current += 1;
    const number = projectNumber.current;
    const { projectId: before } = draft;
    edit({ projectId });
    setAsking(true);
    try {
      const there = await peopleIn(base, projectId);
      if (number !== projectNumber.current) return;
      if (there === undefined) return await refresh({ ...draft, projectId: before }, 'projectId');
      const { assigneeId } = latest.current;
      const next = assigneeIn(there, assigneeId, role, projectId || null);
      if (assigneeId !== '' && next === '') {
        setDropped(assignees.find((person) => person.id === assigneeId)?.name);
      }
      setPeople(there);
      setDraft((current) => ({ ...current, assigneeId: next }));
    } catch (error) {
      if (number !== projectNumber.current) return;
      if (error instanceof ApiError && error.status === 401) return loaded.sessionEnded();
      setDraft((current) => ({ ...current, projectId: before }));
      setErrors((current) => ({ ...current, projectId: 'not_loaded' }));
    } finally {
      if (number === projectNumber.current) setAsking(false);
    }
  }

  /** The project or the person can't be chosen any more: what's offered is brought up to date. */
  async function refresh(from: TaskDraft, field: 'projectId' | 'assigneeId'): Promise<void> {
    const now = await api.get<ProjectChoices>(`${base}/projects`);
    const offered = projectChoices(now, task?.project ?? null, language);
    const stillThere = offered.some((project) => project.id === from.projectId);
    const projectId = stillThere ? from.projectId : original.draft.projectId;
    const there = await peopleIn(base, projectId);
    const same = projectId === original.draft.projectId;
    const assigneeId =
      there === undefined || (same && from.assigneeId === original.draft.assigneeId)
        ? original.draft.assigneeId
        : assigneeIn(there, from.assigneeId, role, projectId || null);
    setChoices(now);
    setPeople(there);
    setDraft((current) => ({ ...current, projectId, assigneeId }));
    showErrors({ [field]: cannotBeChosen });
  }

  async function refused(error: unknown): Promise<void> {
    if (!(error instanceof ApiError)) setProblem('failed');
    else if (error.status === 401) loaded.sessionEnded();
    else if (error.status === 404 && task !== undefined) loaded.gone();
    else if (error.code === 'CHANGED_MEANWHILE') setProblem('conflict');
    else if (error.code === 'PROJECT_ARCHIVED' && inOwnProject) setProblem('archived');
    else if (error.code === 'PROJECT_ARCHIVED' || error.code === 'PROJECT_DONE') {
      await refresh(draft, 'projectId');
    } else if (error.status === 422) {
      const codes = fieldCodesFromServer(error.fields);
      if (codes['projectId'] !== undefined) await refresh(draft, 'projectId');
      else if (codes['assigneeId'] !== undefined) await refresh(draft, 'assigneeId');
      else showErrors(codes);
    } else setProblem('failed');
  }

  async function save(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (busy || asking) return;
    setProblem(undefined);
    setNowCurrent(false);
    const wrong = checkTask(draft);
    if (wrong !== undefined) {
      showErrors(wrong);
      return;
    }
    setErrors({});
    setBusy(true);
    try {
      const body = bodyOfTask(draft);
      const { id: savedId } =
        task === undefined
          ? await api.post<Task>(path, body)
          : await api.put<Task>(path, { ...body, updatedAt: task.updatedAt } satisfies TaskSave);
      saved.current = true;
      void navigate(taskHref(workspace, savedId), {
        replace: true,
        state: { ...kept, done: task === undefined ? 'added' : 'saved' } satisfies TaskState,
      });
    } catch (error) {
      await refused(error).catch(() => setProblem('failed'));
    } finally {
      setBusy(false);
    }
  }

  async function takeCurrent(): Promise<void> {
    setBusy(true);
    try {
      const found = await formData(base, { id: task?.id, wanted: null });
      const current = startOf(found);
      setOriginal(current);
      setDraft(current.draft);
      setChoices(found.choices);
      setPeople(found.people);
      setErrors({});
      setDropped(undefined);
      setProblem(current.task?.project?.status === 'archived' ? 'archived' : undefined);
      setNowCurrent(current.task?.project?.status !== 'archived');
    } catch (error) {
      await refused(error);
    } finally {
      setBusy(false);
    }
  }

  function errorOf(field: (typeof fieldOrder)[number]): string | undefined {
    const code = errors[field];
    if (code === undefined) return undefined;
    if (field === 'title' && code === 'too_small') return t('tasks.form.errors.title');
    if (field === 'description' && code === 'too_big') {
      const count = new Intl.NumberFormat(language);
      return t('projects.form.errors.description', {
        max: count.format(maxTaskDescriptionLength),
        length: count.format(draft.description.trim().length),
      });
    }
    if (field === 'projectId') {
      return code === 'not_loaded' ? t('tasks.form.errors.people') : t('tasks.form.errors.project');
    }
    if (field === 'assigneeId') return t('tasks.form.errors.assignee');
    if (field === 'dueOn') return t('tasks.form.errors.dueOn');
    return t('projects.form.errors.invalid');
  }

  // Who can read it, so nobody writes down what those people shouldn't know.
  const readers =
    draft.projectId === '' ? t('tasks.form.hintWithout') : t('projects.form.descriptionHint');
  return (
    <div className="members-page customer-form">
      <UnsavedChanges unsaved={unsaved} />
      <div className="members-header">
        <h2 className="members-title">
          <bdi>{heading}</bdi>
        </h2>
        {task === undefined && <p className="members-intro">{t('tasks.form.newIntro')}</p>}
      </div>

      {problem !== undefined && (
        <div ref={problemBox} tabIndex={-1} className="form-alert" role="alert">
          <p>
            {problem === 'conflict' && t('tasks.form.conflict')}
            {problem === 'archived' && t('tasks.form.isArchived')}
            {problem === 'failed' && t('projects.form.failed')}
          </p>
          {problem === 'conflict' && (
            <button
              type="button"
              className="button-secondary"
              disabled={busy}
              onClick={() => void takeCurrent()}
            >
              {t('projects.form.showCurrent')}
            </button>
          )}
          {problem === 'archived' && (
            <Link {...back} className="button-secondary">
              {t('tasks.form.openTask')}
            </Link>
          )}
        </div>
      )}
      {nowCurrent && (
        <p className="form-notice" role="status">
          {t('projects.form.nowCurrent')}
        </p>
      )}

      <form className="customer-form-parts" noValidate onSubmit={(event) => void save(event)}>
        <section className="card members-card" aria-label={heading}>
          <div className="company-fields leave-fields">
            <TextField
              id={`${id}-title`}
              label={t('tasks.fields.title')}
              hint={readers}
              value={draft.title}
              error={errorOf('title')}
              maxLength={maxTitleLength}
              wide
              onChange={(title) => edit({ title })}
            />
            <TextField
              id={`${id}-description`}
              label={t('projects.form.description')}
              hint={readers}
              value={draft.description}
              error={errorOf('description')}
              maxLength={roomToPaste}
              lines={6}
              wide
              onChange={(description) => edit({ description })}
            />
            <SelectField<string>
              id={`${id}-projectId`}
              label={t('tasks.fields.project')}
              value={draft.projectId}
              error={errorOf('projectId')}
              placeholder={t('tasks.noProject')}
              options={projectChoices(choices, task?.project ?? null, language).map(
                ({ id: value, name }) => ({ value, label: name }),
              )}
              onChange={(projectId) => void moveTo(projectId)}
            />
            <SelectField<string>
              id={`${id}-assigneeId`}
              label={t('tasks.fields.assignee')}
              hint={own ? t('tasks.form.assigneeOwn') : undefined}
              value={draft.assigneeId}
              error={errorOf('assigneeId')}
              {...(own ? {} : { placeholder: t('tasks.unassigned') })}
              options={assignees.map(({ id: value, name, active }) => ({
                value,
                label: active ? name : t('tasks.personOff', { name }),
              }))}
              onChange={(assigneeId) => edit({ assigneeId })}
            />
            <p className="field-wide task-dropped" role="status">
              {dropped !== undefined && t('tasks.form.assigneeDropped', { name: dropped })}
            </p>
            <DateField
              id={`${id}-dueOn`}
              label={t('tasks.fields.dueOn')}
              value={draft.dueOn}
              error={errorOf('dueOn')}
              min={firstDue}
              max={lastDue}
              onChange={(dueOn) => edit({ dueOn })}
            />
            <SelectField
              id={`${id}-priority`}
              label={t('tasks.fields.priority')}
              value={draft.priority}
              error={errorOf('priority')}
              options={taskPriorities.map((value) => ({
                value,
                label: t(`tasks.priorities.${value}`),
              }))}
              onChange={(priority) => edit(priority === '' ? {} : { priority })}
            />
            <SelectField
              id={`${id}-status`}
              label={t('tasks.fields.status')}
              value={draft.status}
              error={errorOf('status')}
              options={taskStatuses.map((value) => ({
                value,
                label: t(`tasks.statuses.${value}`),
              }))}
              onChange={(status) => edit(status === '' ? {} : { status })}
            />
          </div>
        </section>

        <div className="company-save">
          <button
            type="submit"
            className="button-primary"
            disabled={busy || asking}
            aria-busy={busy}
          >
            {busy && t('projects.form.saving')}
            {!busy && (task === undefined ? t('tasks.form.saveNew') : t('projects.form.save'))}
          </button>
          <Link {...back} className="button-secondary">
            {t('projects.form.cancel')}
          </Link>
        </div>
      </form>
    </div>
  );
}
