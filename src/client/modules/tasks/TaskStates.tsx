// What the list and the board of tasks both say (SPEC-tasks §6, §7): how many tasks there are, that
// they're loading or didn't load, and why there are none.
import { ListChecks } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { usePreferences } from '../../lib/PreferencesProvider.tsx';
import type { TaskState } from './paths.ts';
import { isNarrowed, type TaskView } from './task-view.ts';

/** What a list or a board is given by the page it's on (TaskViews.tsx). */
export interface TasksShown {
  view: TaskView;
  /** What it shows before anyone filters it. */
  start: TaskView;
  /** On a project's page, with that project's tasks. */
  inProject: boolean;
  /** What a task's page is told, so it leads back here. */
  opened: TaskState;
  show: (next: TaskView, how?: { push?: boolean }) => void;
}

export function TaskTotal({ total }: { total: number | undefined }) {
  const { t } = useTranslation();
  const { language } = usePreferences();
  return (
    <p className="log-summary" role="status">
      {total !== undefined && total > 0
        ? t('tasks.list.total', { total: new Intl.NumberFormat(language).format(total) })
        : ''}
    </p>
  );
}

export function TasksLoading() {
  const { t } = useTranslation();
  return (
    <p className="page-loading" role="status">
      {t('tasks.list.loading')}
    </p>
  );
}

export function TasksFailed({ retry }: { retry: () => void }) {
  const { t } = useTranslation();
  return (
    <div className="card customers-none">
      <p className="members-intro">{t('tasks.list.failed')}</p>
      <button type="button" className="button-secondary" onClick={retry}>
        {t('identity.twoFactor.retry')}
      </button>
    </div>
  );
}

export function NoTasks({ view, start, inProject, show }: TasksShown) {
  const { t } = useTranslation();
  const heading = inProject ? 'h4' : 'h2';
  if (isNarrowed(view, start)) {
    return (
      <Nothing
        heading={heading}
        title={t('tasks.list.noMatchTitle')}
        text={t('tasks.list.noMatch')}
      >
        <button
          type="button"
          className="button-secondary"
          onClick={() => show({ ...start, layout: view.layout })}
        >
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
        onClick={() => show({ ...view, assignee: 'anyone', page: 1 })}
      >
        {t('tasks.list.seeAll')}
      </button>
    </Nothing>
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
