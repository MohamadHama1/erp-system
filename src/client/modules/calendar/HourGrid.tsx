// Days on a grid of hours (SPEC-calendar §7, T48): one, or a week with a column for each. Where things
// go comes from hour-grid.ts.
// - Being on a grid is only how it looks. For the keyboard and a screen reader each day is a section
//   with its heading and a list of links in the order of time.
// - What an appointment has no room for stays readable for a screen reader and in its tooltip, and its
//   page has everything. Its times always show, and so do the icons of what's in its way: the words
//   for those are under the grid as well.
// - With a mouse, an empty half hour opens the form with that time. For everyone else there's the
//   button above the calendar.
import { Plus } from 'lucide-react';
import { useState, type CSSProperties, type MouseEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router';
import type { CalendarAppointment } from '../../../shared/calendar/appointment.ts';
import { dayOf, timeOf } from '../../../shared/calendar/period.ts';
import type { IsoDate } from '../../../shared/jurisdiction/types.ts';
import { apart, directionOf } from '../../lib/apart.ts';
import { usePreferences } from '../../lib/PreferencesProvider.tsx';
import { useMedia } from '../../lib/use-media.ts';
import { dayText, namesText, partText, shortDay } from './calendar-format.ts';
import { byName, type AgendaDay, type DayPart, type ViewKind } from './calendar-view.ts';
import { marks, marksOf } from './CalendarTags.tsx';
import { DayNotes } from './DayNotes.tsx';
import { gridOf, hoursOf, minutesInto, slotAt, type GridItem, type Hours } from './hour-grid.ts';
import { appointmentHref, newAppointmentHref, type AppointmentState } from './paths.ts';

interface HourGridProps {
  workspace: string;
  view: ViewKind;
  days: readonly AgendaDay[];
  /** The day it is at the company, and what its clock shows. */
  today: IsoDate;
  clock: string;
  /** With everyone's appointments, who it is matters more than where. */
  forEveryone: boolean;
  /** The language the public holidays are named in. */
  holidayLanguage: string;
  /** The calendar's own query, for the way back. */
  query: string;
  /** The query for one day, where there's room for all of it. */
  dayQuery: (day: IsoDate) => string;
}

/** Custom properties, which React sets one by one, as the CSP asks for (no style attributes). */
const vars = (values: Record<`--${string}`, number>) => values as CSSProperties;

export function HourGrid({ view, days, today, clock, ...rest }: HourGridProps) {
  const { t } = useTranslation();
  const roomy = useMedia('(min-width: 1600px)');
  const hours = hoursOf(days);
  const most = view === 'day' ? Infinity : roomy ? 3 : 2;
  const grids = days.map((day) => ({ day, grid: gridOf(day, hours, most) }));
  const widest = Math.max(1, ...grids.flatMap(({ grid }) => grid.items.map(({ lanes }) => lanes)));
  const shown = days.flatMap(({ appointments }) =>
    appointments.flatMap(({ appointment }) => marksOf(appointment.people)),
  );
  const key = marks.filter((mark) => shown.includes(mark));
  return (
    <>
      <div
        className="card hours"
        data-view={view}
        style={vars({
          '--days': days.length,
          '--hours': hours.last - hours.first,
          '--widest': widest,
        })}
      >
        <div className="hours-scale" aria-hidden="true">
          {Array.from({ length: hours.last - hours.first }, (_, index) => (
            <span key={index} className="hours-label">
              {apart(`${String(hours.first + index).padStart(2, '0')}:00`)}
            </span>
          ))}
        </div>
        {grids.map(({ day, grid }) => (
          <GridDay
            key={day.day}
            view={view}
            day={day}
            grid={grid}
            hours={hours}
            isToday={day.day === today}
            now={
              day.day === today && dayOf(clock) === today
                ? minutesInto(hours, timeOf(clock))
                : undefined
            }
            {...rest}
          />
        ))}
      </div>
      {key.length > 0 && (
        <p className="hours-key" aria-hidden="true">
          {key.map(({ key: name, icon: Icon }) => (
            <span key={name} className="hours-key-mark">
              <Icon className="staff-tag-icon" />
              {t(`calendar.${name}`)}
            </span>
          ))}
        </p>
      )}
    </>
  );
}

interface GridDayProps extends Omit<HourGridProps, 'days' | 'today' | 'clock'> {
  day: AgendaDay;
  grid: ReturnType<typeof gridOf>;
  hours: Hours;
  isToday: boolean;
  /** How far down the current time is, in minutes, when it's on this day's column. */
  now: number | undefined;
}

function GridDay({
  workspace,
  view,
  day,
  grid,
  hours,
  isToday,
  now,
  forEveryone,
  holidayLanguage,
  query,
  dayQuery,
}: GridDayProps) {
  const { t } = useTranslation();
  const { language } = usePreferences();
  const id = `hours-${day.day}`;
  const { weekday, date } = shortDay(day.day, language);
  const card = (appointment: CalendarAppointment, part: DayPart) => ({
    appointment,
    part,
    forEveryone,
    to: appointmentHref(workspace, appointment.id),
    state: { list: query },
  });
  return (
    <section className="hours-day" aria-labelledby={id} data-today={isToday || undefined}>
      <h3 id={id} className="hours-title" aria-current={isToday ? 'date' : undefined}>
        <span className="visually-hidden">{dayText(day.day, language)}</span>
        {view === 'week' && (
          <span className="hours-date" aria-hidden="true">
            {weekday} <span className="hours-number">{date}</span>
          </span>
        )}
        {isToday && (
          <span className={view === 'week' ? 'visually-hidden' : 'member-tag agenda-today'}>
            {t('calendar.week.today')}
          </span>
        )}
      </h3>
      <div className="hours-notes">
        <DayNotes day={day} holidayLanguage={holidayLanguage} narrow={view === 'week'} />
        {grid.allDay.length > 0 && (
          <ul className="hours-whole">
            {grid.allDay.map((appointment) => (
              <Appointment
                key={appointment.id}
                size="m"
                {...card(appointment, { kind: 'allDay' })}
              />
            ))}
          </ul>
        )}
      </div>
      <Column workspace={workspace} day={day.day} hours={hours} query={query}>
        {day.appointments.length === 0 && (
          <p className="visually-hidden">{t('calendar.week.nothing')}</p>
        )}
        {grid.items.length > 0 && (
          <ul className="hours-list">
            {grid.items.map((item) =>
              item.kind === 'one' ? (
                <Appointment
                  key={item.appointment.id}
                  size={sizeOf(item)}
                  narrow={view === 'week' && item.lanes > 1}
                  place={item}
                  {...card(item.appointment, item.part)}
                />
              ) : (
                <More
                  key={`more-${item.from}`}
                  appointments={item.appointments}
                  place={item}
                  day={day.day}
                  to={{ search: dayQuery(day.day) }}
                />
              ),
            )}
          </ul>
        )}
        {now !== undefined && (
          <div className="hours-now" aria-hidden="true" style={vars({ '--from': now })} />
        )}
      </Column>
    </section>
  );
}

interface MoreProps {
  appointments: readonly CalendarAppointment[];
  place: GridItem;
  day: IsoDate;
  to: { search: string };
}

/** Those there's no room for: how many, and whether anything is in their way. */
function More({ appointments, place, day, to }: MoreProps) {
  const { t } = useTranslation();
  const { language } = usePreferences();
  const count = new Intl.NumberFormat(language).format(appointments.length);
  const marked = marksOf(appointments.flatMap(({ people }) => people));
  return (
    <li className="hours-item" data-marked={marked.length > 0 || undefined} style={placeOf(place)}>
      <Link className="customers-link hours-more" to={to}>
        <span aria-hidden="true">{apart(`+${count}`)}</span>
        <Marks marked={marked} />
        <span className="visually-hidden">
          {[
            t('calendar.grid.more', { more: count, day: dayText(day, language) }),
            ...marked.map(({ key }) => t(`calendar.${key}`)),
          ].join(' · ')}
        </span>
      </Link>
    </li>
  );
}

/** The icons of what's in the way. The words are said beside them, or to a screen reader. */
function Marks({ marked }: { marked: ReturnType<typeof marksOf> }) {
  if (marked.length === 0) return null;
  return (
    <span className="hours-marks" aria-hidden="true">
      {marked.map(({ key, icon: Icon }) => (
        <Icon key={key} className="hours-mark" />
      ))}
    </span>
  );
}

/** What fits: its times and title on one line, on two, or as much as there is. */
const sizeOf = ({ length }: GridItem) => (length < 45 ? 's' : length < 90 ? 'm' : 'l');

const placeOf = ({ from, length, lane, lanes }: GridItem) =>
  vars({ '--from': from, '--length': length, '--lane': lane, '--lanes': lanes });

interface AppointmentProps {
  appointment: CalendarAppointment;
  part: DayPart;
  size: 's' | 'm' | 'l';
  /** In a lane of a week's column, where its times stand under each other. */
  narrow?: boolean;
  /** Left out for one that takes the whole day, above the hours. */
  place?: GridItem;
  forEveryone: boolean;
  to: string;
  state: AppointmentState;
}

function Appointment({
  appointment,
  part,
  size,
  narrow = false,
  place,
  forEveryone,
  to,
  state,
}: AppointmentProps) {
  const { t } = useTranslation();
  const { language } = usePreferences();
  const { title, customer } = appointment;
  const people = byName(appointment.people, language);
  const marked = marksOf(people);
  const times = partText(part, appointment, t);
  const words = marked.map((mark) => mark.text(people, language, t));
  const names = people.map(({ name }) => name);
  const where = [customer?.name, appointment.place].filter((text) => typeof text === 'string');
  const lines = [
    { key: 'names', texts: names },
    { key: 'where', texts: where },
  ].filter(({ texts }) => texts.length > 0);
  return (
    <li
      className="hours-item"
      data-size={size}
      data-narrow={narrow || undefined}
      data-part={part.kind}
      data-marked={marked.length > 0 || undefined}
      style={place && placeOf(place)}
      title={[times, title, ...words, namesText(names, language), where.join(' · ')]
        .filter(Boolean)
        .join('\n')}
    >
      <p className="hours-time">
        {narrow && part.kind === 'times' ? (
          <span className="hours-stacked">
            <span>{apart(timeOf(appointment.from))}</span>
            <span className="visually-hidden">–</span>
            <span>{apart(timeOf(appointment.to))}</span>
          </span>
        ) : (
          <span>{times}</span>
        )}
        <Marks marked={marked} />
      </p>
      {/* What's cut off is cut at its own end, so a Latin title keeps its start in Arabic too. */}
      <Link
        to={to}
        state={state}
        className="customers-link hours-link hours-cut"
        dir={directionOf(title)}
      >
        {title}
      </Link>
      {words.map((text) => (
        <p key={text} className="hours-cut hours-words">
          {text}
        </p>
      ))}
      {(forEveryone ? lines : lines.reverse()).map(({ key, texts }) => (
        <p key={key} className="hours-cut" dir={directionOf(texts[0] ?? '')}>
          {texts.map((text, index) => (
            <span key={index} className="projects-person">
              <bdi>{text}</bdi>
            </span>
          ))}
        </p>
      ))}
    </li>
  );
}

interface ColumnProps {
  workspace: string;
  day: IsoDate;
  hours: Hours;
  query: string;
  children: ReactNode;
}

/** The hours of a day. A mouse finds the empty half hours, and opens the form with one. */
function Column({ workspace, day, hours, query, children }: ColumnProps) {
  const navigate = useNavigate();
  const withMouse = useMedia('(hover: hover) and (pointer: fine)');
  const [slot, setSlot] = useState<string | undefined>();

  function slotUnder({ target, currentTarget, clientY }: MouseEvent): string | undefined {
    if ((target as Element).closest('li') !== null) return undefined;
    const { top, height } = currentTarget.getBoundingClientRect();
    return slotAt(hours, (clientY - top) / height);
  }
  const mouse = {
    onMouseMove: (event: MouseEvent) => setSlot(slotUnder(event)),
    onMouseLeave: () => setSlot(undefined),
    onClick: (event: MouseEvent) => {
      const time = slotUnder(event);
      if (time === undefined) return;
      void navigate(newAppointmentHref(workspace, day, time), {
        state: { list: query } satisfies AppointmentState,
      });
    },
  };
  const from = slot === undefined ? undefined : minutesInto(hours, slot);
  return (
    <div className="hours-column" {...(withMouse ? mouse : {})}>
      {slot !== undefined && from !== undefined && (
        <p className="hours-slot" aria-hidden="true" style={vars({ '--from': from })}>
          <Plus className="staff-tag-icon" />
          {apart(slot)}
        </p>
      )}
      {children}
    </div>
  );
}
