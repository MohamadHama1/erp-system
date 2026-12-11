// Following a password reset link (SPEC-identity §9, "T22: design and threat model"). The token is
// in the #fragment, which never reaches the server's logs or a Referer; it's removed from the
// address bar at once and posted instead. The page shows whose password changes, takes the new one
// (AUTH-3 is checked on the server), then says every session has ended and offers sign-in to each
// of the person's workspaces. Nobody is signed in by a reset: 2FA still applies at sign-in.
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import type {
  PasswordResetDone,
  PasswordResetInfo,
} from '../../../shared/identity/password-reset.ts';
import { ApiError, api } from '../../lib/api.ts';
import { browserStorage, usePreferences } from '../../lib/PreferencesProvider.tsx';
import { minutesAndSeconds, useCountdown } from './countdown.ts';
import { loginHref } from './paths.ts';
import { forgetSignedIn } from './session-marker.ts';

type Stage =
  | { kind: 'working' }
  | { kind: 'form'; info: PasswordResetInfo }
  | { kind: 'done'; workspaces: PasswordResetDone['workspaces'] }
  | { kind: 'invalid' }
  | { kind: 'missing' }
  | { kind: 'failed' };

type Alert = 'rateLimited' | 'failed';

const tokenPattern = /^[A-Za-z0-9_-]{43}$/;
const passwordProblems = new Set(['too-short', 'too-long', 'breached', 'personal']);

