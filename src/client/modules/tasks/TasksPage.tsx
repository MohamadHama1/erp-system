// The tasks (SPEC-tasks §6, §7, §13, T39), at /c/<workspace>/tasks: the reader's own open tasks
// first, and everyone's they may see behind the filters, as a list or a board (TaskViews.tsx).
import { Plus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { newTaskHref, type TasksState, type TaskState } from './paths.ts';
import { TaskViews } from './TaskViews.tsx';
import { myTasks } from './task-view.ts';

export default function TasksPage() {
  const { t } = useTranslation();
  const { workspace = '' } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const { search } = location;
  const { deleted } = (location.state ?? {}) as TasksState;
  const [deletedTitle] = useState(deleted);

  const title = t('platform.modules.tasks.title');
  useEffect(() => {
    document.title = `${title} · ${t('platform.app.name')}`;
  }, [title, t]);

  // "<title> was deleted" is said once: going back or reloading doesn't say it again.
  useEffect(() => {
    if (deleted !== undefined) void navigate({ search }, { replace: true });
  }, [deleted, navigate, search]);

  return (
    <div className="customers-page">
      {deletedTitle !== undefined && (
        <p className="form-notice" role="status">
          {t('tasks.list.deleted', { title: deletedTitle })}
        </p>
      )}
      <TaskViews
        start={myTasks}
        actions={
          <Link
            to={newTaskHref(workspace)}
            state={{ from: { query: search } } satisfies TaskState}
            className="button-primary customers-add"
          >
            <Plus className="button-icon" aria-hidden="true" />
            {t('tasks.list.add')}
          </Link>
        }
      />
    </div>
  );
}
