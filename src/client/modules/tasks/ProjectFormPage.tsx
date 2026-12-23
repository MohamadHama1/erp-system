// Creating and editing a project (SPEC-tasks §3, §13, T38), at /c/<workspace>/projects/new and
// …/projects/<id>/edit: one form.
// - It's checked with the server's own schema first, and the server's answer has the final say.
//   What's wrong shows next to its field, and the first such field takes focus.
// - The people are the ones the server says can be chosen, and those on the project already. Before
//   it's saved, the form says how many open tasks lose their assignee when some of them go (T39).
// - If someone else saved in between, nothing is overwritten: the page offers their version.
// - Leaving with unsaved changes asks first.
import { useCallback, useEffect, useId, useMemo, useRef, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { can } from '../../../shared/identity/permissions.ts';
import {
  maxDescriptionLength,
  type AssignablePeople,
  type Project,
  type ProjectSave,
} from '../../../shared/tasks/project.ts';
import { describedBy, Messages, TextField } from '../../components/ui/fields.tsx';
import { UnsavedChanges } from '../../components/ui/UnsavedChanges.tsx';
import { Blocked, NotLoaded, useLoaded, type Loaded } from '../../components/useLoaded.tsx';
import { ApiError, api } from '../../lib/api.ts';
import { fieldCodesFromServer, type FieldCodes } from '../../lib/field-codes.ts';
import { usePreferences } from '../../lib/PreferencesProvider.tsx';
import { CustomerPicker } from '../customers/CustomerPicker.tsx';
import { useSession } from '../identity/session.tsx';
import {
  bodyOf,
  checkProject,
  choosablePeople,
  draftOf,
  emptyDraft,
  sameDraft,
  tasksLeftBehind,
  toggled,
  type ProjectDraft,
} from './draft.ts';
import { projectHref, projectsHref, type ProjectState } from './paths.ts';
import { SwitchedOff } from './ProjectTags.tsx';

type Problem = 'failed' | 'conflict' | 'archived';

/** The fields in the order they're shown, so the first wrong one takes focus. */
const fieldOrder = ['name', 'description', 'customerId', 'memberIds'] as const;

/** A longer text can be pasted and is then said to be too long, rather than cut without a word. */
const roomToPaste = maxDescriptionLength * 10;

const apiBaseOf = (workspace: string) => `/api/c/${encodeURIComponent(workspace)}`;

export default function ProjectFormPage() {
  const { t } = useTranslation();
  const { session } = useSession();
  const { workspace = '', id } = useParams();
  if (!can(session.role, 'projects:manage')) {
    return (
      <Blocked
        title={t('projects.form.noAccessTitle')}
        text={t('projects.form.noAccess', { company: session.workspace.name })}
      >
        <BackToProjects />
      </Blocked>
    );
  }
  return id === undefined ? (
    <NewProject workspace={workspace} />
  ) : (
    <ExistingProject key={id} workspace={workspace} id={id} />
  );
}

function BackToProjects() {
  const { t } = useTranslation();
  const { workspace = '' } = useParams();
  return (
    <Link to={projectsHref(workspace)} className="text-link">
      {t('projects.back')}
    </Link>
  );
}

function NewProject({ workspace }: { workspace: string }) {
  const people = useLoaded<AssignablePeople>(`${apiBaseOf(workspace)}/tasks/people`);
  if (people.data === undefined) {
    return <NotLoaded {...people} back={<BackToProjects />} of="projects" />;
  }
  return <ProjectForm workspace={workspace} people={people} choices={people.data} />;
}

function ExistingProject({ workspace, id }: { workspace: string; id: string }) {
  const { t } = useTranslation();
  const people = useLoaded<AssignablePeople>(`${apiBaseOf(workspace)}/tasks/people`);
  const project = useLoaded<Project>(`${apiBaseOf(workspace)}/projects/${encodeURIComponent(id)}`);
  // The project's own answer says most: whether it's there at all.
  const waiting = project.data === undefined || project.load !== 'ready' ? project : people;
  if (project.data === undefined || project.load !== 'ready' || people.data === undefined) {
    return <NotLoaded {...waiting} back={<BackToProjects />} of="projects" />;
  }
  if (project.data.status === 'archived') {
    return (
      <Blocked
        title={t('projects.form.editTitle', { name: project.data.name })}
        text={t('projects.form.isArchived')}
      >
        <Link to={projectHref(workspace, id)} className="button-secondary">
          {t('projects.form.openProject')}
        </Link>
      </Blocked>
    );
  }
  return (
    <ProjectForm
      workspace={workspace}
      people={people}
      choices={people.data}
      existing={{ project: project.data, loaded: project }}
    />
  );
}

interface ProjectFormProps {
  workspace: string;
  people: Loaded<AssignablePeople>;
  choices: AssignablePeople;
  /** Left out for a new project. */
  existing?: { project: Project; loaded: Loaded<Project> };
}

function ProjectForm({ workspace, people, choices, existing }: ProjectFormProps) {
  const { t } = useTranslation();
  const { language } = usePreferences();
  const navigate = useNavigate();
  const location = useLocation();
  const { list } = (location.state ?? {}) as ProjectState;
  const id = useId();
  const apiBase = apiBaseOf(workspace);
  const project = existing?.project;
  const path = `${apiBase}/projects${project === undefined ? '' : `/${encodeURIComponent(project.id)}`}`;

  const [original, setOriginal] = useState(() => ({
    draft: project === undefined ? emptyDraft : draftOf(project),
    updatedAt: project?.updatedAt ?? '',
  }));
  const [draft, setDraft] = useState(original.draft);
  const [errors, setErrors] = useState<FieldCodes>({});
  const [problem, setProblem] = useState<Problem | undefined>();
  const [nowCurrent, setNowCurrent] = useState(false);
  const [busy, setBusy] = useState(false);
  const problemBox = useRef<HTMLDivElement>(null);
  // Set once a save has gone through, so leaving for the project's page doesn't ask.
  const saved = useRef(false);

  const heading =
    project === undefined
      ? t('projects.form.newTitle')
      : t('projects.form.editTitle', { name: original.draft.name });
  useEffect(() => {
    document.title = `${heading} · ${t('platform.app.name')}`;
  }, [heading, t]);

  useEffect(() => {
    if (problem !== undefined) problemBox.current?.focus();
  }, [problem]);

  const unsaved = useCallback(
    () => !saved.current && !sameDraft(draft, original.draft),
    [draft, original],
  );
  const listed = useMemo(
    () => choosablePeople(choices.people, project?.members ?? [], language),
    [choices, project, language],
  );

  const kept: ProjectState = list === undefined ? {} : { list };
  const back =
    project === undefined
      ? { to: `${projectsHref(workspace)}${list ?? ''}` }
      : { to: projectHref(workspace, project.id), state: kept };

  function edit(change: Partial<ProjectDraft>): void {
    setDraft((current) => ({ ...current, ...change }));
    setNowCurrent(false);
    setErrors((current) => {
      const rest = { ...current };
      for (const field of Object.keys(change)) {
        delete rest[field === 'customer' || field === 'typedCustomer' ? 'customerId' : field];
      }
      return rest;
    });
  }

  function showErrors(codes: FieldCodes): void {
    setErrors(codes);
    const first = fieldOrder.find((field) => codes[field] !== undefined);
    if (first === undefined) setProblem('failed');
    else document.getElementById(`${id}-${first}`)?.focus();
  }

  /** Someone ticked has left or was switched off meanwhile: the list is brought up to date. */
  async function refreshPeople(): Promise<void> {
    const [now, current] = await Promise.all([
      api.get<AssignablePeople>(`${apiBase}/tasks/people`),
      project === undefined ? undefined : api.get<Project>(path),
    ]);
    const there = new Set(
      choosablePeople(now.people, current?.members ?? [], language).map((person) => person.id),
    );
    people.set(now);
    if (current !== undefined) existing?.loaded.set(current);
    setDraft((was) => ({ ...was, memberIds: was.memberIds.filter((one) => there.has(one)) }));
  }

  async function refused(error: unknown): Promise<void> {
    if (!(error instanceof ApiError)) setProblem('failed');
    else if (error.status === 401) people.sessionEnded();
    else if (error.status === 404 && existing !== undefined) existing.loaded.gone();
    else if (error.code === 'CHANGED_MEANWHILE') setProblem('conflict');
    else if (error.code === 'PROJECT_ARCHIVED') setProblem('archived');
    else if (error.status === 422) {
      const codes = fieldCodesFromServer(error.fields);
      if (codes['memberIds'] !== undefined) await refreshPeople();
      showErrors(codes);
    } else setProblem('failed');
  }

  async function save(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (busy) return;
    setProblem(undefined);
    setNowCurrent(false);
    const wrong = checkProject(draft);
    if (wrong !== undefined) {
      showErrors(wrong);
      return;
    }
    setErrors({});
    setBusy(true);
    try {
      const body = bodyOf(draft);
      const { id: savedId } =
        project === undefined
          ? await api.post<Project>(path, body)
          : await api.put<Project>(path, {
              ...body,
              updatedAt: original.updatedAt,
            } satisfies ProjectSave);
      saved.current = true;
      void navigate(projectHref(workspace, savedId), {
        replace: true,
        state: {
          ...kept,
          done: project === undefined ? 'added' : 'saved',
        } satisfies ProjectState,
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
      const [now, current] = await Promise.all([
        api.get<AssignablePeople>(`${apiBase}/tasks/people`),
        api.get<Project>(path),
      ]);
      const taken = { draft: draftOf(current), updatedAt: current.updatedAt };
      setOriginal(taken);
      setDraft(taken.draft);
      setErrors({});
      setProblem(undefined);
      setNowCurrent(true);
      people.set(now);
      existing?.loaded.set(current);
    } catch (error) {
      await refused(error);
    } finally {
      setBusy(false);
    }
  }

  function errorOf(field: (typeof fieldOrder)[number]): string | undefined {
    const code = errors[field];
    if (code === undefined) return undefined;
    if (field === 'name' && code === 'too_small') return t('projects.form.errors.name');
    if (field === 'description' && code === 'too_big') {
      const count = new Intl.NumberFormat(language);
      return t('projects.form.errors.description', {
        max: count.format(maxDescriptionLength),
        length: count.format(draft.description.trim().length),
      });
    }
    if (field === 'customerId') {
      return code === 'typed'
        ? t('projects.form.errors.customerTyped')
        : t('projects.form.errors.customer');
    }
    if (field === 'memberIds') return t('projects.form.errors.people');
    return t('projects.form.errors.invalid');
  }

  const peopleError = errorOf('memberIds');
  const losing = tasksLeftBehind(project?.members ?? [], draft.memberIds);
  return (
    <div className="members-page customer-form">
      <UnsavedChanges unsaved={unsaved} />
      <div className="members-header">
        <h2 className="members-title">
          <bdi>{heading}</bdi>
        </h2>
        {project === undefined && <p className="members-intro">{t('projects.form.newIntro')}</p>}
      </div>

      {problem !== undefined && (
        <div ref={problemBox} tabIndex={-1} className="form-alert" role="alert">
          <p>
            {problem === 'conflict' && t('projects.form.conflict')}
            {problem === 'archived' && t('projects.form.isArchived')}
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
              {t('projects.form.openProject')}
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
              id={`${id}-name`}
              label={t('projects.form.name')}
              value={draft.name}
              error={errorOf('name')}
              maxLength={100}
              wide
              onChange={(name) => edit({ name })}
            />
            <TextField
              id={`${id}-description`}
              label={t('projects.form.description')}
              hint={t('projects.form.descriptionHint')}
              value={draft.description}
              error={errorOf('description')}
              maxLength={roomToPaste}
              lines={5}
              wide
              onChange={(description) => edit({ description })}
            />
            <CustomerPicker
              id={`${id}-customerId`}
              apiBase={apiBase}
              label={t('projects.form.customer')}
              hint={t('projects.form.customerHint')}
              error={errorOf('customerId')}
              customer={draft.customer}
              typed={draft.typedCustomer}
              onChange={({ customer, typed }) => edit({ customer, typedCustomer: typed })}
            />
            <fieldset
              id={`${id}-memberIds`}
              tabIndex={-1}
              className="field field-wide customer-kinds project-choices"
              aria-describedby={describedBy(`${id}-memberIds`, true, peopleError !== undefined)}
            >
              <legend className="field-label">{t('projects.form.people')}</legend>
              {listed.map((person) => (
                <label key={person.id} className="check">
                  <input
                    type="checkbox"
                    checked={draft.memberIds.includes(person.id)}
                    onChange={() => edit({ memberIds: toggled(draft.memberIds, person.id) })}
                  />
                  <span className="staff-name">
                    <bdi>{person.name}</bdi>
                    {!person.active && <SwitchedOff />}
                  </span>
                </label>
              ))}
              <Messages
                id={`${id}-memberIds`}
                hint={t('projects.form.peopleHint')}
                error={peopleError}
              />
              <p className="project-losing" role="status">
                {losing > 0 &&
                  t('projects.form.losing', {
                    open: new Intl.NumberFormat(language).format(losing),
                  })}
              </p>
            </fieldset>
          </div>
        </section>

        <div className="company-save">
          <button type="submit" className="button-primary" disabled={busy} aria-busy={busy}>
            {busy && t('projects.form.saving')}
            {!busy &&
              (project === undefined ? t('projects.form.saveNew') : t('projects.form.save'))}
          </button>
          <Link {...back} className="button-secondary">
            {t('projects.form.cancel')}
          </Link>
        </div>
      </form>
    </div>
  );
}
