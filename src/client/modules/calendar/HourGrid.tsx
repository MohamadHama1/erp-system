// Days on a grid of hours (SPEC-calendar §7, T48): one, or a week with a column for each. What they're
// made of is in HourParts.tsx.
import { useTranslation } from 'react-i18next';
import type { IsoDate } from '../../../shared/jurisdiction/types.ts';
import { usePreferences } from '../../lib/PreferencesProvider.tsx';
import { dayText, shortDay } from './calendar-format.ts';
import type { AgendaDay, ViewKind } from './calendar-view.ts';
import { DayNotes } from './DayNotes.tsx';
import type { DayGrid, Hours } from './hour-grid.ts';
import { Column, Frame, nowOn, useGrids, WholeDay } from './HourParts.tsx';
import { newAppointmentHref } from './paths.ts';

interface HourGridProps {
  workspace: string;
  view: Exclude<ViewKind, 'staff'>;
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

export function HourGrid({ view, days, today, clock, ...rest }: HourGridProps) {
  const { hours, grids } = useGrids(days, { roomForAll: view === 'day' });
  return (
    <Frame
      view={view}
      hours={hours}
      grids={grids.map(({ grid }) => grid)}
      marked={days.flatMap(({ appointments }) =>
        appointments.flatMap(({ appointment }) => appointment.people),
      )}
    >
      {grids.map(({ column, grid }) => (
        <GridDay
          key={column.day}
          view={view}
          day={column}
          grid={grid}
          hours={hours}
          isToday={column.day === today}
          now={nowOn(column.day, today, clock, hours)}
          {...rest}
        />
      ))}
    </Frame>
  );
}

interface GridDayProps extends Omit<HourGridProps, 'days' | 'today' | 'clock'> {
  day: AgendaDay;
  grid: DayGrid;
  hours: Hours;
  isToday: boolean;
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
  const card = { workspace, forEveryone, query };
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
        <WholeDay grid={grid} card={card} />
      </div>
      <Column
        grid={grid}
        hours={hours}
        now={now}
        narrow={view === 'week'}
        card={card}
        more={{
          search: dayQuery(day.day),
          text: (more) => t('calendar.grid.more', { more, day: dayText(day.day, language) }),
        }}
        addAt={(time) => newAppointmentHref(workspace, day.day, time)}
      />
    </section>
  );
}
