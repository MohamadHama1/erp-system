// "Two-step sign-in" from the account menu (SPEC-identity §8, T20): 2FA is on, and new backup codes
// replace the old set. That's a destructive action, so it needs a code from the last 5 minutes
// (ADM-2): when the server asks for one, the page asks first, then gets the codes.
import { useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useParams } from 'react-router';
import type { BackupCodesInfo, TwoFactorCodeBody } from '../../../shared/identity/session.ts';
import { ApiError, api } from '../../lib/api.ts';
import { BackupCodeList } from './BackupCodeList.tsx';
import { CodeForm, type CodeProblem } from './CodeForm.tsx';
import { minutesAndSeconds, useCountdown } from './countdown.ts';
import { loginHref, workspaceHome } from './paths.ts';
import { useSession, type LoginState } from './session.tsx';

type Phase = 'idle' | 'working' | 'reauth' | 'codes';
type Alert = 'failed' | 'throttled';

export default function TwoFactorSettingsPage() {
  const { t } = useTranslation();
  const { session, signOutFailed } = useSession();
  const { workspace = '' } = useParams();
  const navigate = useNavigate();
  const id = useId();
  const apiBase = `/api/c/${encodeURIComponent(workspace)}`;
  const company = session.workspace.name;
  const { secondsLeft, start: wait } = useCountdown();

  const [phase, setPhase] = useState<Phase>('idle');
  const [codes, setCodes] = useState<string[]>([]);
  const [alert, setAlert] = useState<Alert | undefined>();
  const section = useRef<HTMLHeadingElement>(null);
  const newCodesButton = useRef<HTMLButtonElement>(null);
  const shown = useRef<Phase>('idle');

  const title = t('identity.twoFactor.settings.title');
  useEffect(() => {
    document.title = `${title} · ${t('platform.app.name')}`;
  }, [title, t]);

  // New codes take the place of the section, and leaving them returns to the button.
  useEffect(() => {
    if (phase === 'codes') section.current?.focus();
    if (phase === 'idle' && shown.current === 'codes') newCodesButton.current?.focus();
    shown.current = phase;
  }, [phase]);

  function sessionEnded(): void {
    void navigate(loginHref(workspace), {
      replace: true,
      state: { notice: 'ended', from: window.location.pathname } satisfies LoginState,
    });
  }

  async function getNewCodes(): Promise<void> {
    setAlert(undefined);
    setPhase('working');
    try {
      const { backupCodes } = await api.post<BackupCodesInfo>(`${apiBase}/two-factor/backup-codes`);
      setCodes(backupCodes);
      setPhase('codes');
    } catch (error) {
      if (error instanceof ApiError && error.code === 'REAUTH_REQUIRED') setPhase('reauth');
      else if (error instanceof ApiError && error.status === 401) sessionEnded();
      else {
        setAlert('failed');
        setPhase('idle');
      }
    }
  }

  async function reauthenticate(body: TwoFactorCodeBody): Promise<CodeProblem | undefined> {
    setAlert(undefined);
    try {
      await api.post(`${apiBase}/reauth`, body);
    } catch (error) {
      if (error instanceof ApiError) {
        if (error.status === 422) return error.code === 'INVALID_CODE' ? 'wrong' : 'format';
        if (error.status === 429) {
          wait(error.retryAfterSeconds ?? 60);
          setAlert('throttled');
          return undefined;
        }
        if (error.status === 401) {
          sessionEnded();
          return undefined;
        }
      }
      setAlert('failed');
      return undefined;
    }
    await getNewCodes();
    return undefined;
  }

  let backupSection: React.ReactNode;
  switch (phase) {
    case 'idle':
    case 'working':
      backupSection = (
        <>
          <h2 id={`${id}-backup`} className="auth-subtitle">
            {t('identity.twoFactor.settings.backupTitle')}
          </h2>
          <p className="auth-intro">{t('identity.twoFactor.settings.backupBody')}</p>
          <button
            ref={newCodesButton}
            type="button"
            className="button-primary"
            disabled={phase === 'working'}
            aria-busy={phase === 'working'}
            onClick={() => void getNewCodes()}
          >
            {phase === 'working'
              ? t('identity.twoFactor.settings.working')
              : t('identity.twoFactor.settings.newCodes')}
          </button>
        </>
      );
      break;
    case 'reauth':
      backupSection = (
        <>
          <h2 id={`${id}-backup`} className="auth-subtitle">
            {t('identity.twoFactor.reauth.title')}
          </h2>
          <p className="auth-intro">{t('identity.twoFactor.reauth.intro')}</p>
          <CodeForm
            allowBackupCode
            submitLabel={t('identity.twoFactor.reauth.submit')}
            busyLabel={t('identity.twoFactor.checking')}
            waitLabel={
              secondsLeft > 0
                ? t('identity.login.retryIn', { time: minutesAndSeconds(secondsLeft) })
                : undefined
            }
            send={reauthenticate}
          />
          <button
            type="button"
            className="text-link"
            onClick={() => {
              setAlert(undefined);
              setPhase('idle');
            }}
          >
            {t('identity.twoFactor.reauth.cancel')}
          </button>
        </>
      );
      break;
    case 'codes':
      backupSection = (
        <>
          <h2 ref={section} id={`${id}-backup`} className="auth-subtitle" tabIndex={-1}>
            {t('identity.twoFactor.settings.newCodesTitle')}
          </h2>
          <p className="auth-intro">{t('identity.twoFactor.settings.newCodesBody')}</p>
          <BackupCodeList
            codes={codes}
            email={session.user.email}
            company={company}
            workspace={workspace}
          />
          <button
            type="button"
            className="button-primary"
            onClick={() => {
              setCodes([]);
              setPhase('idle');
            }}
          >
            {t('identity.twoFactor.settings.done')}
          </button>
        </>
      );
      break;
  }

  return (
    <section className="card auth-card" aria-labelledby={`${id}-title`}>
      <h1 id={`${id}-title`} className="auth-title">
        {title}
      </h1>
      <p className="auth-address">
        <bdi dir="ltr">{session.user.email}</bdi>
      </p>
      <p className="auth-intro">{t('identity.twoFactor.settings.status')}</p>
      {signOutFailed && (
        <p className="form-alert" role="alert">
          {t('identity.account.signOutFailed')}
        </p>
      )}
      {alert !== undefined && (
        <p className="form-alert" role="alert">
          {alert === 'throttled'
            ? t('identity.twoFactor.reauth.throttled')
            : t('identity.twoFactor.failed')}
        </p>
      )}
      <div className="settings-section" role="group" aria-labelledby={`${id}-backup`}>
        {backupSection}
      </div>
      <ul className="auth-links">
        <li>
          <Link to={workspaceHome(workspace)} className="text-link">
            {t('identity.twoFactor.settings.back', { company })}
          </Link>
        </li>
      </ul>
    </section>
  );
}
