// One leave (SPEC-staff §4, §5, §13, T35), at /c/<workspace>/staff/leave/<id>: for the person, their
// manager and the Owners. To anyone else it's a page that doesn't exist (§11).
// - What the reader can do comes with it from the server, which checks it again (ADM-1).
// - When it changed meanwhile, the page says so and shows how it is now, instead of failing.
// - The tab names the person at most, never the type: a title stays in the browser's history (LOG-2).
import { ArrowLeft, CalendarCog, CircleX } from 'lucide-react';
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { dayIn } from '../../../shared/days.ts';
import { can, reachOf } from '../../../shared/identity/permissions.ts';
import { getJurisdiction } from '../../../shared/jurisdiction/index.ts';
import type { CountryCode } from '../../../shared/jurisdiction/types.ts';
import {
  leaveWindow,
  maxLeaveText,
  type LeaveDecision,
  type LeaveDetail,
} from '../../../shared/staff/leave.ts';
import { DateField, TextField } from '../../components/ui/fields.tsx';
import { ApiError, api } from '../../lib/api.ts';
import { fieldCodesFromServer } from '../../lib/field-codes.ts';
import { usePreferences } from '../../lib/PreferencesProvider.tsx';
import { useSession } from '../identity/session.tsx';
import { DaysLeft } from './DaysLeft.tsx';
import { daysText } from './draft.ts';
import { LawLink } from './LawLink.tsx';
import { dayProblemText, spanText } from './leave-format.ts';
import { LeaveStatusTag } from './LeaveStatusTag.tsx';
import { leaveHref, staffHref, type LeaveState } from './paths.ts';
import { NotLoaded, useLoaded } from '../../components/useLoaded.tsx';

type Done = NonNullable<LeaveState['done']> | 'approved' | 'rejected' | 'cancelled' | 'moved';
type Problem = 'changed' | 'failed' | 'overlaps';
type Message = { tone: 'notice'; done: Done } | { tone: 'alert'; problem: Problem };
/** What the page is asking about, under the button that asked. */
type Mode = 'read' | 'cancel' | 'move' | 'reject';

export default function LeaveDetailPage() {
  // The bell can go from one leave straight to another: each starts afresh.
  const { id = '' } = useParams();
  return <OneLeave key={id} id={id} />;
}

function OneLeave({ id }: { id: string }) {
  const { t } = useTranslation();
  const { session } = useSession();
  const { workspace = '' } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const { pathname } = location;
  const { done, from } = (location.state ?? {}) as LeaveState;
  const [justDone] = useState(done);
  const loaded = useLoaded<LeaveDetail>(
    `/api/c/${encodeURIComponent(workspace)}/leave/${encodeURIComponent(id)}`,
  );
  const { load, data } = loaded;

  const title =
    data === undefined
      ? t('staff.leave.title')
      : data.mine
        ? t('staff.leave.detail.yours')
        : data.person.name;
  useEffect(() => {
    document.title = `${title} · ${t('platform.app.name')}`;
  }, [title, t]);

  // It's said once: going back or reloading doesn't say it again.
  useEffect(() => {
    if (done !== undefined) {
      void navigate(pathname, { replace: true, state: { from } satisfies LeaveState });
    }
  }, [done, from, pathname, navigate]);

  const approves = can(session.role, 'leave:approve');
  const back = (
    <Link
      to={from ?? (approves ? leaveHref(workspace) : staffHref(workspace))}
      className="text-link privacy-back"
    >
      <ArrowLeft className="button-icon" aria-hidden="true" />
      {t(approves ? 'staff.tabs.leave' : 'staff.back')}
    </Link>
  );
  if (load !== 'ready' || data === undefined) {
    return <NotLoaded load={load} retry={loaded.retry} back={back} of="staff.leave" />;
  }
  return (
    <LeaveView
      leave={data}
      title={title}
      back={back}
      justDone={justDone}
      onChange={loaded.set}
      onGone={loaded.gone}
      onSessionEnded={loaded.sessionEnded}
    />
  );
}

interface LeaveViewProps {
  leave: LeaveDetail;
  title: string;
  back: ReactNode;
  justDone: Done | undefined;
  onChange: (leave: LeaveDetail) => void;
  onGone: () => void;
  onSessionEnded: () => void;
}

