// The last two parts of the company page (SPEC-privacy §5 and §7, T28), Owners only:
// - "Your company's data": the whole-company export. Every Owner is emailed when it's downloaded.
// - "Delete this company": download the export, tick that it's downloaded (or not needed), type the
//   workspace address and confirm with a fresh code. Every member is emailed, everything is
//   deleted, and the Owner lands on /login with "Your company was deleted."
// Both need a code confirmed in the last 5 minutes (ADM-2): when the server answers
// REAUTH_REQUIRED, the part asks for one, then repeats what was asked.
import { Download, Trash2 } from 'lucide-react';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { ApiError, api } from '../../lib/api.ts';
import { browserStorage, usePreferences } from '../../lib/PreferencesProvider.tsx';
import { minutesAndSeconds } from '../identity/countdown.ts';
import { forgetSignedIn } from '../identity/session-marker.ts';
import type { LoginState } from '../identity/session.tsx';
import { downloadExport } from './download.ts';
import { ReauthPrompt, type ReauthProblem } from './ReauthPrompt.tsx';

type Step = 'export' | 'delete';
type Problem = { kind: ReauthProblem } | { kind: 'limit'; retryAfterSeconds: number };

interface CompanyDataSectionsProps {
  apiBase: string;
  workspace: string;
  company: string;
  onSessionEnded: () => void;
  /** A 403 that isn't about the code: the page shows its Owners-only state. */
  onForbidden: () => void;
}

