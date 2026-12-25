// A week as a list grouped by day, at every width (SPEC-calendar §7, T47). Each day is a section with
// its heading, its public holidays and who is absent, and a list of links in the order of time.
import { CalendarHeart, UserX } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import type { CalendarAppointment } from '../../../shared/calendar/appointment.ts';
import type { IsoDate } from '../../../shared/jurisdiction/types.ts';
import { apart } from '../../lib/apart.ts';
import { usePreferences } from '../../lib/PreferencesProvider.tsx';
import { awayText, dayText, timesText } from './calendar-format.ts';
import { CalendarTags } from './CalendarTags.tsx';
import { byName, type AgendaDay, type DayPart } from './calendar-view.ts';
import { appointmentHref, type AppointmentState } from './paths.ts';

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
            {holidays.map((name) => (
              <p key={name} className="agenda-note">
                <CalendarHeart className="staff-tag-icon" aria-hidden="true" />
                <span>
                  {t('calendar.week.holiday')}: <bdi lang={holidayLanguage}>{name}</bdi>
                </span>
              </p>
            ))}
            {away.length > 0 && (
              <p className="agenda-note">
                <UserX className="staff-tag-icon" aria-hidden="true" />
                <span>
                  {t('calendar.absentWho', {
                    names: awayText(byName(away, language), language, t),
                  })}
                </span>
              </p>
            )}
          </div>
          {appointments.length === 0 ? (
            <p className="agenda-none">{t('calendar.week.nothing')}</p>
          ) : (
            <ul className="agenda-list">
              {appointments.map(({ appointment, part }) => (
                <AgendaRow
                  key={appointment.id}
                  appointment={appointment}
                  part={part}
                  to={appointmentHref(workspace, appointment.id)}
                  state={{ list: query }}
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
  appointment: CalendarAppointment;
  part: DayPart;
  to: string;
  state: AppointmentState;
}

function AgendaRow({ appointment, part, to, state }: AgendaRowProps) {
  const { t } = useTranslation();
  const { language } = usePreferences();
  const { title, customer, place } = appointment;
  const people = byName(appointment.people, language);
  const isMarked = people.some(({ doubleBooked, absent }) => doubleBooked || absent);
  return (
    <li className="agenda-row">
      <p className="agenda-time">
        {part.kind === 'times' && timesText(appointment)}
        {part.kind === 'allDay' && t('calendar.when.allDay')}
        {(part.kind === 'from' || part.kind === 'until') &&
          t(`calendar.when.${part.kind}`, { time: apart(part.time) })}
      </p>
      <div className="agenda-what">
        <Link to={to} state={state} className="customers-link">
          <bdi>{title}</bdi>
        </Link>
        <p className="customers-sub">
          {people.map(({ id, name }) => (
            <span key={id} className="projects-person">
              <bdi>{name}</bdi>
            </span>
          ))}
        </p>
        {(customer !== null || place !== null) && (
          <p className="customers-sub agenda-where">
            {customer !== null && <bdi>{customer.name}</bdi>}
            {place !== null && <bdi>{place}</bdi>}
          </p>
        )}
        {isMarked && (
          <p className="agenda-marks">
            <CalendarTags people={people} />
          </p>
        )}
      </div>
    </li>
  );
}
