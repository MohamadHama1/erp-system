// Asking for leave, or reporting sick (SPEC-staff §4, §5, §13, T35), at /c/<workspace>/staff/leave/new.
// - The days are counted as they're chosen, with the server's own rules, and the holidays it skips
//   are named. Vacation also says what it leaves of the leave year (T36). The server counts again.
// - Sick leave has two dates and nothing else. Nothing here asks what's wrong (§5.1).
// - Leaving with something filled in asks first.
import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { can } from '../../../shared/identity/permissions.ts';
import { getJurisdiction } from '../../../shared/jurisdiction/index.ts';
import {
  askedTypes,
  maxLeaveText,
  type LeaveDetail,
  type LeaveFormContext,
  type LeaveType,
} from '../../../shared/staff/leave.ts';
import { DateField, SelectField, TextField } from '../../components/ui/fields.tsx';
import { UnsavedChanges } from '../../components/ui/UnsavedChanges.tsx';
import { ApiError, api } from '../../lib/api.ts';
import { formatDay } from '../../lib/dates.ts';
import { fieldCodesFromServer, type FieldCodes } from '../../lib/field-codes.ts';
import { usePreferences } from '../../lib/PreferencesProvider.tsx';
import { useSession } from '../identity/session.tsx';
import { DaysLeft } from './DaysLeft.tsx';
import { daysText } from './draft.ts';
import {
  costOf,
  emptyDraft,
  hasHalfDay,
  isOneDay,
  leaveBodyOf,
  leftOf,
  windowOf,
  withFirstDay,
  type LeaveDraft,
  type Portion,
} from './leave-draft.ts';
import { LawLink } from './LawLink.tsx';
import { dayProblemText } from './leave-format.ts';
import {
  leaveDetailHref,
  leaveHref,
  staffHref,
  type LeaveState,
  type NewLeaveState,
} from './paths.ts';
import { NotLoaded, useLoaded } from '../../components/useLoaded.tsx';

/** The fields in the order they're shown, so the first wrong one takes focus. */
const fieldOrder = ['firstDay', 'lastDay', 'comment'] as const;
const types: readonly LeaveType[] = [...askedTypes, 'sick'];

export default function LeaveFormPage() {
  const { workspace = '' } = useParams();
  const context = useLoaded<LeaveFormContext>(`/api/c/${encodeURIComponent(workspace)}/leave/new`);
  if (context.load !== 'ready' || context.data === undefined) {
    return <NotLoaded load={context.load} retry={context.retry} of="staff.leave" />;
  }
  return <LeaveForm context={context.data} onSessionEnded={context.sessionEnded} />;
}

interface LeaveFormProps {
  context: LeaveFormContext;
  onSessionEnded: () => void;
}

