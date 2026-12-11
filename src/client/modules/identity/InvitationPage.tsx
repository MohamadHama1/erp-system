// Following an invitation link (SPEC-identity §9, "T21: design and threat model"). The token is in
// the #fragment, which never reaches the server's logs or a Referer; it's removed from the address
// bar at once and posted instead. The page shows who invited whom, to which company and as what,
// then:
// - someone new chooses a name and a password, is signed in, and sets up 2FA next;
// - someone who already has an account signs in with it (password, then their code), and joins.
// A link works once and for 7 days; one that doesn't work says so, whatever the reason.
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import type { InvitationAccepted, InvitationInfo } from '../../../shared/identity/members.ts';
import type {
  SessionInfo,
  SignInResult,
  TwoFactorCodeBody,
} from '../../../shared/identity/session.ts';
import { ApiError, api } from '../../lib/api.ts';
import { browserStorage, usePreferences } from '../../lib/PreferencesProvider.tsx';
import { CodeForm, type CodeMethod, type CodeProblem } from './CodeForm.tsx';
import { minutesAndSeconds, useCountdown } from './countdown.ts';
import { twoFactorSetupHref, workspaceHome } from './paths.ts';
import { markSignedIn } from './session-marker.ts';

type Stage =
  | { kind: 'working' }
  | { kind: 'form'; info: InvitationInfo }
  | { kind: 'code'; info: InvitationInfo }
  | { kind: 'invalid' }
  | { kind: 'missing' }
  | { kind: 'failed' };

type Alert =
  'invalidCredentials' | 'codeExpired' | 'throttled' | 'locked' | 'failed' | 'accountExists';
type FieldName = 'name' | 'password';

const tokenPattern = /^[A-Za-z0-9_-]{43}$/;
const passwordProblems = new Set(['too-short', 'too-long', 'breached', 'personal']);

