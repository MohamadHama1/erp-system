// What a day's heading says besides the day (SPEC-calendar §7, §8, T47): the public holidays, and who
// is absent, never why. In the narrow columns of a week, the holiday's name speaks for itself.
import { CalendarHeart, UserX } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { usePreferences } from '../../lib/PreferencesProvider.tsx';
import { awayText } from './calendar-format.ts';
import { byName, type AgendaDay } from './calendar-view.ts';

interface DayNotesProps {
  day: Pick<AgendaDay, 'holidays' | 'away'>;
  /** The language the public holidays are named in. */
  holidayLanguage: string;
  narrow?: boolean;
}

export function DayNotes({ day, holidayLanguage, narrow = false }: DayNotesProps) {
  const { t } = useTranslation();
  const { language } = usePreferences();
  return (
    <>
      {day.holidays.map((name) => (
        <p key={name} className="agenda-note">
          <CalendarHeart className="staff-tag-icon" aria-hidden="true" />
          <span>
            <span className={narrow ? 'visually-hidden' : undefined}>
              {t('calendar.week.holiday')}:{' '}
            </span>
            <bdi lang={holidayLanguage}>{name}</bdi>
          </span>
        </p>
      ))}
      {day.away.length > 0 && (
        <p className="agenda-note">
          <UserX className="staff-tag-icon" aria-hidden="true" />
          <span>
            {t('calendar.absentWho', { names: awayText(byName(day.away, language), language, t) })}
          </span>
        </p>
      )}
    </>
  );
}
