// Whom an appointment is in the way for, and with what (SPEC-calendar §6): on the form before it's
// saved anyway, and on the appointment's own page, where each other appointment is a link to it.
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import type { Conflict, Conflicts } from '../../../shared/calendar/appointment.ts';
import type { ClockPeriod } from '../../../shared/calendar/period.ts';
import { usePreferences } from '../../lib/PreferencesProvider.tsx';
import { conflictText } from './calendar-format.ts';

interface ClashesProps {
  conflicts: Conflicts;
  /** When the appointment itself is. */
  period: ClockPeriod;
  /** Where another appointment's page is. Left out on the form, which a link would leave. */
  hrefOf?: (id: string) => string;
}

/** One person's after another's, and each in the order of time. */
const byPerson = (items: readonly Conflict[], language: string): Conflict[] => {
  const { compare } = new Intl.Collator(language);
  return [...items].sort((a, b) => compare(a.person.name, b.person.name));
};

const keyOf = (conflict: Conflict) =>
  conflict.kind === 'appointment'
    ? `${conflict.person.id} ${conflict.appointment.id}`
    : `${conflict.person.id} ${conflict.firstDay}`;

export function Clashes({ conflicts: { items, more }, period, hrefOf }: ClashesProps) {
  const { t } = useTranslation();
  const { language } = usePreferences();
  return (
    <ul className="calendar-clashes">
      {byPerson(items, language).map((conflict) => {
        const text = conflictText(conflict, period, language, t);
        return (
          <li key={keyOf(conflict)}>
            {conflict.kind === 'appointment' && hrefOf !== undefined ? (
              <Link className="customer-link" to={hrefOf(conflict.appointment.id)}>
                {text}
              </Link>
            ) : (
              text
            )}
          </li>
        );
      })}
      {more > 0 && (
        <li>
          {t('calendar.clashes.more', { more: new Intl.NumberFormat(language).format(more) })}
        </li>
      )}
    </ul>
  );
}
