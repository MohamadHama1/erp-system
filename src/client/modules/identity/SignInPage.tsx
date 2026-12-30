// Sign-in, step 2 (SPEC-identity §7–8, T19, T20): the person's own email and password, on the
// workspace's own login page, then the code from their authenticator app or a backup code. Every
// failed password gets the same message, whatever went wrong (AUTH-5). After too many tries the
// button counts down the wait the server asked for (RATE-1). Someone without 2FA yet goes to set
// it up. "Forgot your password?" opens the reset (T22), which returns here afterwards.
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, Navigate, useLocation, useNavigate, useParams } from 'react-router';
import {
  signInBody,
  type SessionInfo,
  type SignInResult,
  type TwoFactorCodeBody,
  type WorkspaceInfo,
} from '../../../shared/identity/session.ts';
import { isDemoWorkspace } from '../../../shared/identity/workspace-address.ts';
import { ApiError, api } from '../../lib/api.ts';
import { browserStorage, usePreferences } from '../../lib/PreferencesProvider.tsx';
import { CodeForm, type CodeMethod, type CodeProblem } from './CodeForm.tsx';
import { minutesAndSeconds, useCountdown } from './countdown.ts';
import { demoHref, returnPath, twoFactorSetupHref } from './paths.ts';
import type { LoginState } from './session.tsx';
import { markSignedIn } from './session-marker.ts';

type FieldName = 'email' | 'password';
type FieldError = 'required' | 'invalid';
type FormAlert = 'invalidCredentials' | 'throttled' | 'locked' | 'failed';

/** Nobody can sign in to a demo company, so its address leads to starting one (SPEC-website §9). */
export default function SignInPage() {
  const { workspace = '' } = useParams();
  return isDemoWorkspace(workspace) ? <Navigate to={demoHref} replace /> : <SignIn />;
}

function SignIn() {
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
  const [step, setStep] = useState<'password' | 'code'>('password');
  const [method, setMethod] = useState<CodeMethod>('totp');
  const { secondsLeft, start: wait } = useCountdown();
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

  // Back on the password step after the code step ended: the password is asked for again.
  const backFromCode = useRef(false);
  useEffect(() => {
    if (step === 'password' && backFromCode.current) fields.current.password?.focus();
    backFromCode.current = step === 'code';
  }, [step]);

  function tooMany(caught: ApiError): void {
    wait(caught.retryAfterSeconds ?? 60);
    setAlert(caught.code === 'TWO_FACTOR_LOCKED' ? 'locked' : 'throttled');
  }

  /** The session has started: on to the page it ended on, or to 2FA setup first. */
  function signedIn(info: SessionInfo): void {
    markSignedIn(browserStorage(), workspace);
    if (info.twoFactorEnabled) {
      void navigate(returnPath(workspace, state.from), { replace: true });
    } else {
      void navigate(twoFactorSetupHref(workspace), {
        replace: true,
        state: { from: state.from } satisfies LoginState,
      });
    }
  }

  function backToPassword(found?: LoginState['notice']): void {
    setAlert(undefined);
    setNotice(found);
    setPassword('');
    setMethod('totp');
    setStep('password');
  }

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
      const result = await api.post<SignInResult>(`${apiBase}/session`, parsed.data);
      if ('next' in result) {
        setPassword('');
        setStep('code');
      } else {
        signedIn(result);
      }
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 401) {
        setAlert('invalidCredentials');
        setPassword('');
        fields.current.password?.focus();
      } else if (caught instanceof ApiError && caught.status === 429) {
        tooMany(caught);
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

  async function sendCode(body: TwoFactorCodeBody): Promise<CodeProblem | undefined> {
    setAlert(undefined);
    try {
      signedIn(await api.post<SessionInfo>(`${apiBase}/session/2fa`, body));
      return undefined;
    } catch (caught) {
      if (caught instanceof ApiError) {
        if (caught.code === 'INVALID_CODE') return 'wrong';
        // Too many wrong codes, or too long: the step has ended, and the password comes first.
        if (caught.status === 401) {
          backToPassword('codeExpired');
          return undefined;
        }
        if (caught.status === 429) {
          tooMany(caught);
          return undefined;
        }
        if (caught.status === 422) return 'format';
        if (caught.status === 404) {
          setMissing(true);
          return undefined;
        }
      }
      setAlert('failed');
      return undefined;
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
  const waitLabel = t('identity.login.retryIn', { time: minutesAndSeconds(secondsLeft) });
  let buttonLabel = t('identity.login.submit');
  if (submitting) buttonLabel = t('identity.login.submitting');
  else if (waiting) buttonLabel = waitLabel;

  const formAlert = alert !== undefined && (
    <p className="form-alert" role="alert">
      {t(`identity.login.${alert}`)}
    </p>
  );

  if (step === 'code') {
    return (
      <section className="card auth-card" aria-labelledby={`${id}-title`}>
        <h1 id={`${id}-title`} className="auth-title">
          {title}
        </h1>
        <p className="auth-address">
          <bdi dir="ltr">{email.trim()}</bdi>
        </p>
        <p className="auth-intro">
          {method === 'totp'
            ? t('identity.twoFactor.signIn.intro')
            : t('identity.twoFactor.signIn.introBackup')}
        </p>
        {formAlert}
        <CodeForm
          allowBackupCode
          submitLabel={t('identity.login.submit')}
          busyLabel={t('identity.login.submitting')}
          waitLabel={waiting ? waitLabel : undefined}
          send={sendCode}
          onMethodChange={setMethod}
        />
        <ul className="auth-links">
          <li>
            <button type="button" className="text-link" onClick={() => backToPassword()}>
              {t('identity.twoFactor.signIn.otherAccount')}
            </button>
          </li>
        </ul>
      </section>
    );
  }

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
      {formAlert}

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
          <Link to="/login/reset" state={{ workspace }} className="text-link">
            {t('identity.login.forgotPassword')}
          </Link>
        </li>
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
