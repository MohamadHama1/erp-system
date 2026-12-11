// "Forgot your password?" (SPEC-identity §9, "T22: design and threat model"). It always answers
// "Check your email", whether or not the email has an account, so the page can't be used to find
// out (AUTH-5). The sign-in page passes its workspace along, so "Back to sign-in" returns there.
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation } from 'react-router';
import { passwordResetRequestBody } from '../../../shared/identity/password-reset.ts';
import { ApiError, api } from '../../lib/api.ts';
import { usePreferences } from '../../lib/PreferencesProvider.tsx';
import { loginHref } from './paths.ts';

type FieldError = 'required' | 'invalid';
type FormAlert = 'rateLimited' | 'failed';

/** The workspace the sign-in page passed along, if it looks like one. */
function workspaceFrom(state: unknown): string | undefined {
  const workspace = (state as { workspace?: unknown } | null)?.workspace;
  return typeof workspace === 'string' && /^[a-z0-9-]{3,40}$/.test(workspace)
    ? workspace
    : undefined;
}

export default function PasswordResetRequestPage() {
  const { t } = useTranslation();
  const { language } = usePreferences();
  const location = useLocation();
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [email, setEmail] = useState('');
  const [error, setError] = useState<FieldError | undefined>();
  const [alert, setAlert] = useState<FormAlert | undefined>();
  const [submitting, setSubmitting] = useState(false);
  const [sentTo, setSentTo] = useState<string | undefined>();

  const workspace = workspaceFrom(location.state);
  const back = (
    <Link to={workspace === undefined ? '/login' : loginHref(workspace)} className="text-link">
      {t('identity.reset.back')}
    </Link>
  );

  useEffect(() => {
    document.title = `${t('identity.reset.requestTitle')} · ${t('platform.app.name')}`;
  }, [t]);

  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setAlert(undefined);
    const parsed = passwordResetRequestBody.safeParse({ email, language });
    if (!parsed.success) {
      setError(email.trim() === '' ? 'required' : 'invalid');
      input.current?.focus();
      return;
    }

    setSubmitting(true);
    try {
      await api.post('/api/password-reset', parsed.data);
      setSentTo(parsed.data.email);
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 422) {
        setError('invalid');
        input.current?.focus();
      } else if (caught instanceof ApiError && caught.status === 429) {
        setAlert('rateLimited');
      } else {
        setAlert('failed');
      }
    } finally {
      setSubmitting(false);
    }
  }

  if (sentTo !== undefined) {
    return (
      <section className="card auth-card" aria-labelledby={`${id}-sent`}>
        <h1 id={`${id}-sent`} className="auth-title">
          {t('identity.reset.sentTitle')}
        </h1>
        <p className="auth-intro" role="status">
          {t('identity.reset.sentBody', { email: sentTo })}
        </p>
        {back}
      </section>
    );
  }

  return (
    <section className="card auth-card" aria-labelledby={`${id}-title`}>
      <h1 id={`${id}-title`} className="auth-title">
        {t('identity.reset.requestTitle')}
      </h1>
      <p className="auth-intro">{t('identity.reset.requestIntro')}</p>

      {alert !== undefined && (
        <p className="form-alert" role="alert">
          {t(`identity.reminder.${alert}`)}
        </p>
      )}

      <form noValidate onSubmit={(event) => void submit(event)}>
        <div className="field">
          <label className="field-label" htmlFor={`${id}-email`}>
            {t('identity.reset.email')}
          </label>
          <input
            ref={input}
            id={`${id}-email`}
            name="email"
            className="input"
            type="email"
            dir="ltr"
            autoComplete="username"
            maxLength={254}
            aria-invalid={error !== undefined}
            aria-describedby={error === undefined ? undefined : `${id}-email-error`}
            value={email}
            onChange={(event) => {
              setEmail(event.target.value);
              setError(undefined);
            }}
          />
          {error !== undefined && (
            <p id={`${id}-email-error`} className="field-error">
              {error === 'required'
                ? t('identity.signup.required')
                : t('identity.signup.invalidEmail')}
            </p>
          )}
        </div>

        <button type="submit" className="button-primary" disabled={submitting}>
          {submitting ? t('identity.reset.submitting') : t('identity.reset.submit')}
        </button>
      </form>

      <ul className="auth-links">
        <li>{back}</li>
      </ul>
    </section>
  );
}
