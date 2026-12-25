// Creating and editing an appointment (SPEC-calendar §3, §6, §13, T47), at /c/<workspace>/calendar/new
// and …/calendar/<id>/edit: one form.
// - It's checked with the server's own schema first, and the server's answer has the final say.
//   What's wrong shows next to its field, and the first such field takes focus.
// - When someone is booked or absent at that time, nothing is saved: the form says who and what, and
//   offers to save it anyway or to change the time (§6).
// - Employees make appointments for themselves only (§4), so they choose no one.
// - If someone else saved in between, nothing is overwritten: the page offers their version.
// - Leaving with unsaved changes asks first.
import { TriangleAlert } from 'lucide-react';
import { useCallback, useEffect, useId, useMemo, useRef, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import {
  maxNotesLength,
  maxPeople,
  maxPlaceLength,
  maxTitleLength,
  type Appointment,
  type AppointmentSave,
  type CalendarPeople,
  type Conflicts,
} from '../../../shared/calendar/appointment.ts';
import { bookableDays } from '../../../shared/calendar/period.ts';
import { dayIn } from '../../../shared/days.ts';
import { reachOf } from '../../../shared/identity/permissions.ts';
import { getJurisdiction } from '../../../shared/jurisdiction/index.ts';
import {
  DateField,
  describedBy,
  Messages,
  TextField,
  TimeField,
} from '../../components/ui/fields.tsx';
import { UnsavedChanges } from '../../components/ui/UnsavedChanges.tsx';
import { Blocked, NotLoaded, useLoaded, type Loaded } from '../../components/useLoaded.tsx';
import { apart } from '../../lib/apart.ts';
import { ApiError, api } from '../../lib/api.ts';
import { formatDay } from '../../lib/dates.ts';
import { fieldCodesFromServer, type FieldCodes } from '../../lib/field-codes.ts';
import { usePreferences } from '../../lib/PreferencesProvider.tsx';
import { CustomerPicker } from '../customers/CustomerPicker.tsx';
import { useSession } from '../identity/session.tsx';
import { toggled } from '../tasks/draft.ts';
import { SwitchedOff } from '../tasks/ProjectTags.tsx';
import {
  bodyOfAppointment,
  checkAppointment,
  draftOfAppointment,
  formCodesOf,
  newAppointment,
  peopleChoices,
  sameAppointment,
  whoFor,
  withStart,
  type AppointmentDraft,
  type FormCodes,
  type FormField,
} from './appointment-draft.ts';
import { calendarDayOf, startTimeOf } from './calendar-view.ts';
import { Clashes } from './Clashes.tsx';
import { appointmentHref, calendarHref, type AppointmentState } from './paths.ts';
import { ZoneNote } from './ZoneNote.tsx';

type Problem = 'failed' | 'conflict';

/** The fields in the order they're shown, so the first wrong one takes focus. */
const fieldOrder: readonly FormField[] = [
  'title',
  'fromDay',
  'fromTime',
  'toDay',
  'toTime',
  'personIds',
  'customerId',
  'place',
  'notes',
];
/** Who's in the way depends on these, so changing one makes the warning about them old. */
const aboutClashes: readonly (keyof AppointmentDraft)[] = [
  'fromDay',
  'fromTime',
  'toDay',
  'toTime',
  'personIds',
];

/** Longer notes can be pasted and are then said to be too long, rather than cut without a word. */
const roomToPaste = maxNotesLength * 10;

const apiBaseOf = (workspace: string) => `/api/c/${encodeURIComponent(workspace)}`;
const appointmentPath = (workspace: string, id: string) =>
  `${apiBaseOf(workspace)}/appointments/${encodeURIComponent(id)}`;

export default function AppointmentFormPage() {
  const { workspace = '', id } = useParams();
  return id === undefined ? (
    <NewAppointment workspace={workspace} />
  ) : (
    <ExistingAppointment key={id} workspace={workspace} id={id} />
  );
}

function BackToCalendar({ workspace }: { workspace: string }) {
  const { t } = useTranslation();
  return (
    <Link to={calendarHref(workspace)} className="text-link">
      {t('calendar.back')}
    </Link>
  );
}

function NewAppointment({ workspace }: { workspace: string }) {
  const people = useLoaded<CalendarPeople>(`${apiBaseOf(workspace)}/calendar/people`);
  if (people.data === undefined) {
    return <NotLoaded {...people} back={<BackToCalendar workspace={workspace} />} of="calendar" />;
  }
  return <AppointmentForm workspace={workspace} people={people} choices={people.data} />;
}

function ExistingAppointment({ workspace, id }: { workspace: string; id: string }) {
  const { t } = useTranslation();
  const location = useLocation();
  const people = useLoaded<CalendarPeople>(`${apiBaseOf(workspace)}/calendar/people`);
  const appointment = useLoaded<Appointment>(appointmentPath(workspace, id));
  // The appointment's own answer says most: whether it's there at all.
  const waiting =
    appointment.data === undefined || appointment.load !== 'ready' ? appointment : people;
  if (appointment.data === undefined || appointment.load !== 'ready' || people.data === undefined) {
    return <NotLoaded {...waiting} back={<BackToCalendar workspace={workspace} />} of="calendar" />;
  }
  if (!appointment.data.canChange) {
    return (
      <Blocked title={t('calendar.form.noAccessTitle')} text={t('calendar.detail.readOnly')}>
        <Link
          to={appointmentHref(workspace, id)}
          state={location.state as unknown}
          className="button-secondary"
        >
          {t('calendar.form.openAppointment')}
        </Link>
      </Blocked>
    );
  }
  return (
    <AppointmentForm
      workspace={workspace}
      people={people}
      choices={people.data}
      existing={{ appointment: appointment.data, loaded: appointment }}
    />
  );
}

interface AppointmentFormProps {
  workspace: string;
  people: Loaded<CalendarPeople>;
  choices: CalendarPeople;
  /** Left out for a new appointment. */
  existing?: { appointment: Appointment; loaded: Loaded<Appointment> };
}

function AppointmentForm({ workspace, people, choices, existing }: AppointmentFormProps) {
  const { t } = useTranslation();
  const { language } = usePreferences();
  const { session } = useSession();
  const navigate = useNavigate();
  const location = useLocation();
  const { list } = (location.state ?? {}) as AppointmentState;
  const id = useId();
  const { timeZone } = getJurisdiction(session.workspace.country);
  const today = dayIn(timeZone, new Date());
  const { first, last } = bookableDays(today);
  const booksOthers = reachOf(session.role, 'calendar:write') === 'all';
  const appointment = existing?.appointment;
  const path =
    appointment === undefined
      ? `${apiBaseOf(workspace)}/appointments`
      : appointmentPath(workspace, appointment.id);

  const [original, setOriginal] = useState(() => {
    if (appointment !== undefined) {
      return { draft: draftOfAppointment(appointment), updatedAt: appointment.updatedAt };
    }
    const query = new URLSearchParams(location.search);
    const day = calendarDayOf(query.get('day')) ?? today;
    const time = startTimeOf(query.get('time'));
    const who = booksOthers ? whoFor(choices, query.get('person')) : choices.you;
    return { draft: newAppointment(day, who, time), updatedAt: '' };
  });
  const [draft, setDraft] = useState(original.draft);
  const [errors, setErrors] = useState<FormCodes>({});
  const [problem, setProblem] = useState<Problem | undefined>();
  const [clashes, setClashes] = useState<Conflicts | undefined>();
  const [nowCurrent, setNowCurrent] = useState(false);
  const [busy, setBusy] = useState<'save' | 'anyway' | undefined>();
  const problemBox = useRef<HTMLDivElement>(null);
  const clashTitle = useRef<HTMLHeadingElement>(null);
  // Set once a save has gone through, so leaving for the appointment's page doesn't ask.
  const saved = useRef(false);

  const heading =
    appointment === undefined
      ? t('calendar.week.add')
      : t('tasks.form.editTitle', { title: original.draft.title });
  useEffect(() => {
    document.title = `${heading} · ${t('platform.app.name')}`;
  }, [heading, t]);

  useEffect(() => {
    if (problem !== undefined) problemBox.current?.focus();
  }, [problem]);
  useEffect(() => {
    if (clashes !== undefined) clashTitle.current?.focus();
  }, [clashes]);

  const unsaved = useCallback(
    () => !saved.current && !sameAppointment(draft, original.draft),
    [draft, original],
  );
  const listed = useMemo(
    () => peopleChoices(choices.people, appointment?.people ?? [], language),
    [choices, appointment, language],
  );

  const kept: AppointmentState = list === undefined ? {} : { list };
  const back =
    appointment === undefined
      ? { to: calendarHref(workspace, list) }
      : { to: appointmentHref(workspace, appointment.id), state: kept };

  function edit(next: AppointmentDraft): void {
    const changed = (Object.keys(next) as (keyof AppointmentDraft)[]).filter(
      (field) => next[field] !== draft[field],
    );
    setDraft(next);
    setNowCurrent(false);
    if (changed.some((field) => aboutClashes.includes(field))) setClashes(undefined);
    setErrors((current) => {
      const rest = { ...current };
      for (const field of changed) {
        delete rest[field === 'customer' || field === 'typedCustomer' ? 'customerId' : field];
      }
      return rest;
    });
  }
  const change = (part: Partial<AppointmentDraft>) => edit({ ...draft, ...part });

  function showErrors(codes: FieldCodes): void {
    const shown = formCodesOf(codes, draft);
    setErrors(shown ?? {});
    const wrong = fieldOrder.find((field) => shown?.[field] !== undefined);
    if (wrong === undefined) setProblem('failed');
    else document.getElementById(`${id}-${wrong}`)?.focus();
  }

  /** Someone ticked has left or was switched off meanwhile: the list is brought up to date. */
  async function refreshPeople(): Promise<void> {
    const [now, current] = await Promise.all([
      api.get<CalendarPeople>(`${apiBaseOf(workspace)}/calendar/people`),
      appointment === undefined ? undefined : api.get<Appointment>(path),
    ]);
    const there = new Set(
      peopleChoices(now.people, current?.people ?? [], language).map((person) => person.id),
    );
    people.set(now);
    if (current !== undefined) existing?.loaded.set(current);
    setDraft((was) => ({ ...was, personIds: was.personIds.filter((one) => there.has(one)) }));
  }

  async function refused(error: unknown): Promise<void> {
    if (!(error instanceof ApiError)) setProblem('failed');
    else if (error.status === 401) people.sessionEnded();
    else if (error.status === 404 && existing !== undefined) existing.loaded.gone();
    else if (error.code === 'CONFLICTS') setClashes(error.details as Conflicts);
    else if (error.code === 'CHANGED_MEANWHILE') setProblem('conflict');
    else if (error.status === 403 && existing !== undefined) {
      // Others are on it now, so it isn't theirs to change: the page says so instead of the form.
      const current = await api.get<Appointment>(path);
      existing.loaded.set(current);
      if (current.canChange) setProblem('failed');
    } else if (error.status === 422) {
      const codes = fieldCodesFromServer(error.fields);
      if (codes['personIds'] === 'cannot_be_chosen') await refreshPeople();
      showErrors(codes);
    } else setProblem('failed');
  }

  async function save(how: 'save' | 'anyway'): Promise<void> {
    if (busy !== undefined) return;
    setProblem(undefined);
    setNowCurrent(false);
    const wrong = checkAppointment(draft);
    if (wrong !== undefined) {
      setClashes(undefined);
      showErrors(wrong);
      return;
    }
    setErrors({});
    setBusy(how);
    try {
      const body = bodyOfAppointment(draft, how === 'anyway');
      const { id: savedId } =
        appointment === undefined
          ? await api.post<Appointment>(path, body)
          : await api.put<Appointment>(path, {
              ...body,
              updatedAt: original.updatedAt,
            } satisfies AppointmentSave);
      saved.current = true;
      void navigate(appointmentHref(workspace, savedId), {
        replace: true,
        state: {
          ...kept,
          done: appointment === undefined ? 'added' : 'saved',
        } satisfies AppointmentState,
      });
    } catch (error) {
      setClashes(undefined);
      await refused(error).catch(() => setProblem('failed'));
    } finally {
      setBusy(undefined);
    }
  }

  async function takeCurrent(): Promise<void> {
    setBusy('save');
    try {
      const [now, current] = await Promise.all([
        api.get<CalendarPeople>(`${apiBaseOf(workspace)}/calendar/people`),
        api.get<Appointment>(path),
      ]);
      const taken = { draft: draftOfAppointment(current), updatedAt: current.updatedAt };
      setOriginal(taken);
      setDraft(taken.draft);
      setErrors({});
      setProblem(undefined);
      setNowCurrent(true);
      people.set(now);
      existing?.loaded.set(current);
    } catch (error) {
      await refused(error).catch(() => setProblem('failed'));
    } finally {
      setBusy(undefined);
    }
  }

  function errorOf(field: FormField): string | undefined {
    const code = errors[field];
    if (code === undefined) return undefined;
    const count = new Intl.NumberFormat(language);
    switch (code) {
      case 'skipped':
        return t('calendar.form.errors.skipped', {
          time: apart(field === 'fromTime' ? draft.fromTime : draft.toTime),
        });
      case 'too_short':
      case 'too_long':
        return t(`calendar.form.errors.${code}`);
      case 'too_early':
      case 'too_late':
        return t(`calendar.form.errors.${code}`, {
          day: formatDay(code === 'too_early' ? first : last, language),
        });
    }
    switch (field) {
      case 'fromDay':
      case 'toDay':
        return t('calendar.form.errors.day');
      case 'fromTime':
      case 'toTime':
        return t('calendar.form.errors.time');
      case 'title':
        return code === 'too_small'
          ? t('calendar.form.errors.title')
          : t('projects.form.errors.invalid');
      case 'personIds':
        if (code === 'too_small') return t('calendar.form.errors.nobody');
        if (code === 'too_big') {
          return t('calendar.form.errors.tooMany', { max: count.format(maxPeople) });
        }
        return t('calendar.form.errors.people');
      case 'customerId':
        return code === 'typed'
          ? t('projects.form.errors.customerTyped')
          : t('projects.form.errors.customer');
      case 'notes':
        if (code !== 'too_big') return t('projects.form.errors.invalid');
        return t('calendar.form.errors.notes', {
          max: count.format(maxNotesLength),
          length: count.format(draft.notes.trim().length),
        });
      case 'place':
        return t('projects.form.errors.invalid');
    }
  }

  const peopleError = errorOf('personIds');
  const you = choices.people.find((person) => person.id === choices.you);
  return (
    <div className="members-page customer-form">
      <UnsavedChanges unsaved={unsaved} />
      <div className="members-header">
        <h2 className="members-title">
          <bdi>{heading}</bdi>
        </h2>
      </div>

      {problem !== undefined && (
        <div ref={problemBox} tabIndex={-1} className="form-alert" role="alert">
          <p>{problem === 'conflict' ? t('calendar.form.conflict') : t('projects.form.failed')}</p>
          {problem === 'conflict' && (
            <button
              type="button"
              className="button-secondary"
              disabled={busy !== undefined}
              onClick={() => void takeCurrent()}
            >
              {t('projects.form.showCurrent')}
            </button>
          )}
        </div>
      )}
      {nowCurrent && (
        <p className="form-notice" role="status">
          {t('projects.form.nowCurrent')}
        </p>
      )}

      <form
        className="customer-form-parts"
        noValidate
        onSubmit={(event: FormEvent<HTMLFormElement>) => {
          event.preventDefault();
          void save('save');
        }}
      >
        <section className="card members-card" aria-label={heading}>
          <div className="company-fields leave-fields">
            <TextField
              id={`${id}-title`}
              label={t('calendar.form.title')}
              value={draft.title}
              error={errorOf('title')}
              maxLength={maxTitleLength}
              wide
              onChange={(title) => change({ title })}
            />
            <div className="field-wide calendar-when">
              <DateField
                id={`${id}-fromDay`}
                label={t('calendar.form.fromDay')}
                value={draft.fromDay}
                error={errorOf('fromDay')}
                min={first}
                max={last}
                onChange={(fromDay) => edit(withStart(draft, { fromDay }))}
              />
              <TimeField
                id={`${id}-fromTime`}
                label={t('calendar.form.fromTime')}
                value={draft.fromTime}
                error={errorOf('fromTime')}
                onChange={(fromTime) => edit(withStart(draft, { fromTime }))}
              />
              <DateField
                id={`${id}-toDay`}
                label={t('calendar.form.toDay')}
                value={draft.toDay}
                error={errorOf('toDay')}
                min={first}
                max={last}
                onChange={(toDay) => change({ toDay })}
              />
              <TimeField
                id={`${id}-toTime`}
                label={t('calendar.form.toTime')}
                value={draft.toTime}
                error={errorOf('toTime')}
                onChange={(toTime) => change({ toTime })}
              />
            </div>
            <div className="field-wide calendar-zone">
              <ZoneNote timeZone={timeZone} day={calendarDayOf(draft.fromDay) ?? today} />
            </div>
            {booksOthers ? (
              <fieldset
                id={`${id}-personIds`}
                tabIndex={-1}
                className="field field-wide customer-kinds project-choices"
                aria-describedby={describedBy(`${id}-personIds`, true, peopleError !== undefined)}
              >
                <legend className="field-label">{t('calendar.form.people')}</legend>
                {listed.map((person) => (
                  <label key={person.id} className="check">
                    <input
                      type="checkbox"
                      checked={draft.personIds.includes(person.id)}
                      onChange={() => change({ personIds: toggled(draft.personIds, person.id) })}
                    />
                    <span className="staff-name">
                      <bdi>{person.name}</bdi>
                      {!person.active && <SwitchedOff />}
                    </span>
                  </label>
                ))}
                <Messages
                  id={`${id}-personIds`}
                  hint={t('calendar.form.peopleHint')}
                  error={peopleError}
                />
              </fieldset>
            ) : (
              <div className="field field-wide">
                <p className="field-label">{t('calendar.form.people')}</p>
                <p>
                  <bdi>{you?.name}</bdi>
                </p>
                <Messages
                  id={`${id}-personIds`}
                  hint={t('calendar.form.onlyYou')}
                  error={peopleError}
                />
              </div>
            )}
            <CustomerPicker
              id={`${id}-customerId`}
              apiBase={apiBaseOf(workspace)}
              label={t('calendar.form.customer')}
              error={errorOf('customerId')}
              customer={draft.customer}
              typed={draft.typedCustomer}
              onChange={({ customer, typed }) => change({ customer, typedCustomer: typed })}
            />
            <TextField
              id={`${id}-place`}
              label={t('calendar.form.place')}
              value={draft.place}
              error={errorOf('place')}
              maxLength={maxPlaceLength}
              wide
              onChange={(place) => change({ place })}
            />
            <TextField
              id={`${id}-notes`}
              label={t('calendar.form.notes')}
              hint={t('calendar.form.notesHint')}
              value={draft.notes}
              error={errorOf('notes')}
              maxLength={roomToPaste}
              lines={4}
              wide
              onChange={(notes) => change({ notes })}
            />
          </div>
        </section>

        {clashes !== undefined && (
          <section className="calendar-warning" aria-labelledby={`${id}-clashes`}>
            <h3
              id={`${id}-clashes`}
              ref={clashTitle}
              tabIndex={-1}
              className="calendar-warning-title"
            >
              <TriangleAlert className="button-icon" aria-hidden="true" />
              {t('calendar.form.clashTitle')}
            </h3>
            <Clashes conflicts={clashes} period={bodyOfAppointment(draft, false)} />
            <p>{t('calendar.form.clashBody')}</p>
            <div className="button-row">
              <button
                type="button"
                className="button-primary"
                disabled={busy !== undefined}
                aria-busy={busy === 'anyway'}
                onClick={() => void save('anyway')}
              >
                {busy === 'anyway' ? t('projects.form.saving') : t('calendar.form.saveAnyway')}
              </button>
              <button
                type="button"
                className="button-secondary"
                onClick={() => document.getElementById(`${id}-fromTime`)?.focus()}
              >
                {t('calendar.form.changeTime')}
              </button>
            </div>
          </section>
        )}

        {/* While the form asks about the time, the question's own buttons are the ones to press. */}
        {clashes === undefined && (
          <div className="company-save">
            <button
              type="submit"
              className="button-primary"
              disabled={busy !== undefined}
              aria-busy={busy === 'save'}
            >
              {busy === 'save' && t('projects.form.saving')}
              {busy !== 'save' &&
                (appointment === undefined ? t('calendar.form.saveNew') : t('projects.form.save'))}
            </button>
            <Link {...back} className="button-secondary">
              {t('projects.form.cancel')}
            </Link>
          </div>
        )}
      </form>
    </div>
  );
}