export default function InvitationPage() {
  const { t } = useTranslation();
  const { language } = usePreferences();
  const navigate = useNavigate();
  const id = useId();
  const { secondsLeft, start: wait } = useCountdown();

  const [stage, setStage] = useState<Stage>({ kind: 'working' });
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<Partial<Record<FieldName, string>>>({});
  const [alert, setAlert] = useState<Alert | undefined>();
  const [submitting, setSubmitting] = useState(false);
  const [method, setMethod] = useState<CodeMethod>('totp');
  const token = useRef<string | undefined>(undefined);
  const started = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const fields = useRef<Record<FieldName, HTMLInputElement | null>>({
    name: null,
    password: null,
  });

  const company = stage.kind === 'form' || stage.kind === 'code' ? stage.info.company.name : '';
  let title: string;
  switch (stage.kind) {
    case 'working':
      title = t('identity.invitation.openingTitle');
      break;
    case 'form':
    case 'code':
      title = t('identity.invitation.title', { company });
      break;
    default:
      title = t('identity.invitation.invalidTitle');
  }

  useEffect(() => {
    document.title = `${title} · ${t('platform.app.name')}`;
  }, [title, t]);

  // The heading takes focus when the card's content is replaced, so the change is announced. The
  // code step is the exception: its field takes focus, as on the sign-in page.
  useEffect(() => {
    if (stage.kind !== 'working' && stage.kind !== 'code') heading.current?.focus();
  }, [stage.kind]);

  function lookUp(): void {
    const value = token.current;
    if (value === undefined) {
      setStage({ kind: 'missing' });
      return;
    }
    setStage({ kind: 'working' });
    api
      .post<InvitationInfo>('/api/invitations/lookup', { token: value })
      .then((info) => setStage({ kind: 'form', info }))
      .catch((error: unknown) => {
        if (error instanceof ApiError && error.status === 410) setStage({ kind: 'invalid' });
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

  /** Signed in and a member: 2FA setup next, unless it's on already. */
  function joined(workspace: string, twoFactorEnabled: boolean): void {
    markSignedIn(browserStorage(), workspace);
    void navigate(twoFactorEnabled ? workspaceHome(workspace) : twoFactorSetupHref(workspace), {
      replace: true,
    });
  }

  /** Every answer that means the link no longer works, at any step. */
  function linkGone(error: unknown): boolean {
    if (error instanceof ApiError && error.status === 410) {
      setStage({ kind: 'invalid' });
      return true;
    }
    return false;
  }

  function tooMany(error: ApiError): void {
    wait(error.retryAfterSeconds ?? 60);
    setAlert(error.code === 'TWO_FACTOR_LOCKED' ? 'locked' : 'throttled');
  }

  function refuse(found: Partial<Record<FieldName, string>>): void {
    setErrors(found);
    const first = (['name', 'password'] as const).find((field) => found[field] !== undefined);
    if (first !== undefined) fields.current[first]?.focus();
  }

  async function acceptAsNew(info: InvitationInfo): Promise<void> {
    const found: Partial<Record<FieldName, string>> = {};
    if (name.trim() === '') found.name = t('identity.signup.required');
    if (password === '') found.password = t('identity.signup.required');
    if (Object.keys(found).length > 0) return refuse(found);

    setSubmitting(true);
    try {
      const accepted = await api.post<InvitationAccepted>('/api/invitations/accept', {
        token: token.current,
        name: name.trim(),
        password,
      });
      joined(accepted.workspace, false);
    } catch (error) {
      if (linkGone(error)) return;
      if (error instanceof ApiError && error.status === 422) {
        const problem = error.fields['body.password'];
        if (problem !== undefined && passwordProblems.has(problem)) {
          setPassword('');
          return refuse({
            password: t(`identity.signup.passwordProblem.${problem as 'breached'}`),
          });
        }
        return refuse({
          ...(error.fields['body.name'] === undefined
            ? {}
            : { name: t('identity.invitation.nameInvalid') }),
          ...(error.fields['body.password'] === undefined
            ? {}
            : { password: t('identity.signup.required') }),
        });
      }
      if (error instanceof ApiError && error.status === 409) {
        // An account with this email was made meanwhile: joining goes through signing in now.
        setPassword('');
        setAlert('accountExists');
        setStage({ kind: 'form', info: { ...info, account: 'existing' } });
        return;
      }
      if (error instanceof ApiError && error.status === 429) return tooMany(error);
      setAlert('failed');
    } finally {
      setSubmitting(false);
    }
  }

  async function signIn(info: InvitationInfo): Promise<void> {
    if (password === '') return refuse({ password: t('identity.signup.required') });

    setSubmitting(true);
    try {
      const result = await api.post<SignInResult>(
        `/api/c/${encodeURIComponent(info.company.slug)}/session`,
        { email: info.email, password, language, invitation: token.current },
      );
      setPassword('');
      if ('next' in result) setStage({ kind: 'code', info });
      else joined(result.workspace.slug, result.twoFactorEnabled);
    } catch (error) {
      if (linkGone(error)) return;
      if (error instanceof ApiError && error.status === 401) {
        setAlert('invalidCredentials');
        setPassword('');
        fields.current.password?.focus();
      } else if (error instanceof ApiError && error.status === 429) {
        tooMany(error);
      } else {
        setAlert('failed');
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>, info: InvitationInfo): Promise<void> {
    event.preventDefault();
    setAlert(undefined);
    setErrors({});
    await (info.account === 'new' ? acceptAsNew(info) : signIn(info));
  }

  async function sendCode(
    info: InvitationInfo,
    body: TwoFactorCodeBody,
  ): Promise<CodeProblem | undefined> {
    setAlert(undefined);
    try {
      const session = await api.post<SessionInfo>(
        `/api/c/${encodeURIComponent(info.company.slug)}/session/2fa`,
        { ...body, invitation: token.current },
      );
      joined(session.workspace.slug, session.twoFactorEnabled);
      return undefined;
    } catch (error) {
      if (linkGone(error)) return undefined;
      if (error instanceof ApiError) {
        if (error.code === 'INVALID_CODE') return 'wrong';
        if (error.status === 422) return 'format';
        if (error.status === 429) {
          tooMany(error);
          return undefined;
        }
        // The step ended (too long, or too many wrong codes): the password comes first again.
        if (error.status === 401) {
          setAlert('codeExpired');
          setMethod('totp');
          setStage({ kind: 'form', info });
          return undefined;
        }
      }
      setAlert('failed');
      return undefined;
    }
  }

  const waiting = secondsLeft > 0;
  const waitLabel = t('identity.login.retryIn', { time: minutesAndSeconds(secondsLeft) });
  const alertText: Record<Alert, string> = {
    invalidCredentials: t('identity.invitation.wrongPassword'),
    codeExpired: t('identity.login.notice.codeExpired'),
    throttled: t('identity.login.throttled'),
    locked: t('identity.login.locked'),
    failed: t('identity.login.failed'),
    accountExists: t('identity.invitation.accountExists'),
  };
  const formAlert = alert !== undefined && (
    <p className="form-alert" role="alert">
      {alertText[alert]}
    </p>
  );

  const headingElement = (
    <h1 id={`${id}-title`} ref={heading} tabIndex={-1} className="auth-title">
      {title}
    </h1>
  );

  if (stage.kind === 'working') {
    return (
      <section className="card auth-card" aria-labelledby={`${id}-title`} aria-busy="true">
        {headingElement}
        <p className="auth-intro" role="status">
          {t('identity.invitation.opening')}
        </p>
      </section>
    );
  }

  if (stage.kind === 'invalid' || stage.kind === 'missing' || stage.kind === 'failed') {
    const body = {
      invalid: t('identity.invitation.invalidBody'),
      missing: t('identity.invitation.missingBody'),
      failed: t('identity.verify.failedBody'),
    }[stage.kind];
    return (
      <section className="card auth-card" aria-labelledby={`${id}-title`}>
        {headingElement}
        <p className="auth-intro">{body}</p>
        {stage.kind === 'failed' && (
          <button type="button" className="text-link" onClick={lookUp}>
            {t('identity.verify.retry')}
          </button>
        )}
      </section>
    );
  }

  const { info } = stage;
  const invitedAs = (
    <p className="auth-intro">
      {t('identity.invitation.invitedAs', {
        inviter: info.invitedBy,
        role: t(`identity.account.roles.${info.role}`),
      })}
    </p>
  );
  const address = (
    <p className="auth-address">
      <bdi dir="ltr">{info.email}</bdi>
    </p>
  );

  if (stage.kind === 'code') {
    return (
      <section className="card auth-card" aria-labelledby={`${id}-title`}>
        {headingElement}
        {address}
        <p className="auth-intro">
          {method === 'totp'
            ? t('identity.twoFactor.signIn.intro')
            : t('identity.twoFactor.signIn.introBackup')}
        </p>
        {formAlert}
        <CodeForm
          allowBackupCode
          submitLabel={t('identity.invitation.join', { company: info.company.name })}
          busyLabel={t('identity.invitation.joining')}
          waitLabel={waiting ? waitLabel : undefined}
          send={(body) => sendCode(info, body)}
          onMethodChange={setMethod}
        />
      </section>
    );
  }

  const isNew = info.account === 'new';
  const fieldProps = (field: FieldName) => ({
    ref: (element: HTMLInputElement | null) => {
      fields.current[field] = element;
    },
    id: `${id}-${field}`,
    name: field,
    className: 'input',
    'aria-invalid': errors[field] !== undefined,
    'aria-describedby':
      [
        field === 'password' && isNew ? `${id}-password-hint` : undefined,
        errors[field] === undefined ? undefined : `${id}-${field}-error`,
      ]
        .filter((part) => part !== undefined)
        .join(' ') || undefined,
  });
  const fieldError = (field: FieldName) =>
    errors[field] === undefined ? null : (
      <p id={`${id}-${field}-error`} className="field-error">
        {errors[field]}
      </p>
    );

  let buttonLabel = t('identity.invitation.join', { company: info.company.name });
  if (submitting) buttonLabel = t('identity.invitation.joining');
  else if (waiting) buttonLabel = waitLabel;

  return (
    <section className="card auth-card" aria-labelledby={`${id}-title`}>
      {headingElement}
      {address}
      {invitedAs}
      <p className="auth-intro">
        {isNew ? t('identity.invitation.newIntro') : t('identity.invitation.existingIntro')}
      </p>
      {formAlert}

      <form noValidate onSubmit={(event) => void submit(event, info)}>
        {/* The address the account uses, for password managers; it can't be changed here. */}
        <input
          type="email"
          name="email"
          autoComplete="username"
          value={info.email}
          readOnly
          hidden
        />
        {isNew && (
          <div className="field">
            <label className="field-label" htmlFor={`${id}-name`}>
              {t('identity.signup.name')}
            </label>
            <input
              {...fieldProps('name')}
              type="text"
              autoComplete="name"
              maxLength={100}
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                setErrors((current) => ({ ...current, name: undefined }));
              }}
            />
            {fieldError('name')}
          </div>
        )}

        <div className="field">
          <label className="field-label" htmlFor={`${id}-password`}>
            {isNew ? t('identity.invitation.newPassword') : t('identity.login.password')}
          </label>
          <input
            {...fieldProps('password')}
            type="password"
            autoComplete={isNew ? 'new-password' : 'current-password'}
            maxLength={128}
            value={password}
            onChange={(event) => {
              setPassword(event.target.value);
              setErrors((current) => ({ ...current, password: undefined }));
            }}
          />
          {isNew && (
            <p id={`${id}-password-hint`} className="field-hint">
              {t('identity.signup.passwordHint')}
            </p>
          )}
          {fieldError('password')}
        </div>

        <button type="submit" className="button-primary" disabled={submitting || waiting}>
          {buttonLabel}
        </button>
      </form>
    </section>
  );
}
