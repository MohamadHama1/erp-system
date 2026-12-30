// The code field shared by sign-in's second step, 2FA setup and re-authentication (SPEC-identity §8,
// T20): the 6-digit code from the authenticator app, or, where it's allowed, a backup code instead.
// The page sends the code and says what went wrong; this form shows it under the field.
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { twoFactorCodeBody, type TwoFactorCodeBody } from '../../../shared/identity/session.ts';
import { useDemo } from './session.tsx';

export type CodeMethod = TwoFactorCodeBody['method'];

/** What the field can say: the code isn't a code at all, or the server refused it. */
export type CodeProblem = 'format' | 'wrong';

interface CodeFormProps {
  /** Setup takes only the app's code; sign-in and re-authentication take a backup code too. */
  allowBackupCode: boolean;
  submitLabel: string;
  busyLabel: string;
  /** While a wait runs (too many tries), the button says so and can't be pressed. */
  waitLabel?: string | undefined;
  /** Sends the code. Resolves to a problem to show under the field, or nothing when it's handled. */
  send: (body: TwoFactorCodeBody) => Promise<CodeProblem | undefined>;
  onMethodChange?: (method: CodeMethod) => void;
  /**
   * Whether the field takes focus when the form appears. Setup says no: on a phone, focus would
   * scroll the QR code out of view. Switching the kind of code always focuses the field.
   */
  focusOnOpen?: boolean;
}

const problemKeys = {
  totp: { format: 'identity.twoFactor.codeFormat', wrong: 'identity.twoFactor.codeWrong' },
  'backup-code': {
    format: 'identity.twoFactor.backupCodeFormat',
    wrong: 'identity.twoFactor.backupCodeWrong',
  },
} as const;

/**
 * The code form. In a demo company there's no authenticator app to take a code from, so it says
 * that this is as far as the demo goes (SPEC-website §9.3).
 */
export function CodeForm(props: CodeFormProps) {
  return useDemo() === undefined ? <CodeField {...props} /> : <DemoStop />;
}

function DemoStop() {
  const { t } = useTranslation();
  const text = useRef<HTMLParagraphElement>(null);
  // It takes the focus the code field would have had, so it's read out.
  useEffect(() => text.current?.focus(), []);
  return (
    <p ref={text} tabIndex={-1} className="form-notice demo-stop">
      {t('identity.demo.needsCode')}
    </p>
  );
}

function CodeField({
  allowBackupCode,
  submitLabel,
  busyLabel,
  waitLabel,
  send,
  onMethodChange,
  focusOnOpen = true,
}: CodeFormProps) {
  const { t } = useTranslation();
  const id = useId();
  const [method, setMethod] = useState<CodeMethod>('totp');
  const [code, setCode] = useState('');
  const [problem, setProblem] = useState<CodeProblem | undefined>();
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const opened = useRef(false);

  // The field takes focus when the form appears (unless the page says not to) and when the kind of
  // code changes.
  useEffect(() => {
    const first = !opened.current;
    opened.current = true;
    if (!first || focusOnOpen) input.current?.focus();
  }, [method, focusOnOpen]);

  function switchMethod(): void {
    const next: CodeMethod = method === 'totp' ? 'backup-code' : 'totp';
    setMethod(next);
    setCode('');
    setProblem(undefined);
    onMethodChange?.(next);
  }

  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (busy || waitLabel !== undefined) return;
    const parsed = twoFactorCodeBody.safeParse({ method, code });
    if (!parsed.success) {
      setProblem('format');
      input.current?.focus();
      return;
    }
    setProblem(undefined);
    setBusy(true);
    try {
      const found = await send({ method, code });
      if (found !== undefined) {
        setProblem(found);
        if (found === 'wrong') setCode('');
        input.current?.focus();
      }
    } finally {
      setBusy(false);
    }
  }

  const isApp = method === 'totp';
  const errorId = `${id}-error`;
  const hintId = `${id}-hint`;
  const describedBy = [isApp ? undefined : hintId, problem === undefined ? undefined : errorId]
    .filter(Boolean)
    .join(' ');

  let buttonLabel = submitLabel;
  if (busy) buttonLabel = busyLabel;
  else if (waitLabel !== undefined) buttonLabel = waitLabel;

  return (
    <form noValidate onSubmit={(event) => void submit(event)}>
      <div className="field">
        <label className="field-label" htmlFor={`${id}-code`}>
          {isApp ? t('identity.twoFactor.code') : t('identity.twoFactor.backupCode')}
        </label>
        {!isApp && (
          <p id={hintId} className="field-hint">
            {t('identity.twoFactor.backupCodeHint')}
          </p>
        )}
        <input
          ref={input}
          id={`${id}-code`}
          name="code"
          className="input input-code"
          dir="ltr"
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          {...(isApp
            ? { inputMode: 'numeric', autoComplete: 'one-time-code', maxLength: 9 }
            : { inputMode: 'text', autoComplete: 'off', maxLength: 32 })}
          aria-invalid={problem !== undefined}
          aria-describedby={describedBy === '' ? undefined : describedBy}
          value={code}
          onChange={(event) => {
            setCode(event.target.value);
            setProblem(undefined);
          }}
        />
        {problem !== undefined && (
          <p id={errorId} className="field-error">
            {t(problemKeys[method][problem])}
          </p>
        )}
      </div>

      <button
        type="submit"
        className="button-primary"
        disabled={busy || waitLabel !== undefined}
        aria-busy={busy}
      >
        {buttonLabel}
      </button>

      {allowBackupCode && (
        <button type="button" className="text-link code-switch" onClick={switchMethod}>
          {isApp ? t('identity.twoFactor.useBackupCode') : t('identity.twoFactor.useApp')}
        </button>
      )}
    </form>
  );
}
