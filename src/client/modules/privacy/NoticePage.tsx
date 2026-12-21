// The staff privacy notice from the account menu (SPEC-privacy §8.2, T29), at /c/<workspace>/privacy
// in the frame of the sign-in pages, beside "Two-step sign-in". Every member reads their company's.
// Owners also see that ERP System wrote it, and what's missing from the company details for it.
import { useEffect, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useParams } from 'react-router';
import { can } from '../../../shared/identity/permissions.ts';
import type { StaffNotice } from '../../../shared/privacy/notice.ts';
import { ApiError, api } from '../../lib/api.ts';
import { companySettingsHref, loginHref, workspaceHome } from '../identity/paths.ts';
import { useSession, type LoginState } from '../identity/session.tsx';
import { missingFrom } from './notice-gaps.ts';
import StaffNoticeDocument from './StaffNoticeDocument.tsx';

type Load = { kind: 'loading' } | { kind: 'ready'; notice: StaffNotice } | { kind: 'failed' };

export default function NoticePage() {
  const { t } = useTranslation();
  const { session } = useSession();
  const { workspace = '' } = useParams();
  const navigate = useNavigate();
  const id = useId();
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const owner = can(session.role, 'company:manage');

  const title = t('privacy.notice.title');
  useEffect(() => {
    document.title = `${title} · ${t('platform.app.name')}`;
  }, [title, t]);

  useEffect(() => {
    let current = true;
    setLoad({ kind: 'loading' });
    api
      .get<StaffNotice>(`/api/c/${encodeURIComponent(workspace)}/privacy/notice`)
      .then((notice) => {
        if (current) setLoad({ kind: 'ready', notice });
      })
      .catch((error: unknown) => {
        if (!current) return;
        if (error instanceof ApiError && error.status === 401) {
          void navigate(loginHref(workspace), {
            replace: true,
            state: { notice: 'ended', from: window.location.pathname } satisfies LoginState,
          });
        } else setLoad({ kind: 'failed' });
      });
    return () => {
      current = false;
    };
  }, [workspace, navigate, attempt]);

  const missing = load.kind === 'ready' && owner ? missingFrom(load.notice) : [];

  return (
    <div className="notice-page">
      {owner && (
        <aside className="form-notice notice-owner" aria-label={t('privacy.notice.ownerLabel')}>
          <p>{t('privacy.notice.ownerNote')}</p>
          {missing.length > 0 && (
            <>
              <p>{t('privacy.notice.missing')}</p>
              <ul className="notice-missing">
                {missing.map((key) => (
                  <li key={key}>{t(`privacy.notice.${key}`)}</li>
                ))}
              </ul>
              <Link to={companySettingsHref(workspace)} className="text-link">
                {t('privacy.notice.fix')}
              </Link>
            </>
          )}
        </aside>
      )}

      {load.kind === 'loading' && (
        <p className="page-loading" role="status">
          {t('privacy.notice.loading')}
        </p>
      )}
      {load.kind === 'failed' && (
        <div className="card notice">
          <h1 id={`${id}-title`} className="auth-title">
            {title}
          </h1>
          <p className="form-alert notice-failed" role="alert">
            {t('privacy.notice.failed')}
          </p>
          <button
            type="button"
            className="button-secondary"
            onClick={() => setAttempt((n) => n + 1)}
          >
            {t('identity.verify.retry')}
          </button>
        </div>
      )}
      {load.kind === 'ready' && (
        <StaffNoticeDocument notice={load.notice} titleId={`${id}-title`} />
      )}

      <p className="notice-back">
        <Link to={workspaceHome(workspace)} className="text-link">
          {t('privacy.notice.back', { company: session.workspace.name })}
        </Link>
      </p>
    </div>
  );
}
