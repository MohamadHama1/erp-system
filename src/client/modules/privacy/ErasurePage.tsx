// Deleting a member permanently (SPEC-privacy §6, T28), at
// /c/<workspace>/settings/members/<member id>/delete, opened from the members page.
// - It says first what happens to each kind of record: deleted, anonymised, or kept until a day,
//   and why, as every module describes it to the server.
// - It offers their export before anything is deleted.
// - The Owner types the person's email and confirms with a fresh code (ADM-2). Afterwards the
//   members page says "<name> was deleted" once.
// The server decides who may do it and checks the email again: this page only says what it found.
import { ArrowLeft, Download } from 'lucide-react';
import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useParams } from 'react-router';
import type { ErasureDone, ErasurePreview } from '../../../shared/privacy/api.ts';
import { ApiError, api } from '../../lib/api.ts';
import { usePreferences } from '../../lib/PreferencesProvider.tsx';
import { minutesAndSeconds } from '../identity/countdown.ts';
import { loginHref, membersHref } from '../identity/paths.ts';
import { useSession, type LoginState } from '../identity/session.tsx';
import { downloadExport } from './download.ts';
import { formatDay } from '../../lib/dates.ts';
import { groupOutcomes, type OutcomeLine } from './outcomes.ts';
import type { MembersState } from './paths.ts';
import { ReauthPrompt, type ReauthProblem } from './ReauthPrompt.tsx';

type Load = 'loading' | 'ready' | 'forbidden' | 'own' | 'gone' | 'failed';
type Step = 'export' | 'erase';
type Problem = { kind: ReauthProblem } | { kind: 'limit'; retryAfterSeconds: number };