function LeaveView({
  leave,
  title,
  back,
  justDone,
  onChange,
  onGone,
  onSessionEnded,
}: LeaveViewProps) {
  const { t } = useTranslation();
  const { language } = usePreferences();
  const { session } = useSession();
  const { workspace = '' } = useParams();
  const [message, setMessage] = useState<Message | undefined>(
    justDone && { tone: 'notice', done: justDone },
  );
  const [mode, setMode] = useState<Mode>('read');
  const [busy, setBusy] = useState(false);
  const [dayError, setDayError] = useState<string | undefined>();
  const [said, setSaid] = useState(0);
  const messageBox = useRef<HTMLParagraphElement>(null);
  const cancelButton = useRef<HTMLButtonElement>(null);
  const moveButton = useRef<HTMLButtonElement>(null);
  const rejectButton = useRef<HTMLButtonElement>(null);
  const before = useRef(mode);

  const { mine, person, status, type, actions, changed } = leave;
  const { name: company, country } = session.workspace;
  const path = `/api/c/${encodeURIComponent(workspace)}/leave/${encodeURIComponent(leave.id)}`;

  // What was asked is over, and its button may be gone, so what came of it takes the focus.
  useEffect(() => {
    if (said > 0) messageBox.current?.focus();
  }, [said]);
  // Closing a question gives the focus back to the button that opened it. When it was answered, the
  // message has the focus instead.
  useEffect(() => {
    const was = before.current;
    before.current = mode;
    if (mode !== 'read' || message !== undefined) return;
    if (was === 'cancel') cancelButton.current?.focus();
    if (was === 'move') moveButton.current?.focus();
    if (was === 'reject') rejectButton.current?.focus();
  }, [mode, message]);

  function say(next: Message): void {
    setMessage(next);
    setSaid((count) => count + 1);
  }

  function open(next: Mode): void {
    setMessage(undefined);
    setDayError(undefined);
    setMode(next);
  }

  /** Shows how it is now, after someone else changed it. */
  async function reload(): Promise<void> {
    try {
      onChange(await api.get<LeaveDetail>(path));
      setMode('read');
      say({ tone: 'alert', problem: 'changed' });
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) onSessionEnded();
      else if (error instanceof ApiError && error.status === 404) onGone();
      else say({ tone: 'alert', problem: 'failed' });
    }
  }

  async function act(action: string, body: object, then: Done): Promise<void> {
    if (busy) return;
    setMessage(undefined);
    setDayError(undefined);
    setBusy(true);
    try {
      onChange(await api.post<LeaveDetail>(`${path}/${action}`, body));
      setMode('read');
      say({ tone: 'notice', done: then });
    } catch (error) {
      if (!(error instanceof ApiError)) say({ tone: 'alert', problem: 'failed' });
      else if (error.status === 401) onSessionEnded();
      else if (error.status === 404) onGone();
      else if (error.code === 'LEAVE_OVERLAPS') say({ tone: 'alert', problem: 'overlaps' });
      else if (error.status === 409 || error.status === 403) await reload();
      else if (error.status === 422 && action === 'last-day') {
        setDayError(Object.values(fieldCodesFromServer(error.fields))[0] ?? 'format');
      } else say({ tone: 'alert', problem: 'failed' });
    } finally {
      setBusy(false);
    }
  }

  const decide = (decision: LeaveDecision) => void act('decision', decision, decision.decision);
  const moment = new Intl.DateTimeFormat(language, { dateStyle: 'medium', timeStyle: 'short' });
  const canCancel = actions.includes('cancel');
  const canMove = actions.includes('move-last-day');
  return (
    <div className="members-page customer-page">
      <div className="customer-header">
        <div className="customer-who">
          {back}
          <h2 className="members-title customer-title">
            <bdi>{title}</bdi>
          </h2>
          <p className="customer-kind">
            {t(`staff.leave.types.${type}`)}
            <LeaveStatusTag leave={leave} />
          </p>
        </div>
        {(canCancel || canMove) && (
          <div className="customer-actions">
            {canMove && (
              <button
                ref={moveButton}
                type="button"
                className="button-secondary"
                aria-expanded={mode === 'move'}
                onClick={() => open(mode === 'move' ? 'read' : 'move')}
              >
                <CalendarCog className="button-icon" aria-hidden="true" />
                {t('staff.leave.detail.move')}
              </button>
            )}
            {canCancel && (
              <button
                ref={cancelButton}
                type="button"
                className="button-secondary"
                aria-expanded={mode === 'cancel'}
                onClick={() => open(mode === 'cancel' ? 'read' : 'cancel')}
              >
                <CircleX className="button-icon" aria-hidden="true" />
                {t('staff.leave.detail.cancel')}
              </button>
            )}
          </div>
        )}
      </div>

      {message !== undefined && (
        <p
          ref={messageBox}
          tabIndex={-1}
          className={message.tone === 'alert' ? 'form-alert' : 'form-notice'}
          role={message.tone === 'alert' ? 'alert' : 'status'}
        >
          {t(`staff.leave.detail.${message.tone === 'alert' ? message.problem : message.done}`)}
        </p>
      )}

      {mode === 'cancel' && (
        <CancelQuestion
          text={
            mine
              ? t('staff.leave.detail.cancelQuestion')
              : t('staff.leave.detail.cancelTells', { name: person.name })
          }
          busy={busy}
          onConfirm={() => void act('cancel', { status }, 'cancelled')}
          onKeep={() => open('read')}
        />
      )}
      {mode === 'move' && (
        <MoveLastDay
          leave={leave}
          country={country}
          busy={busy}
          error={dayError}
          onSave={(to) => {
            if (to === leave.lastDay) open('read');
            else void act('last-day', { from: leave.lastDay, to }, 'moved');
          }}
          onClose={() => open('read')}
        />
      )}

      <section className="card members-card" aria-label={t('staff.leave.title')}>
        <dl className="customer-details leave-details">
          <Detail term={t('staff.leave.fields.days')}>{spanText(leave, language, t)}</Detail>
          <Detail term={t('staff.leave.fields.workingDays')}>
            {daysText(leave.halfDays, language)}
          </Detail>
          <Detail term={t('staff.leave.fields.sent')}>
            <time dateTime={leave.createdAt}>{moment.format(new Date(leave.createdAt))}</time>
          </Detail>
          {changed !== null && status !== 'pending' && (
            // Sick leave is never decided: while it stands, a change is another last day.
            <Detail
              term={t(
                `staff.leave.fields.${type === 'sick' && status === 'approved' ? 'moved' : status}`,
              )}
            >
              <time dateTime={changed.at}>{moment.format(new Date(changed.at))}</time>
              <span className="customers-sub">
                {changed.by === null ? t('customers.notes.former') : <bdi>{changed.by}</bdi>}
              </span>
            </Detail>
          )}
        </dl>
        {leave.comment !== null && (
          <Text term={t('staff.leave.fields.comment')}>{leave.comment}</Text>
        )}
        {leave.decisionNote !== null && (
          <Text term={t('staff.leave.fields.note')}>{leave.decisionNote}</Text>
        )}
        {leave.afterwards !== null && (
          <div className="leave-after">
            <DaysLeft years={leave.afterwards} />
          </div>
        )}
        <OnVacation leave={leave} country={country} />
        {mine && status === 'approved' && !canCancel && (
          <p className="leave-ask">{t('staff.leave.detail.askApprover')}</p>
        )}
        <p className="customer-dates">
          {mine
            ? t('staff.leave.detail.seenOwn', { company })
            : t('staff.leave.detail.seen', { company, name: person.name })}
        </p>
      </section>

      {actions.includes('decide') && (
        <section className="card members-card" aria-labelledby="leave-decide">
          <h3 id="leave-decide" className="members-card-title">
            {t('staff.leave.detail.decide')}
          </h3>
          <AlsoAway leave={leave} />
          {mode === 'reject' ? (
            <RejectForm
              name={person.name}
              busy={busy}
              onReject={(note) => decide({ decision: 'rejected', note })}
              onClose={() => open('read')}
            />
          ) : (
            <div className="button-row leave-answer">
              <button
                type="button"
                className="button-primary"
                disabled={busy}
                aria-busy={busy}
                onClick={() => decide({ decision: 'approved' })}
              >
                {t('staff.leave.detail.approve')}
              </button>
              <button
                ref={rejectButton}
                type="button"
                className="button-secondary"
                onClick={() => open('reject')}
              >
                {t('staff.leave.detail.reject')}
              </button>
            </div>
          )}
        </section>
      )}
    </div>
  );
}

