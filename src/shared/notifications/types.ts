// The registered notification types (SPEC-notifications §3), shared by the server, which checks
// what other modules send, and the browser, which shows it. A module adds its own types here when
// it's built, each with:
// - `subject`: the kind of item it's about, whose module resolves it when the list is shown (§4)
// - `icon`: the list's icon, by name (the browser maps it to an icon)
// - `params`: a schema for what's stored with it, IDs and enums only, never free text (§12)
// Its text lives in the i18n files, at `notifications.types.<type>` (with a context per role, etc.,
// where a language needs it), with the params, the item's label and the actor's name filled in.
import { z } from 'zod';
import { pageCursor } from '../cursor.ts';

const role = z.enum(['owner', 'manager', 'employee']);
const nothing = z.object({}).strict();

export const notificationTypes = {
  /** Someone you invited joined, with the role they were invited with (identity, T26). */
  'member.joined': {
    subject: 'member',
    icon: 'user-plus',
    params: z.object({ role }).strict(),
  },
  /**
   * New leave from someone you approve for (staff, T35). It's the same for a request and for sick
   * leave, in its text and in what's stored, so nobody learns from the bell that someone is ill
   * (SPEC-staff §8). None of leave's types has its days or its type in the params.
   */
  'leave.sent': { subject: 'leave', icon: 'calendar', params: nothing },
  /** Your request was decided. */
  'leave.approved': { subject: 'leave', icon: 'calendar-check', params: nothing },
  'leave.rejected': { subject: 'leave', icon: 'calendar-x', params: nothing },
  /** Approved leave is off: yours, or that of someone you approve for. */
  'leave.cancelled': {
    subject: 'leave',
    icon: 'calendar-x',
    params: z.object({ whose: z.enum(['yours', 'theirs']) }).strict(),
  },
  /** You were given a task (tasks, T39). Its title is the item's label, never in the params. */
  'task.assigned': { subject: 'task', icon: 'square-check', params: nothing },
  /** Someone commented on a task you have or created (tasks, T41). Never what they wrote. */
  'task.commented': { subject: 'task', icon: 'message-square', params: nothing },
  /** An invoice wasn't paid in time (sales, T45). Its number is the item's label. */
  'invoice.overdue': { subject: 'invoice', icon: 'clock-alert', params: nothing },
  /** You were put on an appointment (calendar, T47). Its title is the item's label. */
  'appointment.added': { subject: 'appointment', icon: 'calendar', params: nothing },
  /** The time or the place of one you're on, or made, changed. */
  'appointment.changed': { subject: 'appointment', icon: 'calendar', params: nothing },
  /**
   * One you were on is off, or goes on without you. A deleted one has no title left to look up, so
   * this is about the day it was on (SPEC-calendar §9), and leads there.
   */
  'appointment.removed': {
    subject: 'day',
    icon: 'calendar-x',
    params: z.object({ how: z.enum(['deleted', 'taken_off']) }).strict(),
  },
  /**
   * Someone sent an expense you can approve (finance, T50). It's about the person, so that 20 receipts
   * make one line, and it leads to what they have waiting (SPEC-finance §10). Never an amount.
   */
  'expense.sent': { subject: 'sender', icon: 'receipt', params: nothing },
  /** Yours was rejected. Its supplier is the item's label. */
  'expense.rejected': { subject: 'expense', icon: 'circle-x', params: nothing },
} as const satisfies Record<
  string,
  { subject: string; icon: string; params: z.ZodType<Record<string, string | number>> }
>;

export type NotificationType = keyof typeof notificationTypes;
export type SubjectKind = (typeof notificationTypes)[NotificationType]['subject'];
export type NotificationIcon = (typeof notificationTypes)[NotificationType]['icon'];
export type NotificationParams<T extends NotificationType> = z.output<
  (typeof notificationTypes)[T]['params']
>;

/** Stored params are at most this many bytes of JSON (§5). */
export const maxParamsBytes = 1024;

/** The list's page size (§7). */
export const notificationPageSize = 20;

/** `?before=<cursor>` for the next page. */
export const notificationListQuery = z.object({ before: pageCursor.optional() }).strict();

/** One notification, by its ID, in the workspace from the URL. */
export const notificationParams = z
  .object({ workspace: z.string().min(3).max(40), id: z.uuid() })
  .strict();

/** `GET …/notifications/count`. */
export interface UnreadCount {
  unread: number;
}

/** One line of the list, resolved for the person looking at it (§4). */
export interface NotificationItem {
  id: string;
  type: NotificationType;
  params: Readonly<Record<string, string | number>>;
  /** How many times it was grouped (§3): "Anna and 9 others…" is 10. */
  count: number;
  /**
   * Who did it, by their current name: `null` for the system, and a name of `null` for a person
   * who has since been deleted ("A former member").
   */
  actor: { name: string | null } | null;
  /**
   * The item's current label and its page in the workspace (such as `/settings/members`), or
   * `'gone'` when the person can no longer open it. Then there's no label either.
   */
  subject: { label: string; path: string } | 'gone';
  /** When it last arrived or was grouped, as ISO 8601. */
  at: string;
  read: boolean;
}

/** `GET …/notifications`: the newest first. */
export interface NotificationPage {
  items: NotificationItem[];
  /** The cursor for the next page, or null when there's nothing older. */
  next: string | null;
}
