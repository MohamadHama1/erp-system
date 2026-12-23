// The projects (SPEC-tasks §3, §13, T38), at /c/<workspace>/projects: the active ones first, with the
// finished and the archived a tab away. A table on wide screens and one card per project on phones,
// as the customer list looks.
// - The server lists what the reader may see: every project, or the ones they're on (§5).
// - The status and the page are in the address (project-view.ts).
import { FolderKanban, Plus } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { can } from '../../../shared/identity/permissions.ts';
import {
  projectPageSize,
  projectStatuses,
  type ProjectListItem,
  type ProjectPage,
  type ProjectStatus,
} from '../../../shared/tasks/project.ts';
import { Pager } from '../../components/ui/Pager.tsx';
import { useLoaded } from '../../components/useLoaded.tsx';
import { pageInstead } from '../../lib/pages.ts';
import { usePreferences } from '../../lib/PreferencesProvider.tsx';
import { useSession } from '../identity/session.tsx';
import { projectQueryOf, projectViewOf, type ProjectView } from './project-view.ts';
import {
  newProjectHref,
  projectHref,
  projectsHref,
  type ProjectsState,
  type ProjectState,
} from './paths.ts';

export default function ProjectsPage() {
  const { t } = useTranslation();
  const { language } = usePreferences();
  const { session } = useSession();
  const { workspace = '' } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const { search } = location;
  const view = useMemo(() => projectViewOf(search), [search]);
  const { deleted } = (location.state ?? {}) as ProjectsState;
  const [deletedName] = useState(deleted);
  const region = useRef<HTMLElement>(null);
  const canManage = can(session.role, 'projects:manage');

  const title = t('platform.modules.projects.title');
  useEffect(() => {
    document.title = `${title} · ${t('platform.app.name')}`;
  }, [title, t]);

  const { load, data, retry } = useLoaded<ProjectPage>(
    `/api/c/${encodeURIComponent(workspace)}/projects?status=${view.status}&language=${language}&page=${view.page}`,
    { keep: true },
  );

  const show = useCallback(
    (next: ProjectView, { push = false } = {}) =>
      void navigate({ search: projectQueryOf(next) }, { replace: !push }),
    [navigate],
  );

  // "<name> was deleted" is said once: going back or reloading doesn't say it again.
  useEffect(() => {
    if (deleted !== undefined) show(view);
  }, [deleted, show, view]);

  useEffect(() => {
    const instead =
      load === 'ready' && data !== undefined
        ? pageInstead(data, view.page, projectPageSize)
        : undefined;
    if (instead !== undefined) show({ ...view, page: instead });
  }, [load, data, view, show]);

  const newProject = (
    <Link
      to={newProjectHref(workspace)}
      state={{ list: search } satisfies ProjectState}
      className="button-primary customers-add"
    >
      <Plus className="button-icon" aria-hidden="true" />
      {t('projects.list.add')}
    </Link>
  );

  function results(): ReactNode {
    if (load === 'failed' || load === 'gone') {
      return (
        <div className="card customers-none">
          <p className="members-intro">{t('projects.list.failed')}</p>
          <button type="button" className="button-secondary" onClick={retry}>
            {t('identity.twoFactor.retry')}
          </button>
        </div>
      );
    }
    if (data === undefined) {
      return (
        <p className="page-loading" role="status">
          {t('projects.list.loading')}
        </p>
      );
    }
    // While another status loads, the list of the last one stays, dimmed, rather than its empty state.
    if (data.items.length === 0) {
      return load === 'loading' ? null : <Nothing status={view.status} canManage={canManage} />;
    }
    return (
      <>
        <table
          className="customers-table projects-table"
          aria-label={t('projects.list.label')}
          role="table"
        >
          <thead role="rowgroup">
            <tr className="customers-row customers-head" role="row">
              {(['name', 'customer', 'people', 'openTasks'] as const).map((column) => (
                <th key={column} role="columnheader" scope="col">
                  {t(`projects.list.${column}`)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody role="rowgroup">
            {data.items.map((project) => (
              <ProjectRow
                key={project.id}
                project={project}
                href={projectHref(workspace, project.id)}
                state={{ list: search }}
              />
            ))}
          </tbody>
        </table>
        <Pager
          page={view.page}
          shown={data.items.length}
          total={data.total}
          pageSize={projectPageSize}
          onTurn={(page) => {
            show({ ...view, page }, { push: true });
            region.current?.focus();
          }}
        />
      </>
    );
  }

  return (
    <div className="customers-page">
      {deletedName !== undefined && (
        <p className="form-notice" role="status">
          {t('projects.list.deleted', { name: deletedName })}
        </p>
      )}

      <div className="staff-bar">
        <nav className="staff-tabs" aria-label={t('projects.list.byStatus')}>
          {projectStatuses.map((status) => (
            <Link
              key={status}
              to={`${projectsHref(workspace)}${projectQueryOf({ status, page: 1 })}`}
              className="staff-tab"
              aria-current={status === view.status ? 'page' : undefined}
            >
              {t(`projects.list.${status}`)}
            </Link>
          ))}
        </nav>
        {canManage && <div className="leave-buttons">{newProject}</div>}
      </div>

      <section
        ref={region}
        tabIndex={-1}
        className="customers-results"
        aria-label={t('projects.list.label')}
        aria-busy={load === 'loading'}
      >
        <p className="log-summary" role="status">
          {load === 'ready' && data !== undefined && data.total > 0
            ? t('projects.list.total', {
                total: new Intl.NumberFormat(language).format(data.total),
              })
            : ''}
        </p>
        {results()}
      </section>
    </div>
  );
}

function ProjectRow({
  project,
  href,
  state,
}: {
  project: ProjectListItem;
  href: string;
  state: ProjectState;
}) {
  const { t } = useTranslation();
  const { language } = usePreferences();
  const { name, customer, members, memberCount, openTasks } = project;
  const more = memberCount - members.length;
  return (
    <tr className="customers-row" role="row">
      <td className="customers-name" role="cell">
        {/* The link covers the row, so a tap anywhere on it opens the project. */}
        <Link to={href} state={state} className="customers-link">
          <bdi>{name}</bdi>
        </Link>
      </td>
      <td className="customers-contact" role="cell">
        {customer !== null && (
          <>
            {/* On a phone the column's heading isn't in sight. */}
            <span className="staff-label" aria-hidden="true">
              {t('projects.list.customer')}:{' '}
            </span>
            <bdi>{customer.name}</bdi>
          </>
        )}
      </td>
      <td className="customers-contact" role="cell">
        {members.length > 0 && (
          <>
            <span className="staff-label" aria-hidden="true">
              {t('projects.list.people')}:{' '}
            </span>
            {members.map((member, index) => (
              // Two people can share a name; their order never changes within a row.
              <span key={index} className="projects-person">
                <bdi>{member}</bdi>
              </span>
            ))}
            {more > 0 && (
              <span className="projects-person projects-more">
                {t('projects.list.morePeople', { more })}
              </span>
            )}
          </>
        )}
      </td>
      <td className="customers-contact projects-count" role="cell">
        <span className="staff-label" aria-hidden="true">
          {t('projects.list.openTasks')}:{' '}
        </span>
        {new Intl.NumberFormat(language).format(openTasks)}
      </td>
    </tr>
  );
}

function Nothing({ status, canManage }: { status: ProjectStatus; canManage: boolean }) {
  const { t } = useTranslation();
  const { title, text } = {
    active: {
      title: t('projects.list.emptyActiveTitle'),
      text: canManage ? t('projects.list.emptyActiveManage') : t('projects.list.emptyActiveRead'),
    },
    done: { title: t('projects.list.emptyDoneTitle'), text: t('projects.list.emptyDone') },
    archived: {
      title: t('projects.list.emptyArchivedTitle'),
      text: t('projects.list.emptyArchived'),
    },
  }[status];
  return (
    <div className="card customers-none">
      <FolderKanban className="customers-none-icon" aria-hidden="true" />
      <h2 className="members-card-title">{title}</h2>
      <p className="members-card-intro">{text}</p>
    </div>
  );
}
