// Sign-in, step 1 (SPEC-identity §7, T19): the workspace address. An unknown address says so,
// because addresses are public anyway, like a URL. "Forgot it?" leads to the reminder email.
// After an Owner deletes their company, they land here with "Your company was deleted" (T28).
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useNavigate } from 'react-router';
import type { WorkspaceInfo } from '../../../shared/identity/session.ts';
import { checkWorkspaceAddress } from '../../../shared/identity/workspace-address.ts';
import { ApiError, api } from '../../lib/api.ts';
import { loginHref, workspaceFromInput } from './paths.ts';
import type { LoginState } from './session.tsx';

type FieldError = 'required' | 'notFound';
type FormAlert = 'rateLimited' | 'failed';

export default function WorkspaceStepPage() {
  const { t } = useTranslation();
  const id = useId();
  const navigate = useNavigate();
  const { notice } = (useLocation().state ?? {}) as LoginState;
  const input = useRef<HTMLInputElement>(null);
  const [address, setAddress] = useState('');
  const [error, setError] = useState<FieldError | undefined>();
  const [alert, setAlert] = useState<FormAlert | undefined>();
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    document.title = `${t('identity.login.workspaceTitle')} · ${t('platform.app.name')}`;
  }, [t]);

  function refuse(found: FieldError): void {
    setError(found);
    input.current?.focus();
  }

  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setAlert(undefined);
    const workspace = workspaceFromInput(address);
    if (workspace === '') return refuse('required');
    // No workspace can have an address the rules don't allow, so there's nothing to ask.
    if (!checkWorkspaceAddress(workspace).ok) return refuse('notFound');

    setSubmitting(true);
    try {
      const company = await api.get<WorkspaceInfo>(`/api/c/${encodeURIComponent(workspace)}`);
      const state: LoginState = { company };
      void navigate(loginHref(company.slug), { state });
    } catch (caught) {
      if (caught instanceof ApiError && (caught.status === 404 || caught.status === 400)) {
        refuse('notFound');
      } else if (caught instanceof ApiError && caught.status === 429) {
        setAlert('rateLimited');
      } else {
        setAlert('failed');
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="card auth-card" aria-labelledby={`${id}-title`}>
      <h1 id={`${id}-title`} className="auth-title">
        {t('identity.login.workspaceTitle')}
      </h1>
      <p className="auth-intro">{t('identity.login.workspaceIntro')}</p>

      {notice === 'companyDeleted' && alert === undefined && (
        <p className="form-notice" role="status">
          {t('identity.login.notice.companyDeleted')}
        </p>
      )}

      {alert !== undefined && (
        <p className="form-alert" role="alert">
          {t(`identity.login.${alert}`)}
        </p>
      )}

      <form noValidate onSubmit={(event) => void submit(event)}>
        <div className="field">
          <label className="field-label" htmlFor={`${id}-workspace`}>
            {t('identity.login.workspace')}
          </label>
          <div className="input-group" dir="ltr">
            <span className="input-prefix" aria-hidden="true">
              <span className="input-prefix-host">{window.location.host}</span>
              {'/c/'}
            </span>
            <input
              ref={input}
              id={`${id}-workspace`}
              name="workspace"
              className="input"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              maxLength={200}
              aria-invalid={error !== undefined}
              aria-describedby={error === undefined ? undefined : `${id}-workspace-error`}
              value={address}
              onChange={(event) => {
                setAddress(event.target.value);
                setError(undefined);
              }}
            />
          </div>
          {error !== undefined && (
            <p id={`${id}-workspace-error`} className="field-error">
              {error === 'required'
                ? t('identity.login.workspaceRequired')
                : t('identity.login.workspaceNotFound')}
            </p>
          )}
        </div>

        <button type="submit" className="button-primary" disabled={submitting}>
          {submitting ? t('identity.login.checking') : t('identity.login.continue')}
        </button>
      </form>

      <ul className="auth-links">
        <li>
          <Link to="/login/forgot" className="text-link">
            {t('identity.login.forgotWorkspace')}
          </Link>
        </li>
        <li>
          {t('identity.login.newCompany')}{' '}
          <Link to="/signup" className="text-link">
            {t('identity.login.createCompany')}
          </Link>
        </li>
      </ul>
    </section>
  );
}
