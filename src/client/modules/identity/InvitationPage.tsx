// Following an invitation link (SPEC-identity §9, "T21: design and threat model"). The token is in
// the #fragment, which never reaches the server's logs or a Referer; it's removed from the address
// bar at once and posted instead. The page shows who invited whom, to which company and as what,
// then someone new chooses a name and a password, is signed in, and sets up 2FA next. An account
// belongs to one company (SPEC-identity §2, T23a), so an address that already has one can't join:
// the page says so and asks for an invitation to another address, naming no other company.
// A link works once and for 7 days; one that doesn't work says so, whatever the reason.
// Before joining, the person can read the company's staff privacy notice through the same link
// (SPEC-privacy §8.2, T29): it takes the card's place, and going back keeps what they typed.
import { ArrowLeft } from 'lucide-react';
import { Suspense, lazy, useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import type { InvitationAccepted, InvitationInfo } from '../../../shared/identity/members.ts';
import type { StaffNotice } from '../../../shared/privacy/notice.ts';
import { ApiError, api } from '../../lib/api.ts';
import { browserStorage } from '../../lib/PreferencesProvider.tsx';
import { minutesAndSeconds, useCountdown } from './countdown.ts';
import { twoFactorSetupHref } from './paths.ts';
import { markSignedIn } from './session-marker.ts';

type Stage =
  | { kind: 'working' }
  | { kind: 'form'; info: InvitationInfo }
  /** The address already has an account, which belongs to another company. */
  | { kind: 'taken'; info: InvitationInfo }
  | { kind: 'invalid' }
  | { kind: 'missing' }
  | { kind: 'failed' };

type Alert = 'throttled' | 'failed';
type FieldName = 'name' | 'password';

/** The privacy notice, read before joining. */
type Reading =
  | { kind: 'closed' }
  | { kind: 'loading' }
  | { kind: 'ready'; notice: StaffNotice }
  | { kind: 'failed' }
  | { kind: 'throttled' };

// Its words come with it, only for those who open it.
const StaffNoticeDocument = lazy(() => import('../privacy/StaffNoticeDocument.tsx'));

const tokenPattern = /^[A-Za-z0-9_-]{43}$/;
const passwordProblems = new Set(['too-short', 'too-long', 'breached', 'personal']);

export default function InvitationPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const id = useId();
  const { secondsLeft, start: wait } = useCountdown();

  const [stage, setStage] = useState<Stage>({ kind: 'working' });
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<Partial<Record<FieldName, string>>>({});
  const [alert, setAlert] = useState<Alert | undefined>();
  const [submitting, setSubmitting] = useState(false);
  const [reading, setReading] = useState<Reading>({ kind: 'closed' });
  const token = useRef<string | undefined>(undefined);
  const readButton = useRef<HTMLButtonElement>(null);
  const noticeTitle = useRef<HTMLHeadingElement>(null);
  const noticeBack = useRef<HTMLButtonElement>(null);
  const wasReading = useRef(false);
  const started = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const fields = useRef<Record<FieldName, HTMLInputElement | null>>({
    name: null,
    password: null,
  });

  let title: string;
  switch (stage.kind) {
    case 'working':
      title = t('identity.invitation.openingTitle');
      break;
    case 'form':
      title = t('identity.invitation.title', { company: stage.info.company.name });
      break;
    case 'taken':
      title = t('identity.invitation.takenTitle');
      break;
    default:
      title = t('identity.invitation.invalidTitle');
  }

  useEffect(() => {
    document.title = `${title} · ${t('platform.app.name')}`;
  }, [title, t]);

  // The heading takes focus when the card's content is replaced, so the change is announced.
  useEffect(() => {
    if (stage.kind !== 'working') heading.current?.focus();
  }, [stage.kind]);

  // Opening the notice moves to it once it's there; closing it returns to the button that opened it.
  useEffect(() => {
    if (reading.kind === 'closed') {
      if (wasReading.current) readButton.current?.focus();
      wasReading.current = false;
      return;
    }
    wasReading.current = true;
    if (reading.kind === 'failed' || reading.kind === 'throttled') noticeBack.current?.focus();
  }, [reading.kind]);

  function readNotice(): void {
    setReading({ kind: 'loading' });
    api
      .post<StaffNotice>('/api/invitations/notice', { token: token.current })
      .then((notice) => setReading({ kind: 'ready', notice }))
      .catch((error: unknown) => {
        if (linkGone(error)) {
          setReading({ kind: 'closed' });
          return;
        }
        if (error instanceof ApiError && error.status === 429) {
          wait(error.retryAfterSeconds ?? 60);
          setReading({ kind: 'throttled' });
          return;
        }
        setReading({ kind: 'failed' });
      });
  }

  function lookUp(): void {
    const value = token.current;
    if (value === undefined) {
      setStage({ kind: 'missing' });
      return;
    }
    setStage({ kind: 'working' });
    api
      .post<InvitationInfo>('/api/invitations/lookup', { token: value })
      .then((info) => setStage({ kind: info.account === 'new' ? 'form' : 'taken', info }))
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

  /** Signed in and a member: 2FA setup next. */
  function joined(workspace: string): void {
    markSignedIn(browserStorage(), workspace);
    void navigate(twoFactorSetupHref(workspace), { replace: true });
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
    setAlert('throttled');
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
      joined(accepted.workspace);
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
        // An account with this address was made meanwhile, so it can't join (T23a).
        setPassword('');
        setStage({ kind: 'taken', info: { ...info, account: 'existing' } });
        return;
      }
      if (error instanceof ApiError && error.status === 429) return tooMany(error);
      setAlert('failed');
    } finally {
      setSubmitting(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>, info: InvitationInfo): Promise<void> {
    event.preventDefault();
    setAlert(undefined);
    setErrors({});
    await acceptAsNew(info);
  }

  const waiting = secondsLeft > 0;
  const waitLabel = t('identity.login.retryIn', { time: minutesAndSeconds(secondsLeft) });
  const alertText: Record<Alert, string> = {
    throttled: t('identity.login.throttled'),
    failed: t('identity.login.failed'),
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
      {info.invitedBy === null
        ? t('identity.invitation.invitedAsFormer', {
            role: t(`identity.account.roles.${info.role}`),
          })
        : t('identity.invitation.invitedAs', {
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

  if (stage.kind === 'taken') {
    return (
      <section className="card auth-card" aria-labelledby={`${id}-title`}>
        {headingElement}
        {address}
        {invitedAs}
        <p className="auth-intro">
          {info.invitedBy === null
            ? t('identity.invitation.takenBodyFormer', { company: info.company.name })
            : t('identity.invitation.takenBody', {
                company: info.company.name,
                inviter: info.invitedBy,
              })}
        </p>
      </section>
    );
  }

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
        field === 'password' ? `${id}-password-hint` : undefined,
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

  if (reading.kind !== 'closed') {
    const back = (
      <button
        type="button"
        className="text-link privacy-back"
        onClick={() => setReading({ kind: 'closed' })}
      >
        <ArrowLeft className="button-icon" aria-hidden="true" />
        {t('privacy.notice.backToInvitation')}
      </button>
    );
    const loading = (
      <p className="page-loading" role="status">
        {t('privacy.notice.loading')}
      </p>
    );
    return (
      <div className="notice-page">
        {reading.kind === 'ready' ? (
          <>
            {back}
            <Suspense fallback={loading}>
              <StaffNoticeDocument
                notice={reading.notice}
                titleId={`${id}-notice`}
                titleRef={(element) => {
                  // Once, when the notice first appears.
                  if (element !== null && noticeTitle.current === null) element.focus();
                  noticeTitle.current = element;
                }}
              />
            </Suspense>
            {back}
          </>
        ) : reading.kind === 'loading' ? (
          loading
        ) : (
          <section className="card auth-card" aria-labelledby={`${id}-notice`}>
            <h1 id={`${id}-notice`} className="auth-title">
              {t('privacy.notice.title')}
            </h1>
            <p className="form-alert" role="alert">
              {reading.kind === 'throttled'
                ? t('privacy.notice.throttled', { time: minutesAndSeconds(secondsLeft) })
                : t('privacy.notice.failed')}
            </p>
            <div className="button-row">
              <button
                ref={noticeBack}
                type="button"
                className="button-secondary"
                onClick={() => setReading({ kind: 'closed' })}
              >
                {t('privacy.notice.backToInvitation')}
              </button>
              {reading.kind === 'failed' && (
                <button type="button" className="button-secondary" onClick={readNotice}>
                  {t('identity.verify.retry')}
                </button>
              )}
            </div>
          </section>
        )}
      </div>
    );
  }

  let buttonLabel = t('identity.invitation.join', { company: info.company.name });
  if (submitting) buttonLabel = t('identity.invitation.joining');
  else if (waiting) buttonLabel = waitLabel;

  return (
    <section className="card auth-card" aria-labelledby={`${id}-title`}>
      {headingElement}
      {address}
      {invitedAs}
      <p className="auth-intro">{t('identity.invitation.newIntro')}</p>
      <p className="auth-intro invite-notice">
        {t('privacy.notice.beforeJoining', { company: info.company.name })}{' '}
        <button ref={readButton} type="button" className="text-link" onClick={readNotice}>
          {t('privacy.notice.read')}
        </button>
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

        <div className="field">
          <label className="field-label" htmlFor={`${id}-password`}>
            {t('identity.invitation.newPassword')}
          </label>
          <input
            {...fieldProps('password')}
            type="password"
            autoComplete="new-password"
            maxLength={128}
            value={password}
            onChange={(event) => {
              setPassword(event.target.value);
              setErrors((current) => ({ ...current, password: undefined }));
            }}
          />
          <p id={`${id}-password-hint`} className="field-hint">
            {t('identity.signup.passwordHint')}
          </p>
          {fieldError('password')}
        </div>

        <button type="submit" className="button-primary" disabled={submitting || waiting}>
          {buttonLabel}
        </button>
      </form>
    </section>
  );
}