export default function ErasurePage() {
  const { t } = useTranslation();
  const { language } = usePreferences();
  const { session } = useSession();
  const { workspace = '', memberId = '' } = useParams();
  const navigate = useNavigate();
  const id = useId();
  const apiBase = `/api/c/${encodeURIComponent(workspace)}`;
  const memberPath = `${apiBase}/privacy/members/${encodeURIComponent(memberId)}`;
  const company = session.workspace.name;

  const [load, setLoad] = useState<Load>('loading');
  const [preview, setPreview] = useState<ErasurePreview | undefined>();
  const [busy, setBusy] = useState<Step | undefined>();
  const [pending, setPending] = useState<Step | undefined>();
  const [problem, setProblem] = useState<Problem | undefined>();
  const [exported, setExported] = useState(false);
  const [typed, setTyped] = useState('');
  const [typedError, setTypedError] = useState<'required' | 'mismatch' | undefined>();
  const typedInput = useRef<HTMLInputElement>(null);
  const alertBox = useRef<HTMLParagraphElement>(null);
  const [focusAlert, setFocusAlert] = useState(0);

  const title =
    preview === undefined
      ? t('privacy.erase.titleLoading')
      : t('privacy.erase.title', { name: preview.name });
  useEffect(() => {
    document.title = `${title} · ${t('platform.app.name')}`;
  }, [title, t]);

  useEffect(() => {
    if (focusAlert > 0) alertBox.current?.focus();
  }, [focusAlert]);

  const sessionEnded = useCallback(() => {
    void navigate(loginHref(workspace), {
      replace: true,
      state: { notice: 'ended', from: window.location.pathname } satisfies LoginState,
    });
  }, [navigate, workspace]);

  /** Where a refusal leaves the page. True when it was handled here. */
  const refused = useCallback(
    (error: unknown): boolean => {
      if (!(error instanceof ApiError)) return false;
      if (error.status === 401) sessionEnded();
      else if (error.code === 'CANNOT_DELETE_OWN') setLoad('own');
      else if (error.status === 403 && error.code !== 'REAUTH_REQUIRED') setLoad('forbidden');
      else if (error.status === 404) setLoad('gone');
      else return false;
      return true;
    },
    [sessionEnded],
  );

  useEffect(() => {
    api.get<ErasurePreview>(`${memberPath}/erasure`).then(
      (found) => {
        setPreview(found);
        setLoad('ready');
      },
      (error: unknown) => {
        if (!refused(error)) setLoad('failed');
      },
    );
  }, [memberPath, refused]);

  function showProblem(next: Problem): void {
    setProblem(next);
    setFocusAlert((count) => count + 1);
  }

  async function run(step: Step): Promise<void> {
    if (preview === undefined) return;
    setBusy(step);
    setProblem(undefined);
    try {
      if (step === 'export') {
        await downloadExport(apiBase, { scope: 'member', memberId, language });
        setPending(undefined);
        setExported(true);
      } else {
        const done = await api.post<ErasureDone>(`${memberPath}/erase`, { email: typed });
        void navigate(membersHref(workspace), {
          replace: true,
          state: { deleted: done.name } satisfies MembersState,
        });
      }
    } catch (error) {
      if (error instanceof ApiError && error.code === 'REAUTH_REQUIRED') {
        setPending(step);
      } else if (refused(error)) {
        return;
      } else if (error instanceof ApiError && error.status === 422) {
        setPending(undefined);
        setTypedError('mismatch');
        typedInput.current?.focus();
      } else if (error instanceof ApiError && error.status === 429) {
        setPending(undefined);
        showProblem({ kind: 'limit', retryAfterSeconds: error.retryAfterSeconds ?? 60 });
      } else {
        setPending(undefined);
        showProblem({ kind: 'failed' });
      }
    } finally {
      setBusy(undefined);
    }
  }

  function confirm(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (busy !== undefined || preview === undefined) return;
    const given = typed.trim().toLowerCase();
    if (given === '') {
      setTypedError('required');
      typedInput.current?.focus();
      return;
    }
    if (given !== preview.email.toLowerCase()) {
      setTypedError('mismatch');
      typedInput.current?.focus();
      return;
    }
    void run('erase');
  }

  const back = (
    <Link className="text-link privacy-back" to={membersHref(workspace)}>
      <ArrowLeft className="button-icon" aria-hidden="true" />
      {t('privacy.erase.back')}
    </Link>
  );

  if (load === 'loading') {
    return (
      <p className="page-loading" role="status">
        {t('privacy.erase.loading')}
      </p>
    );
  }

  if (load !== 'ready' || preview === undefined) {
    const blockedTitle =
      load === 'forbidden' ? 'identity.members.ownerOnlyTitle' : 'privacy.erase.titleLoading';
    const body = {
      forbidden: t('identity.members.ownerOnlyBody', { company }),
      own: t('privacy.erase.own', { company }),
      gone: t('privacy.erase.gone'),
      failed: t('privacy.erase.loadFailed'),
      loading: '',
      ready: '',
    }[load];
    return (
      <section className="card members-blocked" aria-labelledby={`${id}-blocked`}>
        <h2 id={`${id}-blocked`} className="members-title">
          {t(blockedTitle)}
        </h2>
        <p className="members-intro">{body}</p>
        <div className="button-row">{back}</div>
      </section>
    );
  }

  const groups = groupOutcomes(preview.outcomes);
  const lineOf = (line: OutcomeLine) => (
    <>
      <span>{t(`privacy.tables.${line.table}`)}</span>
      <span className="members-count">{line.rows}</span>
    </>
  );

  let problemText = '';
  if (problem?.kind === 'limit') {
    problemText = t('privacy.erase.limit', {
      time: minutesAndSeconds(problem.retryAfterSeconds),
    });
  } else if (problem?.kind === 'throttled') problemText = t('identity.twoFactor.reauth.throttled');
  else if (problem !== undefined) problemText = t('privacy.erase.failed');

  let typedErrorText: string | undefined;
  if (typedError === 'required') typedErrorText = t('identity.signup.required');
  else if (typedError === 'mismatch') typedErrorText = t('privacy.erase.mismatch');

  const reauth = (step: Step) => (
    <ReauthPrompt
      apiBase={apiBase}
      intro={
        step === 'export'
          ? t('privacy.erase.exportReauth', { name: preview.name })
          : t('privacy.erase.reauth', { name: preview.name })
      }
      onConfirmed={() => run(step)}
      onCancel={() => setPending(undefined)}
      onProblem={(kind) => showProblem({ kind })}
      onSessionEnded={sessionEnded}
    />
  );

  return (
    <div className="members-page privacy-page">
      <div className="members-header">
        {back}
        <h2 className="members-title">{title}</h2>
        <p className="privacy-email">
          <bdi dir="ltr">{preview.email}</bdi>
        </p>
        <p className="members-intro">{t('privacy.erase.intro', { name: preview.name, company })}</p>
      </div>

      {problem !== undefined && (
        <p ref={alertBox} tabIndex={-1} className="form-alert" role="alert">
          {problemText}
        </p>
      )}

      <section className="card members-card" aria-labelledby={`${id}-what`}>
        <h3 id={`${id}-what`} className="members-card-title">
          {t('privacy.erase.whatTitle')}
        </h3>
        <div className="privacy-outcomes">
          {groups.deleted.length > 0 && (
            <div className="privacy-outcome" data-action="deleted">
              <h4 className="privacy-outcome-title">{t('privacy.erase.deleted')}</h4>
              <ul className="privacy-outcome-list">
                {groups.deleted.map((line) => (
                  <li key={line.table}>{lineOf(line)}</li>
                ))}
              </ul>
            </div>
          )}
          {groups.anonymised.length > 0 && (
            <div className="privacy-outcome" data-action="anonymised">
              <h4 className="privacy-outcome-title">{t('privacy.erase.anonymised')}</h4>
              <p className="field-hint">{t('privacy.erase.anonymisedHint')}</p>
              <ul className="privacy-outcome-list">
                {groups.anonymised.map((line) => (
                  <li key={line.table}>{lineOf(line)}</li>
                ))}
              </ul>
            </div>
          )}
          {groups.kept.length > 0 && (
            <div className="privacy-outcome" data-action="kept">
              <h4 className="privacy-outcome-title">{t('privacy.erase.kept')}</h4>
              <ul className="privacy-outcome-list">
                {groups.kept.map((line) => (
                  <li key={line.table}>
                    {lineOf(line)}
                    <span className="field-hint privacy-kept-why">
                      {t(`privacy.erase.why.${line.why}`, {
                        day: formatDay(line.until, language),
                      })}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </section>

      <section className="card members-card" aria-labelledby={`${id}-export`}>
        <h3 id={`${id}-export`} className="members-card-title">
          {t('privacy.erase.exportTitle')}
        </h3>
        <p className="members-card-intro">
          {t('privacy.erase.exportIntro', { name: preview.name })}
        </p>
        {pending === 'export' ? (
          reauth('export')
        ) : (
          <div className="button-row privacy-actions">
            <button
              type="button"
              className="button-secondary"
              disabled={busy !== undefined}
              aria-busy={busy === 'export'}
              onClick={() => void run('export')}
            >
              <Download className="button-icon" aria-hidden="true" />
              {busy === 'export' ? t('privacy.exporting') : t('privacy.erase.exportButton')}
            </button>
            <p className="company-saved" role="status">
              {exported ? t('privacy.exported') : ''}
            </p>
          </div>
        )}
      </section>

      <section className="card members-card privacy-danger" aria-labelledby={`${id}-confirm`}>
        <h3 id={`${id}-confirm`} className="members-card-title">
          {t('privacy.erase.confirmTitle')}
        </h3>
        <p className="members-card-intro">
          {t('privacy.erase.confirmIntro', { name: preview.name })}
        </p>
        {pending === 'erase' ? (
          reauth('erase')
        ) : (
          <form className="privacy-confirm" noValidate onSubmit={confirm}>
            <div className="field">
              <label className="field-label" htmlFor={`${id}-typed`}>
                {t('privacy.erase.typeLabel')}
              </label>
              <p id={`${id}-typed-hint`} className="field-hint">
                <bdi dir="ltr">{preview.email}</bdi>
              </p>
              <input
                ref={typedInput}
                id={`${id}-typed`}
                className="input"
                type="email"
                dir="ltr"
                autoComplete="off"
                spellCheck={false}
                maxLength={254}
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
              {typedErrorText !== undefined && (
                <p id={`${id}-typed-error`} className="field-error">
                  {typedErrorText}
                </p>
              )}
            </div>
            <button
              type="submit"
              className="button-primary button-danger"
              disabled={busy !== undefined}
              aria-busy={busy === 'erase'}
            >
              {busy === 'erase'
                ? t('privacy.erase.deleting')
                : t('privacy.erase.submit', { name: preview.name })}
            </button>
          </form>
        )}
      </section>
    </div>
  );
}
