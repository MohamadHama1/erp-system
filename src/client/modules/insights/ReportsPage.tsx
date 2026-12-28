// The reports (SPEC-insights §5, §11, T54), at /c/<workspace>/reports, for Owners and Managers: the
// income of the last twelve months, the customers with the most income this year, and the open invoices
// by age. Someone else is told who may open it (pages/ModuleGate), and the server sends them nothing.
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router';
import type { Reports } from '../../../shared/insights/reports.ts';
import { Blocked, useLoaded } from '../../components/useLoaded.tsx';
import { IncomeByCustomer, IncomeByMonth, OpenByAge } from './ReportParts.tsx';

export default function ReportsPage() {
  const { t } = useTranslation();
  const { workspace = '' } = useParams();
  const { load, data, retry } = useLoaded<Reports>(
    `/api/c/${encodeURIComponent(workspace)}/reports`,
  );

  const title = t('platform.modules.reports.title');
  useEffect(() => {
    document.title = `${title} · ${t('platform.app.name')}`;
  }, [title, t]);

  if (load === 'failed' || load === 'gone') {
    return (
      <Blocked title={t('insights.reports.failedTitle')} text={t('insights.dashboard.failed')}>
        <button type="button" className="button-secondary" onClick={retry}>
          {t('identity.twoFactor.retry')}
        </button>
      </Blocked>
    );
  }
  if (data === undefined) {
    return (
      <p className="page-loading" role="status">
        {t('insights.reports.loading')}
      </p>
    );
  }
  return (
    <div className="reports">
      <IncomeByMonth workspace={workspace} reports={data} />
      <IncomeByCustomer workspace={workspace} reports={data} />
      <OpenByAge workspace={workspace} reports={data} />
    </div>
  );
}