function LeaveForm({ context, onSessionEnded }: LeaveFormProps) {
  const { t } = useTranslation();
  const { language } = usePreferences();
  const { session } = useSession();
  const { workspace = '' } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const id = useId();
  const company = session.workspace.name;
  const isOwner = session.role === 'owner';
  const home = can(session.role, 'leave:approve') ? leaveHref(workspace) : staffHref(workspace);
  /** The reader's own leave, where one that overlaps can be found. */
  const yours = home === staffHref(workspace) ? home : `${home}?view=mine`;

  const [draft, setDraft] = useState(() =>
    emptyDraft((location.state as NewLeaveState | null)?.sick === true ? 'sick' : 'vacation'),
  );
  const [errors, setErrors] = useState<FieldCodes>({});
  const [problem, setProblem] = useState<'failed' | 'overlaps' | undefined>();
  const [busy, setBusy] = useState(false);
  const problemBox = useRef<HTMLDivElement>(null);
  // Set once it's sent, so going on to the leave doesn't ask.
  const sent = useRef(false);

  const { type } = draft;
  const isSick = type === 'sick';
  // The tab never says which: a title stays in the browser's history (LOG-2).
  const heading = t(isSick ? 'staff.leave.form.sickTitle' : 'staff.leave.form.title');
  const tabTitle = t('staff.leave.form.title');
  useEffect(() => {
    document.title = `${tabTitle} · ${t('platform.app.name')}`;
  }, [tabTitle, t]);

  useEffect(() => {
    if (problem !== undefined) problemBox.current?.focus();
  }, [problem]);

  const unsaved = useCallback(
    () =>
      !sent.current &&
      (draft.firstDay !== '' || draft.lastDay !== '' || draft.comment.trim() !== ''),
    [draft],
  );

  function change(next: LeaveDraft): void {
    setDraft(next);
    // What was wrong with the days may not be any more, whichever of them changed.
    setErrors((current) => (next.comment === draft.comment ? pick(current, 'comment') : {}));
    setProblem(undefined);
  }

  function showErrors(codes: FieldCodes): void {
    setErrors(codes);
    const first = fieldOrder.find((field) => codes[field] !== undefined);
    if (first === undefined) setProblem('failed');
    else document.getElementById(`${id}-${first}`)?.focus();
  }

  async function send(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (busy) return;
    setProblem(undefined);
    const checked = leaveBodyOf(draft, context);
    if (!('body' in checked)) {
      showErrors(checked.wrong);
      return;
    }
    setErrors({});
    setBusy(true);
    try {
      const leave = await api.post<LeaveDetail>(
        `/api/c/${encodeURIComponent(workspace)}/leave`,
        checked.body,
      );
      sent.current = true;
      const done = isSick ? 'recorded' : leave.status === 'approved' ? 'approvedAtOnce' : 'sent';
      void navigate(leaveDetailHref(workspace, leave.id), {
        replace: true,
        state: { done } satisfies LeaveState,
      });
    } catch (error) {
      if (!(error instanceof ApiError)) setProblem('failed');
      else if (error.status === 401) onSessionEnded();
      else if (error.status === 422) showErrors(fieldCodesFromServer(error.fields));
      else setProblem(error.code === 'LEAVE_OVERLAPS' ? 'overlaps' : 'failed');
    } finally {
      setBusy(false);
    }
  }

  const window = windowOf(type, context);
  const dayError = (field: 'firstDay' | 'lastDay'): string | undefined => {
    const code = errors[field];
    const days = { ...window[field], startDate: context.startDate };
    return code === undefined ? undefined : dayProblemText(code, days, language, t);
  };

  function intro(): string {
    if (isSick) return t('staff.leave.form.sickIntro');
    if (isOwner) return t('staff.leave.form.introOwner');
    return context.manager === null
      ? t('staff.leave.form.introOwners', { company })
      : t('staff.leave.form.intro', { manager: context.manager });
  }

  const portionTexts: Record<Portion, string> = {
    whole: t('staff.leave.form.whole'),
    morning: t('staff.leave.form.onlyMorning'),
    afternoon: t('staff.leave.form.onlyAfternoon'),
  };
  const portions = <T extends Portion>(...values: T[]) =>
    values.map((value) => ({ value, label: portionTexts[value] }));
  const twoDays = draft.firstDay !== '' && draft.lastDay !== '' && !isOneDay(draft);
  return (
    <div className="members-page customer-form">
      <UnsavedChanges unsaved={unsaved} />
      <div className="members-header">
        <h2 className="members-title">{heading}</h2>
        <p className="members-intro">
          <bdi>{intro()}</bdi>
        </p>
      </div>

      {problem !== undefined && (
        <div ref={problemBox} tabIndex={-1} className="form-alert" role="alert">
          {problem === 'failed' ? (
            <p>{t('staff.leave.form.failed')}</p>
          ) : (
            <>
              <p>{t(isSick ? 'staff.leave.form.overlapsSick' : 'staff.leave.form.overlaps')}</p>
              <Link to={yours} className="button-secondary">
                {t('staff.leave.form.showYours')}
              </Link>
            </>
          )}
        </div>
      )}

      <form className="customer-form-parts" noValidate onSubmit={(event) => void send(event)}>
        <section className="card members-card" aria-label={heading}>
          <div className="company-fields leave-fields">
            <SelectField<LeaveType>
              id={`${id}-type`}
              label={t('staff.leave.form.type')}
              wide
              value={type}
              options={types.map((one) => ({ value: one, label: t(`staff.leave.types.${one}`) }))}
              onChange={(chosen) => change({ ...draft, type: chosen === '' ? type : chosen })}
            />
            <DateField
              id={`${id}-firstDay`}
              label={t('staff.leave.form.firstDay')}
              value={draft.firstDay}
              {...window.firstDay}
              error={dayError('firstDay')}
              onChange={(day) => change(withFirstDay(draft, day))}
            />
            <DateField
              id={`${id}-lastDay`}
              label={t(isSick ? 'staff.leave.form.expectedLastDay' : 'staff.leave.form.lastDay')}
              hint={isSick ? t('staff.leave.form.expectedHint') : undefined}
              value={draft.lastDay}
              {...window.lastDay}
              error={dayError('lastDay')}
              onChange={(day) => change({ ...draft, lastDay: day })}
            />
            {!isSick && isOneDay(draft) && (
              <SelectField<Portion>
                id={`${id}-single`}
                label={t('staff.leave.form.dayPart')}
                wide
                value={draft.single}
                options={portions('whole', 'morning', 'afternoon')}
                onChange={(single) =>
                  change({ ...draft, single: single === '' ? 'whole' : single })
                }
              />
            )}
            {!isSick && twoDays && (
              <>
                <SelectField<LeaveDraft['first']>
                  id={`${id}-first`}
                  label={t('staff.leave.form.firstPart')}
                  value={draft.first}
                  options={portions('whole', 'afternoon')}
                  onChange={(first) => change({ ...draft, first: first === '' ? 'whole' : first })}
                />
                <SelectField<LeaveDraft['last']>
                  id={`${id}-last`}
                  label={t('staff.leave.form.lastPart')}
                  value={draft.last}
                  options={portions('whole', 'morning')}
                  onChange={(last) => change({ ...draft, last: last === '' ? 'whole' : last })}
                />
              </>
            )}
            {!isSick && (
              <TextField
                id={`${id}-comment`}
                label={t('staff.leave.form.comment')}
                hint={t(
                  isOwner ? 'staff.leave.form.commentHintOwner' : 'staff.leave.form.commentHint',
                )}
                error={
                  errors.comment === undefined
                    ? undefined
                    : t('staff.leave.form.errors.comment', { maximum: maxLeaveText })
                }
                wide
                lines={3}
                maxLength={maxLeaveText}
                value={draft.comment}
                onChange={(comment) => change({ ...draft, comment })}
              />
            )}
          </div>
          <Cost draft={draft} context={context} company={company} />
        </section>
        <div className="company-save">
          <button type="submit" className="button-primary" disabled={busy} aria-busy={busy}>
            {busy ? t('staff.leave.form.sending') : t('staff.leave.form.send')}
          </button>
          <Link to={home} className="button-secondary">
            {t('staff.leave.form.cancel')}
          </Link>
        </div>
      </form>
    </div>
  );
}

