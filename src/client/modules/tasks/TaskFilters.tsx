// The filters of a list of tasks and of the board (SPEC-tasks §6, §7, T39, T40): whose, in which
// project, where they stand and until when. The board has a column for each status, so it leaves
// that one out, and a project's page leaves out the project.
// - The server lists what the reader may see (§5), so the filters only ever narrow that.
import { useEffect, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router';
import { reachOf } from '../../../shared/identity/permissions.ts';
import type { AssignablePeople } from '../../../shared/tasks/project.ts';
import { dueFilters, statusFilters, type ProjectChoices } from '../../../shared/tasks/task.ts';
import { SelectField } from '../../components/ui/fields.tsx';
import { api } from '../../lib/api.ts';
import { usePreferences } from '../../lib/PreferencesProvider.tsx';
import { useSession } from '../identity/session.tsx';
import type { TaskView } from './task-view.ts';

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

interface TaskFiltersProps {
  view: TaskView;
  start: TaskView;
  inProject: boolean;
  onChange: (next: TaskView) => void;
}

export function TaskFilters({ view, start, inProject, onChange }: TaskFiltersProps) {
  const { t } = useTranslation();
  const { language } = usePreferences();
  const { session } = useSession();
  const { workspace = '' } = useParams();
  const id = useId();
  const base = `/api/c/${encodeURIComponent(workspace)}/tasks`;
  const onBoard = view.layout === 'board';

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

  function filter(change: Partial<TaskView>): void {
    const next = { ...view, ...change, page: 1 };
    // Someone an Employee knows from one project may be nobody they know in another.
    if (!seesEveryone && next.project !== view.project && !isFixed(next.assignee)) {
      next.assignee = 'anyone';
    }
    onChange(next);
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

  return (
    <div
      className="customers-filters"
      data-filters={4 - Number(inProject) - Number(onBoard)}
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
      {!onBoard && (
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
      )}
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
  );
}

/** Whether a choice of assignee is one of the filter's own, rather than a person. */
const isFixed = (assignee: string) => ['me', 'anyone', 'unassigned'].includes(assignee);