/** Approved vacation that sick leave falls on goes back, on the law's own condition (§5.3). */
function OnVacation({ leave, country }: { leave: LeaveDetail; country: CountryCode }) {
  const { t } = useTranslation();
  const { language } = usePreferences();
  if (leave.onVacation === 0) return null;
  const { leave: rules, language: lang } = getJurisdiction(country);
  const { condition, source } = rules.illness;
  return (
    <p className="leave-ask">
      {t('staff.leave.detail.onVacation', { total: daysText(leave.onVacation, language) })}{' '}
      {t(`staff.leave.detail.${condition}`)} <LawLink source={source} lang={lang} />
    </p>
  );
}

/** Who else the reader decides for is away then: names and dates, never why (§4). */
function AlsoAway({ leave }: { leave: LeaveDetail }) {
  const { t } = useTranslation();
  const { language } = usePreferences();
  const { session } = useSession();
  if (leave.alsoAway === null) return null;
  const { people, total } = leave.alsoAway;
  if (total === 0) {
    const team = reachOf(session.role, 'leave:approve') === 'team';
    return (
      <p className="members-card-intro">
        {t(team ? 'staff.leave.detail.nobodyAwayTeam' : 'staff.leave.detail.nobodyAway')}
      </p>
    );
  }
  const more = total - people.length;
  return (
    <div className="leave-away">
      <h4 className="leave-away-title">{t('staff.leave.detail.alsoAway')}</h4>
      <ul>
        {people.map((away) => (
          <li key={`${away.name} ${away.firstDay} ${away.firstPart}`}>
            <bdi>{away.name}</bdi>
            <span className="customers-sub">{spanText(away, language, t)}</span>
          </li>
        ))}
      </ul>
      {more > 0 && (
        <p className="customers-sub">
          {t('staff.leave.detail.moreAway', {
            total: new Intl.NumberFormat(language).format(more),
          })}
        </p>
      )}
    </div>
  );
}