const pick = (codes: FieldCodes, field: string): FieldCodes =>
  codes[field] === undefined ? {} : { [field]: codes[field] };

/** What the chosen days cost in working days, what vacation leaves, and what isn't counted. */
function Cost({
  draft,
  context,
  company,
}: {
  draft: LeaveDraft;
  context: LeaveFormContext;
  company: string;
}) {
  const { t } = useTranslation();
  const { language } = usePreferences();
  const { country, state } = context;
  const cost = costOf(draft, context);
  const jurisdiction = getJurisdiction(country);
  const { wholeDays } = jurisdiction.leave;
  const saysHalfDays = draft.type === 'vacation' && hasHalfDay(draft) ? wholeDays : undefined;
  return (
    <div className="leave-cost" role="status">
      {cost !== undefined && (
        <>
          <p className="leave-cost-total">
            {t('staff.leave.form.workingDays', { total: daysText(cost.halfDays, language) })}
          </p>
          <DaysLeft years={leftOf(draft, context)} />
          {cost.holidays.length > 0 && (
            <>
              <p>{t('staff.leave.form.holidays')}</p>
              <ul>
                {cost.holidays.map(({ date, name }) => (
                  <li key={date}>
                    {formatDay(date, language)}: <bdi lang={jurisdiction.language}>{name}</bdi>
                  </li>
                ))}
              </ul>
            </>
          )}
          {saysHalfDays !== undefined && (
            <p>
              {t('staff.leave.form.wholeDays', { company })}{' '}
              <LawLink source={saysHalfDays} lang={jurisdiction.language} />
            </p>
          )}
          {jurisdiction.holidaysByState && state === null && (
            <p>{t('staff.leave.form.noState', { company })}</p>
          )}
        </>
      )}
    </div>
  );
}
