// "Forgot your workspace?" (SPEC-identity §7, T19). It always answers "Check your email", whether
// or not the email has an account, so the page can't be used to find out (AUTH-5).
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { workspaceReminderBody } from '../../../shared/identity/session.ts';
import { ApiError, api } from '../../lib/api.ts';
import { usePreferences } from '../../lib/PreferencesProvider.tsx';

type FieldError = 'required' | 'invalid';
type FormAlert = 'rateLimited' | 'failed';

export default function WorkspaceReminderPage() {
  const { t } = useTranslation();
  const { language } = usePreferences();
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [email, setEmail] = useState('');
  const [error, setError] = useState<FieldError | undefined>();
  const [alert, setAlert] = useState<FormAlert | undefined>();
  const [submitting, setSubmitting] = useState(false);
  const [sentTo, setSentTo] = useState<string | undefined>();

  useEffect(() => {
    document.title = `${t('identity.reminder.title')} · ${t('platform.app.name')}`;
  }, [t]);

  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setAlert(undefined);
    const parsed = workspaceReminderBody.safeParse({ email, language });
    if (!parsed.success) {
      setError(email.trim() === '' ? 'required' : 'invalid');
      input.current?.focus();
      return;
    }

    setSubmitting(true);
    try {
      await api.post('/api/workspace-reminder', parsed.data);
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
          {t('identity.reminder.sentTitle')}
        </h1>
        <p className="auth-intro" role="status">
          {t('identity.reminder.sentBody', { email: sentTo })}
        </p>
        <Link to="/login" className="text-link">
          {t('identity.reminder.back')}
        </Link>
      </section>
    );
  }

  return (
    <section className="card auth-card" aria-labelledby={`${id}-title`}>
      <h1 id={`${id}-title`} className="auth-title">
        {t('identity.reminder.title')}
      </h1>
      <p className="auth-intro">{t('identity.reminder.intro')}</p>

      {alert !== undefined && (
        <p className="form-alert" role="alert">
          {t(`identity.reminder.${alert}`)}
        </p>
      )}

      <form noValidate onSubmit={(event) => void submit(event)}>
        <div className="field">
          <label className="field-label" htmlFor={`${id}-email`}>
            {t('identity.reminder.email')}
          </label>
          <input
            ref={input}
            id={`${id}-email`}
            name="email"
            className="input"
            type="email"
            dir="ltr"
            autoComplete="email"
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
          {submitting ? t('identity.reminder.submitting') : t('identity.reminder.submit')}
        </button>
      </form>

      <ul className="auth-links">
        <li>
          <Link to="/login" className="text-link">
            {t('identity.reminder.back')}
          </Link>
        </li>
      </ul>
    </section>
  );
}
