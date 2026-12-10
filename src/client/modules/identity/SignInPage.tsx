// Sign-in, step 2 (SPEC-identity §7, T19): the person's own email and password, on the workspace's
// own login page. Every failed sign-in gets the same message, whatever went wrong (AUTH-5). After
// too many tries the button counts down the wait the server asked for (RATE-1).
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { signInBody, type WorkspaceInfo } from '../../../shared/identity/session.ts';
import { ApiError, api } from '../../lib/api.ts';
import { browserStorage, usePreferences } from '../../lib/PreferencesProvider.tsx';
import { returnPath } from './paths.ts';
import type { LoginState } from './session.tsx';
import { markSignedIn } from './session-marker.ts';

type FieldName = 'email' | 'password';
type FieldError = 'required' | 'invalid';
type FormAlert = 'invalidCredentials' | 'throttled' | 'failed';

/** `95` → `1:35`. Western digits in every language (DESIGN.md). */
function minutesAndSeconds(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

export default function SignInPage() {
  const { t } = useTranslation();
  const { language } = usePreferences();
  const { workspace = '' } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const id = useId();
  const state = (location.state ?? {}) as LoginState;
  const known = state.company?.slug === workspace ? state.company : undefined;

  const [company, setCompany] = useState<WorkspaceInfo | undefined>(known);
  const [missing, setMissing] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<Partial<Record<FieldName, FieldError>>>({});
  const [alert, setAlert] = useState<FormAlert | undefined>();
  const [notice, setNotice] = useState(state.notice);
  const [submitting, setSubmitting] = useState(false);
  const [waitUntil, setWaitUntil] = useState(0);
  const [now, setNow] = useState(0);
  const lookedUp = useRef(known !== undefined);
  const fields = useRef<Record<FieldName, HTMLInputElement | null>>({
    email: null,
    password: null,
  });
  const apiBase = `/api/c/${encodeURIComponent(workspace)}`;

  const title = t('identity.login.signInTitle', { company: company?.name ?? workspace });
  useEffect(() => {
    document.title = `${title} · ${t('platform.app.name')}`;
  }, [title, t]);

  // The workspace's name for the heading, unless step 1 already found it.
  useEffect(() => {
    if (lookedUp.current) return;
    lookedUp.current = true;
    api
      .get<WorkspaceInfo>(apiBase)
      .then(setCompany)
      .catch((caught: unknown) => {
        if (caught instanceof ApiError && (caught.status === 404 || caught.status === 400)) {
          setMissing(true);
        }
        // Otherwise the form still works; the heading shows the address instead of the name.
      });
  }, [apiBase]);

  // The countdown after too many tries: a tick a second until the wait is over.
  const secondsLeft = Math.max(0, Math.ceil((waitUntil - now) / 1000));
  useEffect(() => {
    if (secondsLeft === 0) return;
    const timer = setTimeout(() => setNow(Date.now()), 1000);
    return () => clearTimeout(timer);
  }, [secondsLeft, now]);

  function refuse(found: Partial<Record<FieldName, FieldError>>): void {
    setErrors(found);
    const first = (['email', 'password'] as const).find((name) => found[name] !== undefined);
    if (first !== undefined) fields.current[first]?.focus();
  }

  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setAlert(undefined);
    setNotice(undefined);
    const parsed = signInBody.safeParse({ email, password, language });
    if (!parsed.success) {
      const found: Partial<Record<FieldName, FieldError>> = {};
      for (const issue of parsed.error.issues) {
        const field = issue.path[0];
        if (field === 'email') found.email = email.trim() === '' ? 'required' : 'invalid';
        if (field === 'password') found.password = 'required';
      }
      return refuse(found);
    }

    setSubmitting(true);
    try {
      await api.post(`${apiBase}/session`, parsed.data);
      markSignedIn(browserStorage(), workspace);
      void navigate(returnPath(workspace, state.from), { replace: true });
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 401) {
        setAlert('invalidCredentials');
        setPassword('');
        fields.current.password?.focus();
      } else if (caught instanceof ApiError && caught.status === 429) {
        const at = Date.now();
        setNow(at);
        setWaitUntil(at + (caught.retryAfterSeconds ?? 60) * 1000);
        setAlert('throttled');
      } else if (caught instanceof ApiError && caught.status === 404) {
        setMissing(true);
      } else if (caught instanceof ApiError && caught.status === 422) {
        refuse({
          ...(caught.fields['body.email'] === undefined ? {} : { email: 'invalid' }),
          ...(caught.fields['body.password'] === undefined ? {} : { password: 'required' }),
        });
      } else {
        setAlert('failed');
      }
    } finally {
      setSubmitting(false);
    }
  }

  if (missing) {
    return (
      <section className="card auth-card" aria-labelledby={`${id}-missing`}>
        <h1 id={`${id}-missing`} className="auth-title">
          {t('identity.login.missingTitle')}
        </h1>
        <p className="auth-intro">{t('identity.login.missingBody')}</p>
        <ul className="auth-links">
          <li>
            <Link to="/login" className="text-link">
              {t('identity.login.otherWorkspace')}
            </Link>
          </li>
          <li>
            <Link to="/login/forgot" className="text-link">
              {t('identity.login.forgotWorkspace')}
            </Link>
          </li>
        </ul>
      </section>
    );
  }

  const fieldProps = (name: FieldName) => ({
    ref: (element: HTMLInputElement | null) => {
      fields.current[name] = element;
    },
    id: `${id}-${name}`,
    name,
    className: 'input',
    'aria-invalid': errors[name] !== undefined,
    'aria-describedby': errors[name] === undefined ? undefined : `${id}-${name}-error`,
  });

  const fieldError = (name: FieldName) => {
    const found = errors[name];
    if (found === undefined) return null;
    return (
      <p id={`${id}-${name}-error`} className="field-error">
        {found === 'required' ? t('identity.signup.required') : t('identity.signup.invalidEmail')}
      </p>
    );
  };

  const waiting = secondsLeft > 0;
  let buttonLabel = t('identity.login.submit');
  if (submitting) buttonLabel = t('identity.login.submitting');
  else if (waiting)
    buttonLabel = t('identity.login.retryIn', { time: minutesAndSeconds(secondsLeft) });

  return (
    <section className="card auth-card" aria-labelledby={`${id}-title`}>
      <h1 id={`${id}-title`} className="auth-title">
        {title}
      </h1>
      <p className="auth-address">
        <bdi dir="ltr">{`${window.location.host}/c/${workspace}`}</bdi>
      </p>
      <p className="auth-intro">{t('identity.login.signInIntro')}</p>

      {notice !== undefined && (
        <p className="form-notice" role="status">
          {t(`identity.login.notice.${notice}`)}
        </p>
      )}
      {alert !== undefined && (
        <p className="form-alert" role="alert">
          {t(`identity.login.${alert}`)}
        </p>
      )}

      <form noValidate onSubmit={(event) => void submit(event)}>
        <div className="field">
          <label className="field-label" htmlFor={`${id}-email`}>
            {t('identity.login.email')}
          </label>
          <input
            {...fieldProps('email')}
            type="email"
            dir="ltr"
            autoComplete="username"
            maxLength={254}
            value={email}
            onChange={(event) => {
              setEmail(event.target.value);
              setErrors((current) => ({ ...current, email: undefined }));
            }}
          />
          {fieldError('email')}
        </div>

        <div className="field">
          <label className="field-label" htmlFor={`${id}-password`}>
            {t('identity.login.password')}
          </label>
          <input
            {...fieldProps('password')}
            type="password"
            autoComplete="current-password"
            maxLength={128}
            value={password}
            onChange={(event) => {
              setPassword(event.target.value);
              setErrors((current) => ({ ...current, password: undefined }));
            }}
          />
          {fieldError('password')}
        </div>

        <button type="submit" className="button-primary" disabled={submitting || waiting}>
          {buttonLabel}
        </button>
      </form>

      <ul className="auth-links">
        <li>
          {t('identity.login.notYourWorkspace')}{' '}
          <Link to="/login" className="text-link">
            {t('identity.login.otherWorkspace')}
          </Link>
        </li>
      </ul>
    </section>
  );
}
