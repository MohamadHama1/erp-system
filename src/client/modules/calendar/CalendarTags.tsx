// What stands in the way of an appointment, on its line (SPEC-calendar §7): in words, with an icon,
// never by colour alone. With several people on it, it also says who.
import { CopyX, UserX } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { OnAppointment } from '../../../shared/calendar/appointment.ts';
import { usePreferences } from '../../lib/PreferencesProvider.tsx';
import { namesText } from './calendar-format.ts';

const marks = [
  { key: 'doubleBooked', who: 'doubleBookedWho', icon: CopyX },
  { key: 'absent', who: 'absentWho', icon: UserX },
] as const;

export function CalendarTags({ people }: { people: readonly OnAppointment[] }) {
  const { t } = useTranslation();
  const { language } = usePreferences();
  return marks.map(({ key, who, icon: Icon }) => {
    const names = people.filter((person) => person[key]).map(({ name }) => name);
    if (names.length === 0) return null;
    return (
      <span key={key} className="member-tag staff-tag" data-tone="warning">
        <Icon className="staff-tag-icon" aria-hidden="true" />
        {people.length === 1
          ? t(`calendar.${key}`)
          : t(`calendar.${who}`, { names: namesText(names, language) })}
      </span>
    );
  });
}
