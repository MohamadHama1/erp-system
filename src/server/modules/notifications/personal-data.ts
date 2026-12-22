// Notifications' part in exports and deletions (SPEC-privacy §4–§6, SPEC-notifications §5, T28).
// - A person's export holds the notifications they received; the company's, everyone's.
// - Deleting a person deletes the notifications they received, and anonymises the ones about
//   something they did: the actor becomes `formerMember`, which no account has, so the list shows
//   "A former member" and nothing leads back to them.
// - Nothing here is about a customer: notifications never hold a customer's data (SPEC-customers
//   §14).
import { and, eq, ne } from 'drizzle-orm';
import { notifications } from '../../db/schema/index.ts';
import type { Described, PersonalDataHandler } from '../privacy/types.ts';

/** The actor of a deleted person's notifications: the nil UUID, which randomUUID never makes. */
export const formerMember = '00000000-0000-0000-0000-000000000000';

const about = {
  en: 'In-app notifications: who received each, its type, what it was about, who caused it, how many it groups, and when it was created, updated and read.',
  sv: 'Aviseringar i appen: vem som fick var och en, typ, vad den gällde, vem som orsakade den, hur många den samlar, och när den skapades, uppdaterades och lästes.',
  de: 'Benachrichtigungen in der App: wer jede erhalten hat, ihr Typ, worum es ging, wer sie ausgelöst hat, wie viele sie bündelt, und wann sie erstellt, aktualisiert und gelesen wurde.',
  ar: 'الإشعارات داخل التطبيق: من تلقى كل إشعار ونوعه وما يخصه ومن تسبب فيه وكم إشعارًا يجمع، ومتى أُنشئ وحُدّث وقُرئ.',
} satisfies Described;

export const notificationsPersonalData: PersonalDataHandler = {
  module: 'notifications',
  tables: [notifications],
  noticeSections: ['notifications.bell'],

  async exportCompany({ scope }, out) {
    await write(out, await scope.select().from(notifications).orderBy(notifications.createdAt));
  },

  async exportPerson({ scope }, subject, out) {
    if (subject.kind !== 'member') return;
    const rows = await scope
      .select()
      .from(notifications)
      .where(eq(notifications.userId, subject.userId))
      .orderBy(notifications.createdAt);
    await write(out, rows);
  },

  async describeErasure({ scope }, subject) {
    if (subject.kind !== 'member') return [];
    const [received, caused] = await Promise.all([
      scope.count(notifications, eq(notifications.userId, subject.userId)),
      scope.count(notifications, causedBy(subject.userId)),
    ]);
    return [
      ...(received > 0
        ? [{ table: 'notifications', action: 'deleted', rows: received } as const]
        : []),
      ...(caused > 0
        ? [{ table: 'notifications', action: 'anonymised', rows: caused } as const]
        : []),
    ];
  },

  async erasePerson({ scope }, subject) {
    if (subject.kind !== 'member') return [];
    const [anonymised] = await scope
      .update(notifications)
      .set({ actorUserId: formerMember })
      .where(causedBy(subject.userId));
    const [deleted] = await scope
      .delete(notifications)
      .where(eq(notifications.userId, subject.userId));
    return [
      ...(deleted.affectedRows > 0
        ? [{ table: 'notifications', action: 'deleted', rows: deleted.affectedRows } as const]
        : []),
      ...(anonymised.affectedRows > 0
        ? [{ table: 'notifications', action: 'anonymised', rows: anonymised.affectedRows } as const]
        : []),
    ];
  },

  async eraseCompany({ scope }) {
    await scope.delete(notifications);
  },
};

/** Notifications to others about something the person did. */
function causedBy(userId: string) {
  return and(eq(notifications.actorUserId, userId), ne(notifications.userId, userId));
}

type Row = typeof notifications.$inferSelect;

function write(out: Parameters<PersonalDataHandler['exportCompany']>[1], rows: Row[]) {
  return out.csv(
    'notifications/notifications.csv',
    [
      'member_id',
      'type',
      'subject_kind',
      'subject_id',
      'actor_member_id',
      'count',
      'params',
      'created_at',
      'updated_at',
      'read_at',
    ],
    rows.map((row) => [
      row.userId,
      row.type,
      row.subjectKind,
      row.subjectId,
      row.actorUserId,
      row.count,
      JSON.stringify(row.params),
      row.createdAt,
      row.updatedAt,
      row.readAt,
    ]),
    about,
  );
}
