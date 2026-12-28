// The dashboard (SPEC-insights §4, §11, T53), at /c/<workspace>, the first page after signing in: what
// waits for this person, their tasks and appointments for the day, and for Owners and Managers the
// month's income and the open invoices. The server leaves out what a role may not see, and the page
// shows what it gets. It comes with the app's first load and its data is asked for by early.js, so
// nothing here may bring Zod along (SPEC-platform §8.7).
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router';
import type { Dashboard } from '../../../shared/insights/dashboard.ts';
import { Blocked, useLoaded } from '../../components/useLoaded.tsx';
import { Figures, MyTasks, Today, Waiting } from './DashboardParts.tsx';
import { reloadWhenStale } from './reload.ts';

export function DashboardPage() {
  const { t } = useTranslation();
  const { workspace = '' } = useParams();
  const { load, data, retry } = useLoaded<Dashboard>(
    `/api/c/${encodeURIComponent(workspace)}/dashboard`,
    { keep: true },
  );

  const title = t('platform.modules.dashboard.title');
  useEffect(() => {
    document.title = `${title} · ${t('platform.app.name')}`;
  }, [title, t]);
  useEffect(() => reloadWhenStale(retry), [retry]);

  if (load === 'failed' || load === 'gone') {
    return (
      <Blocked title={t('insights.dashboard.failedTitle')} text={t('insights.dashboard.failed')}>
        <button type="button" className="button-secondary" onClick={retry}>
          {t('identity.twoFactor.retry')}
        </button>
      </Blocked>
    );
  }
  if (data === undefined) {
    return (
      <p className="page-loading" role="status">
        {t('insights.dashboard.loading')}
      </p>
    );
  }
  const { today, waiting, tasks, appointments, income, openInvoices } = data;
  const hasFigures = income !== undefined && openInvoices !== undefined && waiting !== undefined;
  return (
    <div className="dashboard" data-figures={hasFigures} aria-busy={load === 'loading'}>
      {waiting !== undefined && <Waiting workspace={workspace} waiting={waiting} />}
      <MyTasks workspace={workspace} tasks={tasks} />
      <Today workspace={workspace} today={today} appointments={appointments} />
      {hasFigures && (
        <Figures
          workspace={workspace}
          income={income}
          open={openInvoices}
          overdue={waiting.overdue}
        />
      )}
    </div>
  );
}
