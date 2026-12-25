// What stands in the way of an appointment, on its line (SPEC-calendar §7): in words, with an icon,
// never by colour alone. With several people on it, it also says who.
import type { TFunction } from 'i18next';
import { CopyX, UserX, type LucideIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { OnAppointment } from '../../../shared/calendar/appointment.ts';
import { usePreferences } from '../../lib/PreferencesProvider.tsx';
import { namesText } from './calendar-format.ts';

interface Mark {
  readonly key: 'doubleBooked' | 'absent';
  readonly icon: LucideIcon;
  readonly text: (people: readonly OnAppointment[], language: string, t: TFunction) => string;
}

const markOf = (key: Mark['key'], icon: LucideIcon): Mark => ({
  key,
  icon,
  text: (people, language, t) => {
    if (people.length === 1) return t(`calendar.${key}`);
    const names = people.filter((person) => person[key]).map(({ name }) => name);
    return t(`calendar.${key}Who`, { names: namesText(names, language) });
  },
});

export const marks: readonly Mark[] = [markOf('doubleBooked', CopyX), markOf('absent', UserX)];

/** What stands in the way of an appointment with these people on it. */
export const marksOf = (people: readonly OnAppointment[]): Mark[] =>
  marks.filter(({ key }) => people.some((person) => person[key]));

export function CalendarTags({ people }: { people: readonly OnAppointment[] }) {
  const { t } = useTranslation();
  const { language } = usePreferences();
  return marksOf(people).map(({ key, icon: Icon, text }) => (
    <span key={key} className="member-tag staff-tag" data-tone="warning">
      <Icon className="staff-tag-icon" aria-hidden="true" />
      {text(people, language, t)}
    </span>
  ));
}
