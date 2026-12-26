// What a notification says (SPEC-notifications §4, §8): each type's sentence in the person's
// language, filled with the label its module resolved and who did it where that matters, the
// relative time, and the badge. Labels and names are plain text, which React shows as text (INP-2).
// An item the person can no longer open says only that, whatever it was.
import type { TFunction } from 'i18next';
import type {
  NotificationItem,
  NotificationParams,
  NotificationType,
} from '../../../shared/notifications/types.ts';
import { formatDay } from '../../lib/dates.ts';

/** What a sentence is filled with: the item's label, who did it, and the type's own params. */
interface Line<T extends NotificationType> {
  label: string;
  actor: string;
  params: NotificationParams<T>;
  count: number;
  language: string;
}

/** Each type's sentence. A module adds its own when it adds a type. */
const sentences: { [T in NotificationType]: (line: Line<T>, t: TFunction) => string } = {
  'member.joined': ({ label, params }, t) =>
    t('notifications.types.member.joined', { context: params.role, name: label }),
  // Never what type of leave it is, nor that there is one to know about (SPEC-staff §8).
  'leave.sent': ({ label }, t) => t('notifications.types.leave.sent', { name: label }),
  'leave.approved': (_, t) => t('notifications.types.leave.approved'),
  'leave.rejected': (_, t) => t('notifications.types.leave.rejected'),
  'leave.cancelled': ({ label, params }, t) =>
    t('notifications.types.leave.cancelled', { context: params.whose, name: label }),
  'task.assigned': ({ label, actor }, t) =>
    t('notifications.types.task.assigned', { name: actor, title: label }),
  // Several in one line (§3): `count` is how many comments, not how many people, so it only says
  // that there are more, and who wrote last.
  'task.commented': ({ label, actor, count }, t) =>
    t('notifications.types.task.commented', {
      context: count > 1 ? 'more' : 'one',
      name: actor,
      title: label,
    }),
  'invoice.overdue': ({ label }, t) => t('notifications.types.invoice.overdue', { number: label }),
  'appointment.added': ({ label, actor }, t) =>
    t('notifications.types.appointment.added', { name: actor, title: label }),
  'appointment.changed': ({ label, actor }, t) =>
    t('notifications.types.appointment.changed', { name: actor, title: label }),
  // The appointment is gone, or none of theirs any more, so it's about its day (SPEC-calendar §9).
  // Several on one day make one line, and they can be of both kinds.
  'appointment.removed': ({ label, actor, params, count, language }, t) =>
    t('notifications.types.appointment.removed', {
      context: count > 1 ? 'more' : params.how,
      name: actor,
      day: formatDay(label, language),
    }),
  // One line for each sender, and their name is the label (SPEC-finance §10). Never an amount.
  'expense.sent': ({ label, count, language }, t) =>
    t('notifications.types.expense.sent', {
      context: count > 1 ? 'more' : 'one',
      name: label,
      total: new Intl.NumberFormat(language).format(count),
    }),
  'expense.rejected': ({ label, actor }, t) =>
    t('notifications.types.expense.rejected', { name: actor, supplier: label }),
};

const sentenceOf = <T extends NotificationType>(type: T, line: Line<T>, t: TFunction) =>
  sentences[type](line, t);

/** The line's text for the person looking. */
export function notificationText(item: NotificationItem, t: TFunction, language: string): string {
  if (item.subject === 'gone') return t('notifications.gone');
  // The server checked the params against the type's schema when they were stored (notify.ts).
  const line = {
    label: item.subject.label,
    actor: item.actor?.name ?? t('notifications.formerMember'),
    params: item.params,
    count: item.count,
    language,
  };
  return sentenceOf(item.type, line as Line<typeof item.type>, t);
}

/** The badge on the bell: nothing at 0, and "99+" past 99. */
export function badgeText(unread: number): string | null {
  if (unread <= 0) return null;
  return unread > 99 ? '99+' : String(unread);
}

const minute = 60_000;
const hour = 60 * minute;
const day = 24 * hour;

/** "now", "5 min ago", "3 hr ago", "yesterday", "12 days ago", in `language`. */
export function timeAgo(at: string, now: number, language: string): string {
  const format = new Intl.RelativeTimeFormat(language, { numeric: 'auto', style: 'short' });
  const ago = Math.max(0, now - Date.parse(at));
  if (ago < minute) return format.format(0, 'second');
  if (ago < hour) return format.format(-Math.floor(ago / minute), 'minute');
  if (ago < day) return format.format(-Math.floor(ago / hour), 'hour');
  return format.format(-Math.floor(ago / day), 'day');
}
