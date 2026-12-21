// Asking for a fresh code before an export or a deletion (ADM-2, SPEC-privacy §5–§7): the server
// answered REAUTH_REQUIRED, so the page shows this, and once the code is confirmed it repeats what
// the Owner asked for. Wrong codes show under the field; a wait or a failure goes to the page.
import { useTranslation } from 'react-i18next';
import type { TwoFactorCodeBody } from '../../../shared/identity/session.ts';
import { ApiError, api } from '../../lib/api.ts';
import { CodeForm, type CodeProblem } from '../identity/CodeForm.tsx';
import { minutesAndSeconds, useCountdown } from '../identity/countdown.ts';

export type ReauthProblem = 'throttled' | 'failed';

interface ReauthPromptProps {
  apiBase: string;
  /** What the code is for, such as "Enter a code to delete Layla Haddad." */
  intro: string;
  /** Runs once the code is confirmed: what was asked for in the first place. */
  onConfirmed: () => Promise<void>;
  onCancel: () => void;
  onProblem: (problem: ReauthProblem) => void;
  onSessionEnded: () => void;
}

export function ReauthPrompt({
  apiBase,
  intro,
  onConfirmed,
  onCancel,
  onProblem,
  onSessionEnded,
}: ReauthPromptProps) {
  const { t } = useTranslation();
  const { secondsLeft, start: wait } = useCountdown();

  async function send(body: TwoFactorCodeBody): Promise<CodeProblem | undefined> {
    try {
      await api.post(`${apiBase}/reauth`, body);
    } catch (error) {
      if (error instanceof ApiError) {
        if (error.status === 422) return error.code === 'INVALID_CODE' ? 'wrong' : 'format';
        if (error.status === 429) {
          wait(error.retryAfterSeconds ?? 60);
          onProblem('throttled');
          return undefined;
        }
        if (error.status === 401) {
          onSessionEnded();
          return undefined;
        }
      }
      onProblem('failed');
      return undefined;
    }
    await onConfirmed();
    return undefined;
  }

  return (
    <div className="company-reauth">
      <h4 className="company-reauth-title">{t('identity.twoFactor.reauth.title')}</h4>
      <p className="members-card-intro">{intro}</p>
      <CodeForm
        allowBackupCode
        submitLabel={t('identity.twoFactor.reauth.submit')}
        busyLabel={t('identity.twoFactor.checking')}
        waitLabel={
          secondsLeft > 0
            ? t('identity.login.retryIn', { time: minutesAndSeconds(secondsLeft) })
            : undefined
        }
        send={send}
      />
      <button type="button" className="text-link" onClick={onCancel}>
        {t('identity.twoFactor.reauth.cancel')}
      </button>
    </div>
  );
}
