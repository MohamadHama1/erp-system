// One day of everyone (SPEC-calendar §7 and §8, T49): a column per person on a grid of hours, or on a
// phone a list grouped by person. Whoever is absent has that part of their column shaded, and it's
// said under their name, never why.
// - An appointment is in the column of each person on it. A column marks its own person only, and
//   names who is there with them.
// - With many people the grid scrolls in its own box, where the names and the hours stay in sight.
import { CircleOff, UserX } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { CalendarPeople, CalendarPerson } from '../../../shared/calendar/appointment.ts';
import type { IsoDate } from '../../../shared/jurisdiction/types.ts';
import { asWritten, directionOf } from '../../lib/apart.ts';
import { usePreferences } from '../../lib/PreferencesProvider.tsx';
import { useMedia } from '../../lib/use-media.ts';
import { AgendaRow } from './Agenda.tsx';
import type { AgendaDay } from './calendar-view.ts';
import { DayNotes } from './DayNotes.tsx';
import type { DayGrid, Hours } from './hour-grid.ts';
import { Column, Frame, nowOn, useGrids, WholeDay } from './HourParts.tsx';
import { newAppointmentHref } from './paths.ts';
import { seenFrom, staffOf, type StaffColumn } from './staff-view.ts';

interface StaffViewProps {
  workspace: string;
  day: AgendaDay;
  people: CalendarPeople;
  /** Whether the reader makes appointments for others, or for themselves alone (§4). */
  booksOthers: boolean;
  /** The day it is at the company, and what its clock shows. */
  today: IsoDate;
  clock: string;
  /** The language the public holidays are named in. */
  holidayLanguage: string;
  /** The calendar's own query, for the way back. */
  query: string;
  /** The query for this day of one person, where there's room for all of it. */
  personQuery: (personId: string) => string;
  /** The heading that says which day it is. */
  headingId: string;
}

export function StaffView({ day, people, today, holidayLanguage, ...rest }: StaffViewProps) {
  const { t } = useTranslation();
  const { language } = usePreferences();
  const isPhone = useMedia('(max-width: 767px)');
  const columns = staffOf(day, people.people, language);
  const isToday = day.day === today;
  return (
    <>
      {(isToday || day.holidays.length > 0) && (
        <div className="staff-day">
          {isToday && <span className="member-tag agenda-today">{t('calendar.week.today')}</span>}
          <DayNotes day={{ holidays: day.holidays, away: [] }} holidayLanguage={holidayLanguage} />
        </div>
      )}
      {isPhone ? (
        <StaffList workspace={rest.workspace} columns={columns} query={rest.query} />
      ) : (
        <StaffGrid columns={columns} you={people.you} today={today} {...rest} />
      )}
    </>
  );
}

/** Under someone's name: that they're absent, and when, or that their account was switched off. */
function PersonNote({ person, away }: Pick<StaffColumn, 'person' | 'away'>) {
  const { t } = useTranslation();
  if (person.active && away === undefined) return null;
  const Icon = person.active ? UserX : CircleOff;
  return (
    <p className="agenda-note">
      <Icon className="staff-tag-icon" aria-hidden="true" />
      <span>
        {!person.active
          ? t('identity.members.switchedOffTag')
          : away === 'day' || away === undefined
            ? t('calendar.absent')
            : t(`calendar.staff.away.${away}`)}
      </span>
    </p>
  );
}

interface StaffListProps {
  workspace: string;
  columns: readonly StaffColumn[];
  query: string;
}

function StaffList({ workspace, columns, query }: StaffListProps) {
  const { t } = useTranslation();
  return (
    <div className="card agenda">
      {columns.map(({ person, away, appointments }) => (
        <section key={person.id} className="agenda-day" aria-labelledby={`agenda-${person.id}`}>
          <div className="agenda-heading">
            <h3 id={`agenda-${person.id}`} className="agenda-title">
              <span>
                <bdi>{person.name}</bdi>
              </span>
            </h3>
            <PersonNote person={person} away={away} />
          </div>
          {appointments.length === 0 ? (
            <p className="agenda-none">{t('calendar.week.nothing')}</p>
          ) : (
            <ul className="agenda-list">
              {appointments.map((one) => (
                <AgendaRow
                  key={one.appointment.id}
                  workspace={workspace}
                  query={query}
                  personId={person.id}
                  {...one}
                />
              ))}
            </ul>
          )}
        </section>
      ))}
    </div>
  );
}

interface StaffGridProps extends Omit<StaffViewProps, 'day' | 'people' | 'holidayLanguage'> {
  columns: readonly StaffColumn[];
  you: string;
}

function StaffGrid({ columns, today, clock, headingId, ...rest }: StaffGridProps) {
  const { hours, grids } = useGrids(columns);
  return (
    <Frame
      view="staff"
      hours={hours}
      grids={grids.map(({ grid }) => grid)}
      marked={columns.flatMap(({ person, appointments }) =>
        appointments.flatMap(({ appointment }) => seenFrom(appointment, person.id).marked),
      )}
      scrollsAs={headingId}
    >
      <div className="hours-corner" aria-hidden="true" />
      {grids.map(({ column, grid }) => (
        <PersonColumn
          key={column.person.id}
          column={column}
          grid={grid}
          hours={hours}
          now={nowOn(column.day, today, clock, hours)}
          {...rest}
        />
      ))}
    </Frame>
  );
}

interface PersonColumnProps extends Pick<
  StaffGridProps,
  'workspace' | 'booksOthers' | 'query' | 'personQuery' | 'you'
> {
  column: StaffColumn;
  grid: DayGrid;
  hours: Hours;
  now: number | undefined;
}

function PersonColumn({
  workspace,
  booksOthers,
  you,
  query,
  personQuery,
  column: { person, day, away },
  grid,
  hours,
  now,
}: PersonColumnProps) {
  const { t } = useTranslation();
  const id = `hours-${person.id}`;
  const card = { workspace, forEveryone: false, personId: person.id, query };
  const canAdd = ({ id: personId, active }: CalendarPerson) =>
    active && (booksOthers || personId === you);
  return (
    <section className="hours-day" aria-labelledby={id}>
      <div className="hours-title">
        <h3 id={id} className="hours-cut" dir={directionOf(person.name)} title={person.name}>
          {person.name}
        </h3>
        <PersonNote person={person} away={away} />
      </div>
      <div className="hours-notes">
        <WholeDay grid={grid} card={card} />
      </div>
      <Column
        grid={grid}
        hours={hours}
        now={now}
        narrow
        away={away}
        card={card}
        more={{
          search: personQuery(person.id),
          text: (more) => t('calendar.staff.more', { more, name: asWritten(person.name) }),
        }}
        addAt={
          canAdd(person) ? (time) => newAppointmentHref(workspace, day, time, person.id) : undefined
        }
      />
    </section>
  );
}
