// The calendar (SPEC-calendar §7, §13, T47 and T48), at /c/<workspace>/calendar: a week or a day on a
// grid of hours, one's own first, and one colleague's or everyone's behind the filter. On a phone a
// week is a list grouped by day.
// - The address holds the view, the day and whose it is, so a link works and Back steps through them.
// - Today is the day it is at the company, wherever this device is.
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import { useCallback, useEffect, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import {
  firstCalendarDay,
  lastCalendarDay,
  maxShown,
  type CalendarDays,
  type CalendarPeople,
} from '../../../shared/calendar/appointment.ts';
import { weekNumber } from '../../../shared/calendar/week.ts';
import { dayIn } from '../../../shared/days.ts';
import { getJurisdiction } from '../../../shared/jurisdiction/index.ts';
import { DateField, SelectField } from '../../components/ui/fields.tsx';
import { Blocked, useLoaded } from '../../components/useLoaded.tsx';
import { api } from '../../lib/api.ts';
import { usePreferences } from '../../lib/PreferencesProvider.tsx';
import { useClock } from '../../lib/use-clock.ts';
import { useMedia } from '../../lib/use-media.ts';
import { useSession } from '../identity/session.tsx';
import { Agenda } from './Agenda.tsx';
import { daysText, dayText } from './calendar-format.ts';
import {
  agendaOf,
  byName,
  calendarDayOf,
  daysBeside,
  daysOf,
  queryOf,
  viewOf,
  views,
  type AgendaDay,
  type CalendarView,
} from './calendar-view.ts';
import { HourGrid } from './HourGrid.tsx';
import {
  calendarHref,
  newAppointmentHref,
  type AppointmentState,
  type CalendarState,
} from './paths.ts';
import { ZoneNote } from './ZoneNote.tsx';

interface Found {
  /** What it was found for: it stays on screen until the next one is there. */
  view: CalendarView;
  found: CalendarDays;
  days: AgendaDay[];
}

export default function CalendarPage() {
  const { t } = useTranslation();
  const { language } = usePreferences();
  const { workspace = '' } = useParams();
  const { session } = useSession();
  const navigate = useNavigate();
  const location = useLocation();
  const { search } = location;
  const { deleted } = (location.state ?? {}) as CalendarState;
  const [deletedTitle] = useState(deleted);
  const id = useId();

  const jurisdiction = getJurisdiction(session.workspace.country);
  const { timeZone } = jurisdiction;
  const view = viewOf(new URLSearchParams(search));
  const clock = useClock(timeZone);
  const isPhone = useMedia('(max-width: 767px)');
  const day = view.day ?? dayIn(timeZone, new Date());
  const { view: kind, who } = view;
  const { first, last } = daysOf(kind, day);
  const base = `/api/c/${encodeURIComponent(workspace)}/calendar`;

  const people = useLoaded<CalendarPeople>(`${base}/people`);
  const loadDays = useCallback(async (): Promise<Found> => {
    const found = await api.get<CalendarDays>(
      `${base}?${String(new URLSearchParams({ from: first, to: last, who }))}`,
    );
    return { view: { view: kind, who }, found, days: agendaOf({ first, last }, found) };
  }, [base, kind, first, last, who]);
  // The days before stay there, faded, until the next ones arrive.
  const { data: shown, load, retry } = useLoaded(loadDays, { keep: true });

  const week = t('calendar.week.title', {
    number: new Intl.NumberFormat(language).format(weekNumber(day)),
  });
  const title = t('platform.modules.calendar.title');
  useEffect(() => {
    document.title = `${title} · ${t('platform.app.name')}`;
  }, [title, t]);

  // "<title> was deleted" is said once: going back or reloading doesn't say it again.
  useEffect(() => {
    if (deleted !== undefined) void navigate({ search }, { replace: true });
  }, [deleted, navigate, search]);

  /** The day field as it's typed: a year on its way to 2027 is 0002 first, and goes nowhere yet. */
  const [typedDay, setTypedDay] = useState<string>(day);
  useEffect(() => setTypedDay(day), [day]);

  const show = (next: CalendarView) => queryOf(next);
  const [before, after] = [daysBeside(kind, day, -1), daysBeside(kind, day, 1)];
  const others = byName(people.data?.people ?? [], language).filter(
    (person) => person.id !== people.data?.you,
  );
  const isOwn = who === 'me' || who === people.data?.you;
  const whose = [
    { value: 'me', label: t('calendar.week.mine') },
    { value: 'all', label: t('calendar.week.everyone') },
    ...others.map(({ id: value, name, active }) => ({
      value,
      label: active ? name : t('tasks.personOff', { name }),
    })),
  ];

  const calendar = ({ days, found }: Found) => ({
    workspace,
    days,
    today: found.today,
    holidayLanguage: jurisdiction.language,
    query: search,
  });

  function goTo(text: string): void {
    setTypedDay(text);
    const next = calendarDayOf(text);
    if (next !== undefined) void navigate({ search: show({ ...view, day: next }) });
  }

  return (
    <div className="customers-page calendar-page">
      {deletedTitle !== undefined && (
        <p className="form-notice" role="status">
          {t('calendar.week.deleted', { title: deletedTitle })}
        </p>
      )}
      <div className="calendar-bar">
        <div className="calendar-steps">
          <StepLink
            query={before && show({ ...view, day: before })}
            back
            label={t(`calendar.${kind}.previous`)}
          />
          <Link to={{ search: show({ view: kind, who }) }} className="button-secondary">
            {t('calendar.week.today')}
          </Link>
          <StepLink
            query={after && show({ ...view, day: after })}
            label={t(`calendar.${kind}.next`)}
          />
        </div>
        <h2 className="calendar-week" aria-live="polite">
          {kind === 'day' ? dayText(day, language, { year: true }) : week}
          <span className="calendar-days">
            {kind === 'day' ? week : daysText({ first, last }, language)}
          </span>
        </h2>
        <div className="segmented" role="group" aria-label={t('calendar.views.label')}>
          {views.map((one) => (
            <button
              key={one}
              type="button"
              className="segment"
              aria-pressed={one === kind}
              onClick={() => void navigate({ search: show({ ...view, view: one }) })}
            >
              {t(`calendar.views.${one}`)}
            </button>
          ))}
        </div>
        <Link
          to={newAppointmentHref(workspace, view.day)}
          state={{ list: search } satisfies AppointmentState}
          className="button-primary customers-add"
        >
          <Plus className="button-icon" aria-hidden="true" />
          {t('calendar.week.add')}
        </Link>
      </div>
      <div className="customers-filters" data-filters="2">
        <SelectField<string>
          id={`${id}-who`}
          label={t('calendar.week.who')}
          value={isOwn ? 'me' : who}
          options={whose}
          onChange={(next) =>
            void navigate({ search: show({ ...view, who: next === '' ? 'me' : next }) })
          }
        />
        <DateField
          id={`${id}-day`}
          label={t('calendar.week.day')}
          value={typedDay}
          min={firstCalendarDay}
          max={lastCalendarDay}
          onChange={goTo}
        />
      </div>
      <ZoneNote timeZone={timeZone} day={first} />

      {load === 'gone' && (
        <Blocked
          title={t('calendar.week.nobodyTitle')}
          text={t('calendar.week.nobody', { company: session.workspace.name })}
        >
          <Link
            to={calendarHref(workspace, show({ ...view, who: 'me' }))}
            className="button-secondary"
          >
            {t('calendar.week.showMine')}
          </Link>
        </Blocked>
      )}
      {load === 'failed' && (
        <div className="form-alert" role="alert">
          <p>{t('calendar.week.failed')}</p>
          <button type="button" className="button-secondary" onClick={retry}>
            {t('identity.twoFactor.retry')}
          </button>
        </div>
      )}
      {load === 'loading' && shown === undefined && (
        <p className="page-loading" role="status">
          {t('calendar.week.loading')}
        </p>
      )}
      {shown !== undefined && (load === 'ready' || load === 'loading') && (
        <div className="customers-results calendar-results" aria-busy={load === 'loading'}>
          {shown.found.appointments === null && (
            <div className="form-notice" role="status">
              <p className="calendar-too-many">{t('calendar.week.tooManyTitle')}</p>
              <p>
                {t(`calendar.${shown.view.view}.tooMany`, {
                  max: new Intl.NumberFormat(language).format(maxShown),
                })}
              </p>
            </div>
          )}
          {shown.found.appointments !== null &&
            (isPhone && shown.view.view === 'week' ? (
              <Agenda {...calendar(shown)} wanted={view.day} />
            ) : (
              <HourGrid
                {...calendar(shown)}
                view={shown.view.view}
                clock={clock}
                forEveryone={shown.view.who === 'all'}
                dayQuery={(one) => show({ view: 'day', day: one, who: shown.view.who })}
              />
            ))}
        </div>
      )}
    </div>
  );
}

/** One step back or on: a link, or nothing to press where the calendar ends. */
function StepLink({
  query,
  label,
  back = false,
}: {
  query: string | undefined;
  label: string;
  back?: boolean;
}) {
  const Icon = back ? ChevronLeft : ChevronRight;
  const icon = <Icon className="size-5 icon-directional" aria-hidden="true" />;
  if (query === undefined) {
    return (
      <span className="icon-button" aria-hidden="true" data-off>
        {icon}
      </span>
    );
  }
  return (
    <Link to={{ search: query }} className="icon-button" aria-label={label} title={label}>
      {icon}
    </Link>
  );
}
