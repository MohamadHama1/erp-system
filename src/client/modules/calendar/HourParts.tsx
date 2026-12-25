// What the hour grids are made of (SPEC-calendar §7, T48 and T49): the frame with its hours, a column
// that appointments stand in, and an appointment. HourGrid.tsx has a day or the days of a week in
// them, StaffGrid.tsx one day of each person. Where things go comes from hour-grid.ts.
// - Being on a grid is only how it looks. For the keyboard and a screen reader each column is a
//   section with its heading and a list of links in the order of time.
// - What an appointment has no room for stays readable for a screen reader and in its tooltip, and its
//   page has everything. Its times always show, and so do the icons of what's in its way: the words
//   for those are under the grid as well.
// - With a mouse, an empty half hour opens the form with that time. For everyone else there's the
//   button above the calendar.
import { Plus } from 'lucide-react';
import { useState, type CSSProperties, type MouseEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router';
import type { CalendarAppointment, OnAppointment } from '../../../shared/calendar/appointment.ts';
import { dayOf, timeOf } from '../../../shared/calendar/period.ts';
import type { IsoDate } from '../../../shared/jurisdiction/types.ts';
import { apart, directionOf } from '../../lib/apart.ts';
import { usePreferences } from '../../lib/PreferencesProvider.tsx';
import { useMedia } from '../../lib/use-media.ts';
import { namesText, partText } from './calendar-format.ts';
import { byName, type AgendaDay, type DayPart, type ViewKind } from './calendar-view.ts';
import { marks, marksOf } from './CalendarTags.tsx';
import {
  awaySpan,
  gridOf,
  hoursOf,
  minutesInto,
  slotAt,
  type DayGrid,
  type GridItem,
  type Hours,
} from './hour-grid.ts';
import { appointmentHref, type AppointmentState } from './paths.ts';
import { seenFrom } from './staff-view.ts';

/** Custom properties, which React sets one by one, as the CSP asks for (no style attributes). */
const vars = (values: Record<`--${string}`, number>) => values as CSSProperties;

/** Each column with its place on the same hours. Side by side fit two, or three in a wide window. */
export function useGrids<T extends Pick<AgendaDay, 'day' | 'appointments'>>(
  columns: readonly T[],
  { roomForAll = false } = {},
): { hours: Hours; grids: { column: T; grid: DayGrid }[] } {
  const isWide = useMedia('(min-width: 1600px)');
  const hours = hoursOf(columns);
  const most = roomForAll ? Infinity : isWide ? 3 : 2;
  return { hours, grids: columns.map((column) => ({ column, grid: gridOf(column, hours, most) })) };
}

/** How far down the current time is on a day's column, if it's on it. */
export const nowOn = (day: IsoDate, today: IsoDate, clock: string, hours: Hours) =>
  day === today && dayOf(clock) === today ? minutesInto(hours, timeOf(clock)) : undefined;

interface FrameProps {
  view: ViewKind;
  hours: Hours;
  grids: readonly DayGrid[];
  /** Everyone whose marks are shown, for the key under the grid. */
  marked: readonly OnAppointment[];
  /** What names the grid, when it scrolls in its own box, so the keyboard can scroll it as well. */
  scrollsAs?: string;
  children: ReactNode;
}

export function Frame({ view, hours, grids, marked, scrollsAs, children }: FrameProps) {
  const { t } = useTranslation();
  const widest = Math.max(1, ...grids.flatMap(({ items }) => items.map(({ lanes }) => lanes)));
  const shown = marksOf(marked);
  const key = marks.filter((mark) => shown.includes(mark));
  return (
    <>
      <div
        className="card hours"
        data-view={view}
        style={vars({
          '--columns': grids.length,
          '--hours': hours.last - hours.first,
          '--widest': widest,
        })}
        {...(scrollsAs === undefined
          ? {}
          : { role: 'group', tabIndex: 0, 'aria-labelledby': scrollsAs })}
      >
        <div className="hours-scale" aria-hidden="true">
          {Array.from({ length: hours.last - hours.first }, (_, index) => (
            <span key={index} className="hours-label">
              {apart(`${String(hours.first + index).padStart(2, '0')}:00`)}
            </span>
          ))}
        </div>
        {children}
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

/** What every appointment in a column has in common. */
export interface CardContext {
  workspace: string;
  /** With everyone's appointments, who it is matters more than where. */
  forEveryone: boolean;
  /** Whose column it is, on a day of the staff. */
  personId?: string;
  /** The calendar's own query, for the way back. */
  query: string;
}

/** The appointments that take the whole day, above the hours. */
export function WholeDay({ grid, card }: { grid: DayGrid; card: CardContext }) {
  if (grid.allDay.length === 0) return null;
  return (
    <ul className="hours-whole">
      {grid.allDay.map((appointment) => (
        <Appointment
          key={appointment.id}
          appointment={appointment}
          part={{ kind: 'allDay' }}
          size="m"
          {...card}
        />
      ))}
    </ul>
  );
}

interface ColumnProps {
  grid: DayGrid;
  hours: Hours;
  /** How far down the current time is, in minutes, when it's on this column. */
  now: number | undefined;
  /** One column of several, where two at the same time have little room each. */
  narrow: boolean;
  away?: AgendaDay['away'][number]['part'] | undefined;
  card: CardContext;
  /** Where those are that there's no room for, and how that link is said. */
  more: { search: string; text: (count: string) => string };
  /** The form for a time on this column. Left out where the reader can't add anything. */
  addAt?: ((time: string) => string) | undefined;
}

/** The hours of a column. A mouse finds the empty half hours, and opens the form with one. */
export function Column({ grid, hours, now, narrow, away, card, more, addAt }: ColumnProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const withMouse = useMedia('(hover: hover) and (pointer: fine)');
  const [slot, setSlot] = useState<string | undefined>();

  function slotUnder({ target, currentTarget, clientY }: MouseEvent): string | undefined {
    if ((target as Element).closest('li') !== null) return undefined;
    const { top, height } = currentTarget.getBoundingClientRect();
    return slotAt(hours, (clientY - top) / height);
  }
  const mouse =
    withMouse && addAt !== undefined
      ? {
          'data-adds': true,
          onMouseMove: (event: MouseEvent) => setSlot(slotUnder(event)),
          onMouseLeave: () => setSlot(undefined),
          onClick: (event: MouseEvent) => {
            const time = slotUnder(event);
            if (time === undefined) return;
            void navigate(addAt(time), {
              state: { list: card.query } satisfies AppointmentState,
            });
          },
        }
      : {};
  const from = slot === undefined ? undefined : minutesInto(hours, slot);
  const absent = away && awaySpan(hours, away);
  return (
    <div className="hours-column" {...mouse}>
      {absent !== undefined && (
        <div
          className="hours-away"
          aria-hidden="true"
          style={vars({ '--from': absent.from, '--length': absent.length })}
        />
      )}
      {slot !== undefined && from !== undefined && (
        <p className="hours-slot" aria-hidden="true" style={vars({ '--from': from })}>
          <Plus className="staff-tag-icon" />
          {apart(slot)}
        </p>
      )}
      {grid.items.length === 0 && grid.allDay.length === 0 && (
        <p className="visually-hidden">{t('calendar.week.nothing')}</p>
      )}
      {grid.items.length > 0 && (
        <ul className="hours-list">
          {grid.items.map((item) =>
            item.kind === 'one' ? (
              <Appointment
                key={item.appointment.id}
                appointment={item.appointment}
                part={item.part}
                size={sizeOf(item)}
                narrow={narrow && item.lanes > 1}
                place={item}
                {...card}
              />
            ) : (
              <More
                key={`more-${item.from}`}
                appointments={item.appointments}
                place={item}
                personId={card.personId}
                {...more}
              />
            ),
          )}
        </ul>
      )}
      {now !== undefined && (
        <div className="hours-now" aria-hidden="true" style={vars({ '--from': now })} />
      )}
    </div>
  );
}

interface MoreProps {
  appointments: readonly CalendarAppointment[];
  place: GridItem;
  personId: string | undefined;
  search: string;
  text: (count: string) => string;
}

/** Those there's no room for: how many, and whether anything is in their way. */
function More({ appointments, place, personId, search, text }: MoreProps) {
  const { t } = useTranslation();
  const { language } = usePreferences();
  const count = new Intl.NumberFormat(language).format(appointments.length);
  const marked = marksOf(appointments.flatMap((one) => seenFrom(one, personId).marked));
  return (
    <li className="hours-item" data-marked={marked.length > 0 || undefined} style={placeOf(place)}>
      <Link className="customers-link hours-more" to={{ search }}>
        <span aria-hidden="true">{apart(`+${count}`)}</span>
        <Marks marked={marked} />
        <span className="visually-hidden">
          {[text(count), ...marked.map(({ key }) => t(`calendar.${key}`))].join(' · ')}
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

interface AppointmentProps extends CardContext {
  appointment: CalendarAppointment;
  part: DayPart;
  size: 's' | 'm' | 'l';
  /** In a lane of a narrow column, where its times stand under each other. */
  narrow?: boolean;
  /** Left out for one that takes the whole day, above the hours. */
  place?: GridItem;
}

function Appointment({
  workspace,
  forEveryone,
  personId,
  query,
  appointment,
  part,
  size,
  narrow = false,
  place,
}: AppointmentProps) {
  const { t } = useTranslation();
  const { language } = usePreferences();
  const { title, customer } = appointment;
  const { marked, named } = seenFrom(appointment, personId);
  const people = byName(marked, language);
  const inTheWay = marksOf(people);
  const times = partText(part, appointment, t);
  const words = inTheWay.map((mark) => mark.text(people, language, t));
  const names = byName(named, language).map(({ name }) => name);
  const others =
    personId === undefined || names.length === 0
      ? namesText(names, language)
      : t('calendar.staff.with', { names: namesText(names, language) });
  const where = [customer?.name, appointment.place].filter((text) => typeof text === 'string');
  const lines = [
    // In someone's own column it's a sentence in the reader's language, not just names.
    personId === undefined
      ? { key: 'names', texts: names, dir: directionOf(names[0] ?? '') }
      : { key: 'names', texts: names.length === 0 ? [] : [others], dir: undefined },
    { key: 'where', texts: where, dir: directionOf(where[0] ?? '') },
  ].filter(({ texts }) => texts.length > 0);
  return (
    <li
      className="hours-item"
      data-size={size}
      data-narrow={narrow || undefined}
      data-part={part.kind}
      data-marked={inTheWay.length > 0 || undefined}
      style={place && placeOf(place)}
      title={[times, title, ...words, others, where.join(' · ')].filter(Boolean).join('\n')}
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
        <Marks marked={inTheWay} />
      </p>
      {/* What's cut off is cut at its own end, so a Latin title keeps its start in Arabic too. */}
      <Link
        to={appointmentHref(workspace, appointment.id)}
        state={{ list: query } satisfies AppointmentState}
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
      {(forEveryone ? lines : lines.reverse()).map(({ key, texts, dir }) => (
        <p key={key} className="hours-cut" dir={dir}>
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