export function CompanyDataSections({
  apiBase,
  workspace,
  company,
  onSessionEnded,
  onForbidden,
}: CompanyDataSectionsProps) {
  const { t } = useTranslation();
  const { language } = usePreferences();
  const navigate = useNavigate();
  const id = useId();
  const [busy, setBusy] = useState<Step | undefined>();
  // Which button asked for the code: the export has two, one in each part.
  const [pending, setPending] = useState<{ step: Step; part: 'export' | 'delete' } | undefined>();
  const [problem, setProblem] = useState<{ part: 'export' | 'delete'; problem: Problem }>();
  const [exported, setExported] = useState(false);
  const [ticked, setTicked] = useState(false);
  const [tickError, setTickError] = useState(false);
  const [typed, setTyped] = useState('');
  const [typedError, setTypedError] = useState<'required' | 'mismatch' | undefined>();
  const tickInput = useRef<HTMLInputElement>(null);
  const typedInput = useRef<HTMLInputElement>(null);
  const alertBox = useRef<HTMLParagraphElement>(null);
  const [focusAlert, setFocusAlert] = useState(0);

  useEffect(() => {
    if (focusAlert > 0) alertBox.current?.focus();
  }, [focusAlert]);

  function showProblem(part: 'export' | 'delete', next: Problem): void {
    setProblem({ part, problem: next });
    setFocusAlert((count) => count + 1);
  }

  async function run(step: Step, part: 'export' | 'delete'): Promise<void> {
    setBusy(step);
    setProblem(undefined);
    try {
      if (step === 'export') {
        await downloadExport(apiBase, { scope: 'company', language });
        setPending(undefined);
        setExported(true);
      } else {
        await api.post(`${apiBase}/privacy/company/delete`, { workspace: typed, exported: true });
        forgetSignedIn(browserStorage());
        void navigate('/login', {
          replace: true,
          state: { notice: 'companyDeleted' } satisfies LoginState,
        });
      }
    } catch (error) {
      if (!(error instanceof ApiError)) {
        setPending(undefined);
        showProblem(part, { kind: 'failed' });
      } else if (error.code === 'REAUTH_REQUIRED') {
        setPending({ step, part });
      } else if (error.status === 401 || error.status === 404) {
        // Signed out, or the company is already gone (another Owner deleted it meanwhile).
        onSessionEnded();
      } else if (error.status === 403) {
        onForbidden();
      } else if (error.status === 422) {
        setPending(undefined);
        setTypedError('mismatch');
        typedInput.current?.focus();
      } else if (error.status === 429) {
        setPending(undefined);
        showProblem(part, { kind: 'limit', retryAfterSeconds: error.retryAfterSeconds ?? 60 });
      } else {
        setPending(undefined);
        showProblem(part, { kind: 'failed' });
      }
    } finally {
      setBusy(undefined);
    }
  }

  function confirm(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (busy !== undefined) return;
    const given = typed.trim().toLowerCase();
    const typedProblem = given === '' ? 'required' : given !== workspace ? 'mismatch' : undefined;
    setTickError(!ticked);
    setTypedError(typedProblem);
    if (!ticked) {
      tickInput.current?.focus();
      return;
    }
    if (typedProblem !== undefined) {
      typedInput.current?.focus();
      return;
    }
    void run('delete', 'delete');
  }

  const problemFor = (part: 'export' | 'delete') => {
    if (problem?.part !== part) return null;
    const found = problem.problem;
    let text: string;
    if (found.kind === 'limit') {
      text = t(part === 'export' ? 'privacy.company.exportLimit' : 'privacy.company.deleteLimit', {
        time: minutesAndSeconds(found.retryAfterSeconds),
      });
    } else if (found.kind === 'throttled') text = t('identity.twoFactor.reauth.throttled');
    else text = t('privacy.company.failed');
    return (
      <p ref={alertBox} tabIndex={-1} className="form-alert privacy-alert" role="alert">
        {text}
      </p>
    );
  };

  const reauth = (step: Step, part: 'export' | 'delete') => (
    <ReauthPrompt
      apiBase={apiBase}
      intro={
        step === 'export'
          ? t('privacy.company.exportReauth', { company })
          : t('privacy.company.deleteReauth', { company })
      }
      onConfirmed={() => run(step, part)}
      onCancel={() => setPending(undefined)}
      onProblem={(kind) => showProblem(part, { kind })}
      onSessionEnded={onSessionEnded}
    />
  );

  const exportButton = (part: 'export' | 'delete', label: string) =>
    pending?.part === part && pending.step === 'export' ? (
      reauth('export', part)
    ) : (
      <div className="button-row privacy-actions">
        <button
          type="button"
          className="button-secondary"
          disabled={busy !== undefined}
          aria-busy={busy === 'export'}
          onClick={() => void run('export', part)}
        >
          <Download className="button-icon" aria-hidden="true" />
          {busy === 'export' ? t('privacy.exporting') : label}
        </button>
        <p className="company-saved" role="status">
          {exported ? t('privacy.exported') : ''}
        </p>
      </div>
    );

  return (
    <>
      <section className="card members-card" aria-labelledby={`${id}-export`}>
        <h3 id={`${id}-export`} className="members-card-title">
          {t('privacy.company.exportTitle')}
        </h3>
        <p className="members-card-intro">{t('privacy.company.exportIntro', { company })}</p>
        {problemFor('export')}
        {exportButton('export', t('privacy.company.exportButton'))}
      </section>

      <section className="card members-card privacy-danger" aria-labelledby={`${id}-delete`}>
        <h3 id={`${id}-delete`} className="members-card-title">
          {t('privacy.company.deleteTitle')}
        </h3>
        <p className="members-card-intro">{t('privacy.company.deleteIntro', { company })}</p>
        <p className="members-card-intro">{t('privacy.company.deleteRecords')}</p>
        {problemFor('delete')}
        <ol className="privacy-steps">
          <li>
            <p className="privacy-step-title">{t('privacy.company.stepExport')}</p>
            {exportButton('delete', t('privacy.company.downloadButton'))}
          </li>
          <li>
            <p className="privacy-step-title">{t('privacy.company.stepConfirm')}</p>
            {pending?.step === 'delete' ? (
              reauth('delete', 'delete')
            ) : (
              <form className="privacy-confirm" noValidate onSubmit={confirm}>
                <div className="field">
                  <label className="check" htmlFor={`${id}-ticked`}>
                    <input
                      ref={tickInput}
                      id={`${id}-ticked`}
                      type="checkbox"
                      checked={ticked}
                      aria-invalid={tickError}
                      aria-describedby={tickError ? `${id}-ticked-error` : undefined}
                      onChange={(event) => {
                        setTicked(event.target.checked);
                        setTickError(false);
                      }}
                    />
                    <span>{t('privacy.company.tick')}</span>
                  </label>
                  {tickError && (
                    <p id={`${id}-ticked-error`} className="field-error">
                      {t('privacy.company.tickRequired')}
                    </p>
                  )}
                </div>
                <div className="field">
                  <label className="field-label" htmlFor={`${id}-typed`}>
                    {t('privacy.company.typeLabel')}
                  </label>
                  <p id={`${id}-typed-hint`} className="field-hint">
                    <bdi dir="ltr">{workspace}</bdi>
                  </p>
                  <input
                    ref={typedInput}
                    id={`${id}-typed`}
                    className="input"
                    type="text"
                    dir="ltr"
                    autoComplete="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    maxLength={40}
                    value={typed}
                    aria-invalid={typedError !== undefined}
                    aria-describedby={
                      typedError === undefined
                        ? `${id}-typed-hint`
                        : `${id}-typed-hint ${id}-typed-error`
                    }
                    onChange={(event) => {
                      setTyped(event.target.value);
                      setTypedError(undefined);
                    }}
                  />
                  {typedError !== undefined && (
                    <p id={`${id}-typed-error`} className="field-error">
                      {typedError === 'required'
                        ? t('identity.signup.required')
                        : t('privacy.company.mismatch')}
                    </p>
                  )}
                </div>
                <button
                  type="submit"
                  className="button-primary button-danger"
                  disabled={busy !== undefined}
                  aria-busy={busy === 'delete'}
                >
                  <Trash2 className="button-icon" aria-hidden="true" />
                  {busy === 'delete'
                    ? t('privacy.company.deleting')
                    : t('privacy.company.deleteButton', { company })}
                </button>
              </form>
            )}
          </li>
        </ol>
      </section>
    </>
  );
}