function CancelQuestion({
  text,
  busy,
  onConfirm,
  onKeep,
}: {
  text: string;
  busy: boolean;
  onConfirm: () => void;
  onKeep: () => void;
}) {
  const { t } = useTranslation();
  const question = useRef<HTMLParagraphElement>(null);
  useEffect(() => question.current?.focus(), []);
  return (
    <div className="note-question leave-question">
      <p ref={question} tabIndex={-1}>
        {text}
      </p>
      <div className="button-row">
        <button
          type="button"
          className="button-primary button-danger"
          disabled={busy}
          aria-busy={busy}
          onClick={onConfirm}
        >
          {t('staff.leave.detail.cancel')}
        </button>
        <button type="button" className="button-secondary" onClick={onKeep}>
          {t('staff.leave.detail.keep')}
        </button>
      </div>
    </div>
  );
}

function MoveLastDay({
  leave,
  country,
  busy,
  error,
  onSave,
  onClose,
}: {
  leave: LeaveDetail;
  country: CountryCode;
  busy: boolean;
  /** The server's code for what's wrong with the day. */
  error: string | undefined;
  onSave: (day: string) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const { language } = usePreferences();
  const id = useId();
  const [day, setDay] = useState<string>(leave.lastDay);
  const [wrong, setWrong] = useState<string | undefined>();
  const { latest } = leaveWindow(country, dayIn(getJurisdiction(country).timeZone, new Date()));
  useEffect(() => document.getElementById(id)?.focus(), [id, error]);

  const code = wrong ?? error;
  function save(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    const found =
      day === ''
        ? 'format'
        : day < leave.firstDay
          ? 'before-first'
          : day > latest
            ? 'too-late'
            : undefined;
    setWrong(found);
    if (found === undefined) onSave(day);
    else document.getElementById(id)?.focus();
  }

  return (
    <form className="note-question leave-question" noValidate onSubmit={save}>
      <DateField
        id={id}
        label={t('staff.leave.detail.moveLabel')}
        value={day}
        min={leave.firstDay}
        max={latest}
        error={
          code === undefined
            ? undefined
            : dayProblemText(code, { min: leave.firstDay, max: latest }, language, t)
        }
        onChange={(next) => {
          setDay(next);
          setWrong(undefined);
        }}
      />
      <div className="button-row">
        <button type="submit" className="button-primary" disabled={busy} aria-busy={busy}>
          {busy ? t('staff.leave.detail.saving') : t('staff.leave.detail.save')}
        </button>
        <button type="button" className="button-secondary" onClick={onClose}>
          {t('staff.leave.form.cancel')}
        </button>
      </div>
    </form>
  );
}

function RejectForm({
  name,
  busy,
  onReject,
  onClose,
}: {
  name: string;
  busy: boolean;
  onReject: (note: string) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const [note, setNote] = useState('');
  useEffect(() => document.getElementById(id)?.focus(), [id]);
  return (
    <form
      className="leave-reject"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        onReject(note);
      }}
    >
      <TextField
        id={id}
        label={t('staff.leave.detail.rejectNote')}
        hint={t('staff.leave.detail.rejectNoteHint', { name })}
        lines={3}
        maxLength={maxLeaveText}
        value={note}
        onChange={setNote}
      />
      <div className="button-row">
        <button type="submit" className="button-primary" disabled={busy} aria-busy={busy}>
          {t('staff.leave.detail.rejectNow')}
        </button>
        <button type="button" className="button-secondary" onClick={onClose}>
          {t('staff.leave.form.cancel')}
        </button>
      </div>
    </form>
  );
}

function Detail({ term, children }: { term: string; children: ReactNode }) {
  return (
    <div className="customer-detail">
      <dt>{term}</dt>
      <dd>{children}</dd>
    </div>
  );
}

/** What someone wrote, as text with its line breaks, each line in its own direction. */
function Text({ term, children }: { term: string; children: string }) {
  return (
    <div className="customer-detail leave-text">
      <p className="leave-text-term">{term}</p>
      <p className="note-body">{children}</p>
    </div>
  );
}
