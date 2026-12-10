// Setting up 2FA (SPEC-identity §8, T20), before anything else in the app: scan the QR code or type
// the key, confirm with one code, then save the ten backup codes, shown this once. The session
// gate sends anyone without 2FA here; someone who already has it goes on to the app.
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation, useNavigate, useParams } from 'react-router';
import type { BackupCodesInfo, TwoFactorSetupInfo } from '../../../shared/identity/session.ts';
import { ApiError, api } from '../../lib/api.ts';
import { BackupCodeList } from './BackupCodeList.tsx';
import { CodeForm, type CodeProblem } from './CodeForm.tsx';
import { CopyButton } from './CopyButton.tsx';
import { loginHref, returnPath } from './paths.ts';
import { QrCode } from './QrCode.tsx';
import { useSession, type LoginState } from './session.tsx';
import { groupKey } from './two-factor-format.ts';

type Phase =
  | { kind: 'starting' }
  | { kind: 'failed' }
  | { kind: 'scan'; uri: string; secret: string; restarted: boolean }
  | { kind: 'codes'; codes: string[] };

export default function TwoFactorSetupPage() {
  const { t } = useTranslation();
  const { session, signOut, signOutFailed } = useSession();
  const { workspace = '' } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const id = useId();
  const from = (location.state as LoginState | null)?.from;
  const apiBase = `/api/c/${encodeURIComponent(workspace)}`;
  const company = session.workspace.name;

  const [phase, setPhase] = useState<Phase>({ kind: 'starting' });
  const [alert, setAlert] = useState(false);
  const [saved, setSaved] = useState(false);
  const [savedMissing, setSavedMissing] = useState(false);
  const started = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const savedBox = useRef<HTMLInputElement>(null);

  const title =
    phase.kind === 'codes' ? t('identity.backupCodes.title') : t('identity.twoFactor.setup.title');
  useEffect(() => {
    document.title = `${title} · ${t('platform.app.name')}`;
  }, [title, t]);

  const onward = useCallback(
    () => void navigate(returnPath(workspace, from), { replace: true }),
    [navigate, workspace, from],
  );
  const sessionEnded = useCallback(
    () =>
      void navigate(loginHref(workspace), {
        replace: true,
        state: { notice: 'ended' } satisfies LoginState,
      }),
    [navigate, workspace],
  );

  /** Asks the server for a key. Asking again replaces one that isn't confirmed yet. */
  const start = useCallback(
    (restarted: boolean) => {
      setPhase({ kind: 'starting' });
      setAlert(false);
      api
        .post<TwoFactorSetupInfo>(`${apiBase}/two-factor/setup`)
        .then(({ uri, secret }) => setPhase({ kind: 'scan', uri, secret, restarted }))
        .catch((error: unknown) => {
          if (error instanceof ApiError && error.status === 409) onward();
          else if (error instanceof ApiError && error.status === 401) sessionEnded();
          else setPhase({ kind: 'failed' });
        });
    },
    [apiBase, onward, sessionEnded],
  );

  // Once only: in development React runs effects twice, and a second key would replace the first.
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    if (session.twoFactorEnabled) onward();
    else start(false);
  }, [session.twoFactorEnabled, onward, start]);

  // The backup codes replace the whole card: focus goes to their heading, so it's read out.
  useEffect(() => {
    if (phase.kind === 'codes') heading.current?.focus();
  }, [phase.kind]);

  async function confirm({ code }: { code: string }): Promise<CodeProblem | undefined> {
    setAlert(false);
    try {
      const { backupCodes } = await api.post<BackupCodesInfo>(
        `${apiBase}/two-factor/setup/confirm`,
        { code },
      );
      setPhase({ kind: 'codes', codes: backupCodes });
      return undefined;
    } catch (error) {
      if (error instanceof ApiError) {
        if (error.status === 422) return error.code === 'INVALID_CODE' ? 'wrong' : 'format';
        if (error.code === 'TWO_FACTOR_ALREADY_ON') {
          onward();
          return undefined;
        }
        // The key was replaced meanwhile, in another tab: start again with a new one.
        if (error.code === 'TWO_FACTOR_SETUP_NOT_STARTED') {
          start(true);
          return undefined;
        }
        if (error.status === 401) {
          sessionEnded();
          return undefined;
        }
      }
      setAlert(true);
      return undefined;
    }
  }

  function finish(): void {
    if (!saved) {
      setSavedMissing(true);
      savedBox.current?.focus();
      return;
    }
    onward();
  }

  let body: React.ReactNode;
  switch (phase.kind) {
    case 'starting':
      body = (
        <p className="auth-intro" role="status">
          {t('identity.twoFactor.setup.starting')}
        </p>
      );
      break;
    case 'failed':
      body = (
        <>
          <p className="form-alert" role="alert">
            {t('identity.twoFactor.failed')}
          </p>
          <button type="button" className="button-primary" onClick={() => start(false)}>
            {t('identity.twoFactor.retry')}
          </button>
        </>
      );
      break;
    case 'scan':
      body = (
        <>
          <p className="auth-intro">{t('identity.twoFactor.setup.intro', { company })}</p>
          {phase.restarted && (
            <p className="form-notice" role="status">
              {t('identity.twoFactor.setup.restarted')}
            </p>
          )}
          {alert && (
            <p className="form-alert" role="alert">
              {t('identity.twoFactor.failed')}
            </p>
          )}
          <ol className="setup-steps">
            <li className="setup-step">
              <p className="setup-step-title">{t('identity.twoFactor.setup.scan')}</p>
              <QrCode value={phase.uri} label={t('identity.twoFactor.setup.qrLabel')} />
              <p className="field-hint">{t('identity.twoFactor.setup.manual')}</p>
              <div className="setup-key-row">
                <p className="setup-key" dir="ltr" translate="no">
                  {groupKey(phase.secret)}
                </p>
                <CopyButton text={phase.secret} label={t('identity.twoFactor.setup.copyKey')} />
              </div>
            </li>
            <li className="setup-step">
              <p className="setup-step-title">{t('identity.twoFactor.setup.enterCode')}</p>
              <CodeForm
                allowBackupCode={false}
                focusOnOpen={false}
                submitLabel={t('identity.twoFactor.setup.confirm')}
                busyLabel={t('identity.twoFactor.checking')}
                send={confirm}
              />
            </li>
          </ol>
        </>
      );
      break;
    case 'codes':
      body = (
        <>
          <p className="auth-intro">{t('identity.backupCodes.intro')}</p>
          <BackupCodeList
            codes={phase.codes}
            email={session.user.email}
            company={company}
            workspace={workspace}
          />
          <div className="field check-field">
            <label className="check">
              <input
                ref={savedBox}
                type="checkbox"
                checked={saved}
                aria-invalid={savedMissing}
                aria-describedby={savedMissing ? `${id}-saved-error` : undefined}
                onChange={(event) => {
                  setSaved(event.target.checked);
                  setSavedMissing(false);
                }}
              />
              <span>{t('identity.backupCodes.saved')}</span>
            </label>
            {savedMissing && (
              <p id={`${id}-saved-error`} className="field-error">
                {t('identity.backupCodes.savedRequired')}
              </p>
            )}
          </div>
          <button type="button" className="button-primary" onClick={finish}>
            {t('identity.backupCodes.continue', { company })}
          </button>
        </>
      );
      break;
  }

  return (
    <section className="card auth-card" aria-labelledby={`${id}-title`}>
      <h1 ref={heading} id={`${id}-title`} className="auth-title" tabIndex={-1}>
        {title}
      </h1>
      {signOutFailed && (
        <p className="form-alert" role="alert">
          {t('identity.account.signOutFailed')}
        </p>
      )}
      {body}
      {phase.kind !== 'codes' && (
        <ul className="auth-links">
          <li>
            <button type="button" className="text-link" onClick={() => void signOut()}>
              {t('identity.account.signOut')}
            </button>
          </li>
        </ul>
      )}
    </section>
  );
}
