// A week as a list grouped by day, on a phone (SPEC-calendar §7, T47). Each day is a section with its
// heading, its public holidays and who is absent, and a list of links in the order of time.
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import type { CalendarAppointment } from '../../../shared/calendar/appointment.ts';
import type { IsoDate } from '../../../shared/jurisdiction/types.ts';
import { usePreferences } from '../../lib/PreferencesProvider.tsx';
import { dayText, namesText, partText } from './calendar-format.ts';
import { byName, type AgendaDay, type DayPart } from './calendar-view.ts';
import { CalendarTags } from './CalendarTags.tsx';
import { DayNotes } from './DayNotes.tsx';
import { appointmentHref, type AppointmentState } from './paths.ts';
import { seenFrom } from './staff-view.ts';

interface AgendaProps {
  workspace: string;
  days: readonly AgendaDay[];
  /** The day it is at the company. */
  today: IsoDate;
  /** The day that was asked for, which is brought into view. */
  wanted: IsoDate | undefined;
  /** The language the public holidays are named in. */
  holidayLanguage: string;
  /** The calendar's own query, for the way back. */
  query: string;
}

export function Agenda({ workspace, days, today, wanted, holidayLanguage, query }: AgendaProps) {
  const { t } = useTranslation();
  const { language } = usePreferences();
  const asked = useRef<HTMLElement>(null);
  const first = days[0]?.day;
  useEffect(() => {
    // The week's own first day is at the top already, below what the week can be changed with.
    if (wanted !== undefined && wanted !== first)
      asked.current?.scrollIntoView({ block: 'nearest' });
  }, [wanted, first]);

  return (
    <div className="card agenda">
      {days.map(({ day, holidays, away, appointments }) => (
        <section
          key={day}
          ref={day === wanted ? asked : undefined}
          className="agenda-day"
          aria-labelledby={`agenda-${day}`}
        >
          <div className="agenda-heading">
            <h3
              id={`agenda-${day}`}
              className="agenda-title"
              aria-current={day === today ? 'date' : undefined}
            >
              {dayText(day, language)}
              {day === today && (
                <span className="member-tag agenda-today">{t('calendar.week.today')}</span>
              )}
            </h3>
            <DayNotes day={{ holidays, away }} holidayLanguage={holidayLanguage} />
          </div>
          {appointments.length === 0 ? (
            <p className="agenda-none">{t('calendar.week.nothing')}</p>
          ) : (
            <ul className="agenda-list">
              {appointments.map(({ appointment, part }) => (
                <AgendaRow
                  key={appointment.id}
                  workspace={workspace}
                  query={query}
                  appointment={appointment}
                  part={part}
                />
              ))}
            </ul>
          )}
        </section>
      ))}
    </div>
  );
}

interface AgendaRowProps {
  workspace: string;
  /** The calendar's own query, for the way back. */
  query: string;
  appointment: CalendarAppointment;
  part: DayPart;
  /** Whose list it's in, on a day of the staff. */
  personId?: string;
}

export function AgendaRow({ workspace, query, appointment, part, personId }: AgendaRowProps) {
  const { t } = useTranslation();
  const { language } = usePreferences();
  const { title, customer, place } = appointment;
  const seen = seenFrom(appointment, personId);
  const [marked, named] = [byName(seen.marked, language), byName(seen.named, language)];
  return (
    <li className="agenda-row">
      <p className="agenda-time">{partText(part, appointment, t)}</p>
      <div className="agenda-what">
        <Link
          to={appointmentHref(workspace, appointment.id)}
          state={{ list: query } satisfies AppointmentState}
          className="customers-link"
        >
          <bdi>{title}</bdi>
        </Link>
        {personId === undefined ? (
          <p className="customers-sub">
            {named.map(({ id, name }) => (
              <span key={id} className="projects-person">
                <bdi>{name}</bdi>
              </span>
            ))}
          </p>
        ) : (
          named.length > 0 && (
            <p className="customers-sub">
              {t('calendar.staff.with', {
                names: namesText(
                  named.map(({ name }) => name),
                  language,
                ),
              })}
            </p>
          )
        )}
        {(customer !== null || place !== null) && (
          <p className="customers-sub agenda-where">
            {customer !== null && <bdi>{customer.name}</bdi>}
            {place !== null && <bdi>{place}</bdi>}
          </p>
        )}
        {marked.some(({ doubleBooked, absent }) => doubleBooked || absent) && (
          <p className="agenda-marks">
            <CalendarTags people={marked} />
          </p>
        )}
      </div>
    </li>
  );
}