export default function PasswordResetPage() {
  const { t } = useTranslation();
  const { language } = usePreferences();
  const id = useId();
  const { secondsLeft, start: wait } = useCountdown();

  const [stage, setStage] = useState<Stage>({ kind: 'working' });
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | undefined>();
  const [alert, setAlert] = useState<Alert | undefined>();
  const [submitting, setSubmitting] = useState(false);
  const token = useRef<string | undefined>(undefined);
  const started = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const field = useRef<HTMLInputElement>(null);

  const title = {
    working: t('identity.reset.openingTitle'),
    form: t('identity.reset.title'),
    done: t('identity.reset.doneTitle'),
    invalid: t('identity.reset.invalidTitle'),
    missing: t('identity.reset.invalidTitle'),
    // The link couldn't be checked (no connection): it may well work, so the title doesn't say not.
    failed: t('identity.reset.openingTitle'),
  }[stage.kind];

  useEffect(() => {
    document.title = `${title} · ${t('platform.app.name')}`;
  }, [title, t]);

  // The heading takes focus when the card's content is replaced, so the change is announced.
  useEffect(() => {
    if (stage.kind !== 'working') heading.current?.focus();
  }, [stage.kind]);

  function lookUp(): void {
    const value = token.current;
    if (value === undefined) {
      setStage({ kind: 'missing' });
      return;
    }
    setStage({ kind: 'working' });
    api
      .post<PasswordResetInfo>('/api/password-reset/lookup', { token: value })
      .then((info) => setStage({ kind: 'form', info }))
      .catch((caught: unknown) => {
        if (caught instanceof ApiError && caught.status === 410) setStage({ kind: 'invalid' });
        else setStage({ kind: 'failed' });
      });
  }

  useEffect(() => {
    // Once only: in development React runs effects twice, and the token leaves the address bar.
    if (started.current) return;
    started.current = true;
    const fragment = window.location.hash.slice(1);
    window.history.replaceState(null, '', window.location.pathname);
    token.current = tokenPattern.test(fragment) ? fragment : undefined;
    lookUp(); // reads only refs and state setters, so running it once on mount is enough
  }, []);

  function refuse(message: string): void {
    setPassword('');
    setError(message);
    field.current?.focus();
  }

  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setAlert(undefined);
    setError(undefined);
    if (password === '') return refuse(t('identity.signup.required'));

    setSubmitting(true);
    try {
      const done = await api.post<PasswordResetDone>('/api/password-reset/complete', {
        token: token.current,
        password,
        language,
      });
      setPassword('');
      // Every session of this person has ended, this browser's too.
      forgetSignedIn(browserStorage());
      setStage({ kind: 'done', workspaces: done.workspaces });
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 410) {
        setStage({ kind: 'invalid' });
      } else if (caught instanceof ApiError && caught.status === 422) {
        const problem = caught.fields['body.password'];
        refuse(
          problem !== undefined && passwordProblems.has(problem)
            ? t(`identity.signup.passwordProblem.${problem as 'breached'}`)
            : t('identity.signup.required'),
        );
      } else if (caught instanceof ApiError && caught.status === 429) {
        wait(caught.retryAfterSeconds ?? 60);
        setAlert('rateLimited');
      } else {
        setAlert('failed');
      }
    } finally {
      setSubmitting(false);
    }
  }

  const headingElement = (
    <h1 id={`${id}-title`} ref={heading} tabIndex={-1} className="auth-title">
      {title}
    </h1>
  );
  const newLink = (
    <Link to="/login/reset" className="text-link">
      {t('identity.reset.newLink')}
    </Link>
  );

  if (stage.kind === 'working') {
    return (
      <section className="card auth-card" aria-labelledby={`${id}-title`} aria-busy="true">
        {headingElement}
        <p className="auth-intro" role="status">
          {t('identity.reset.opening')}
        </p>
      </section>
    );
  }

  if (stage.kind === 'invalid' || stage.kind === 'missing' || stage.kind === 'failed') {
    const body = {
      invalid: t('identity.reset.invalidBody'),
      missing: t('identity.reset.missingBody'),
      failed: t('identity.verify.failedBody'),
    }[stage.kind];
    return (
      <section className="card auth-card" aria-labelledby={`${id}-title`}>
        {headingElement}
        <p className="auth-intro">{body}</p>
        {stage.kind === 'failed' ? (
          <button type="button" className="text-link" onClick={lookUp}>
            {t('identity.verify.retry')}
          </button>
        ) : (
          newLink
        )}
      </section>
    );
  }

  if (stage.kind === 'done') {
    const [only] = stage.workspaces;
    return (
      <section className="card auth-card" aria-labelledby={`${id}-title`}>
        {headingElement}
        <p className="auth-intro" role="status">
          {t('identity.reset.doneBody')}
        </p>
        {stage.workspaces.length === 0 && (
          <Link to="/login" className="button-primary">
            {t('identity.reset.signIn')}
          </Link>
        )}
        {stage.workspaces.length === 1 && only !== undefined && (
          <Link to={loginHref(only.slug)} className="button-primary">
            {t('identity.reset.signInTo', { company: only.name })}
          </Link>
        )}
        {stage.workspaces.length > 1 && (
          <ul className="auth-links">
            {stage.workspaces.map((workspace) => (
              <li key={workspace.slug}>
                <Link to={loginHref(workspace.slug)} className="text-link">
                  {t('identity.reset.signInTo', { company: workspace.name })}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    );
  }

  const { info } = stage;
  const waiting = secondsLeft > 0;
  let buttonLabel = t('identity.reset.change');
  if (submitting) buttonLabel = t('identity.reset.changing');
  else if (waiting)
    buttonLabel = t('identity.login.retryIn', { time: minutesAndSeconds(secondsLeft) });
  const describedBy = [
    `${id}-password-hint`,
    error === undefined ? undefined : `${id}-password-error`,
  ]
    .filter((part) => part !== undefined)
    .join(' ');

  return (
    <section className="card auth-card" aria-labelledby={`${id}-title`}>
      {headingElement}
      <p className="auth-address">
        <bdi dir="ltr">{info.email}</bdi>
      </p>
      <p className="auth-intro">{t('identity.reset.intro')}</p>
      {alert !== undefined && (
        <p className="form-alert" role="alert">
          {t(`identity.reminder.${alert}`)}
        </p>
      )}

      <form noValidate onSubmit={(event) => void submit(event)}>
        {/* The account's address, so a password manager updates the right entry. */}
        <input
          type="email"
          name="email"
          autoComplete="username"
          value={info.email}
          readOnly
          hidden
        />
        <div className="field">
          <label className="field-label" htmlFor={`${id}-password`}>
            {t('identity.reset.newPassword')}
          </label>
          <input
            ref={field}
            id={`${id}-password`}
            name="password"
            className="input"
            type="password"
            autoComplete="new-password"
            maxLength={128}
            aria-invalid={error !== undefined}
            aria-describedby={describedBy}
            value={password}
            onChange={(event) => {
              setPassword(event.target.value);
              setError(undefined);
            }}
          />
          <p id={`${id}-password-hint`} className="field-hint">
            {t('identity.signup.passwordHint')}
          </p>
          {error !== undefined && (
            <p id={`${id}-password-error`} className="field-error">
              {error}
            </p>
          )}
        </div>

        <button type="submit" className="button-primary" disabled={submitting || waiting}>
          {buttonLabel}
        </button>
      </form>
    </section>
  );
}
