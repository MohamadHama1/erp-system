// Notes on a customer (SPEC-customers §6, T33), always through the company scope (TEN-1).
// - Every change first locks the customer and looks at their status, in the same transaction: an
//   archived one's notes can only be read, and a customer being deleted gets no new note.
// - What clashes with a deletion runs again, and then finds the customer gone.
// - Names are looked up after the transaction. That takes another database connection, and people
//   writing at once, each holding one and waiting for a second, would use up the pool.
// - A note belongs to the customer in the URL: its ID under another one is no note.
import { randomUUID } from 'node:crypto';
import { and, desc, eq, lt, or } from 'drizzle-orm';
import { cursorOf, parseCursor } from '../../../shared/cursor.ts';
import { notePageSize, type Note, type NotePage } from '../../../shared/customers/note.ts';
import { retryOnClash } from '../../db/batches.ts';
import { customerNotes, customers } from '../../db/schema/index.ts';
import type { CompanyScope } from '../identity/scope.ts';

type Row = typeof customerNotes.$inferSelect;

/** The current names of the company's members among `userIds`; anyone missing has been deleted. */
export type MemberNames = (
  scope: CompanyScope,
  userIds: readonly string[],
) => Promise<ReadonlyMap<string, string>>;

/** Who is asking, from their session. */
export interface NoteActor {
  userId: string;
  /** Whether they may delete anyone's note (`customers:manage`). */
  manages: boolean;
}

export type NoteProblem = 'not-found' | 'not-the-author' | 'archived';

/** Whether the customer is active, with their row locked until the transaction ends. */
async function customerStatus(scope: CompanyScope, id: string) {
  const [customer] = await scope
    .select({ archivedAt: customers.archivedAt })
    .from(customers)
    .where(eq(customers.id, id))
    .for('update');
  if (customer === undefined) return undefined;
  return customer.archivedAt === null ? 'active' : 'archived';
}

const noteOn = (customerId: string, noteId: string) =>
  and(eq(customerNotes.id, noteId), eq(customerNotes.customerId, customerId));

export function createNoteStore(names: MemberNames) {
  async function toNotes(scope: CompanyScope, viewer: string, rows: Row[]): Promise<Note[]> {
    const authors = new Set(rows.flatMap((row) => row.authorUserId ?? []));
    const nameOf = await names(scope, [...authors]);
    return rows.map((row) => ({
      id: row.id,
      body: row.body,
      author: (row.authorUserId === null ? undefined : nameOf.get(row.authorUserId)) ?? null,
      mine: row.authorUserId === viewer,
      createdAt: row.createdAt.toISOString(),
      editedAt: row.editedAt?.toISOString() ?? null,
    }));
  }

  /** What a change left behind, as its author sees it. */
  async function written(
    scope: CompanyScope,
    author: string,
    result: Row | NoteProblem,
  ): Promise<Note | NoteProblem> {
    if (typeof result === 'string') return result;
    const [note] = await toNotes(scope, author, [result]);
    if (note === undefined) throw new Error('no note');
    return note;
  }

  /** Runs `change` on a note its actor may change, while the customer is active. */
  function changing<T>(
    scope: CompanyScope,
    { customerId, noteId }: { customerId: string; noteId: string },
    allowed: (row: Row) => boolean,
    change: (tx: CompanyScope, row: Row) => Promise<T>,
  ): Promise<T | NoteProblem> {
    return retryOnClash(() =>
      scope.transaction(async (tx) => {
        const status = await customerStatus(tx, customerId);
        if (status === undefined) return 'not-found';
        const [row] = await tx.select().from(customerNotes).where(noteOn(customerId, noteId));
        if (row === undefined) return 'not-found';
        if (!allowed(row)) return 'not-the-author';
        if (status === 'archived') return 'archived';
        return change(tx, row);
      }),
    );
  }

  return {
    /** A page of the customer's notes, newest first, or undefined when there's no such customer. */
    async page(
      scope: CompanyScope,
      viewer: string,
      customerId: string,
      before: string | undefined,
    ): Promise<NotePage | undefined> {
      if ((await scope.count(customers, eq(customers.id, customerId))) === 0) return undefined;
      const start = before === undefined ? undefined : parseCursor(before);
      const rows = await scope
        .select()
        .from(customerNotes)
        .where(
          and(
            eq(customerNotes.customerId, customerId),
            start === undefined
              ? undefined
              : or(
                  lt(customerNotes.createdAt, start.at),
                  and(eq(customerNotes.createdAt, start.at), lt(customerNotes.id, start.id)),
                ),
          ),
        )
        .orderBy(desc(customerNotes.createdAt), desc(customerNotes.id))
        .limit(notePageSize + 1);
      const notes = await toNotes(scope, viewer, rows.slice(0, notePageSize));
      const last = notes.at(-1);
      const next =
        rows.length > notePageSize && last !== undefined
          ? cursorOf({ at: last.createdAt, id: last.id })
          : null;
      return { notes, next };
    },

    async add(
      scope: CompanyScope,
      actor: NoteActor,
      customerId: string,
      body: string,
      now: Date,
    ): Promise<Note | NoteProblem> {
      const added = await retryOnClash(() =>
        scope.transaction(async (tx): Promise<Row | NoteProblem> => {
          const status = await customerStatus(tx, customerId);
          if (status === undefined) return 'not-found';
          if (status === 'archived') return 'archived';
          const row = {
            id: randomUUID(),
            customerId,
            authorUserId: actor.userId,
            body,
            createdAt: now,
            editedAt: null,
          };
          await tx.insert(customerNotes).values(row);
          return { ...row, companyId: tx.companyId };
        }),
      );
      return written(scope, actor.userId, added);
    },

    /** The author's own words are theirs to change, and nobody else's (§6). */
    async edit(
      scope: CompanyScope,
      actor: NoteActor,
      note: { customerId: string; noteId: string },
      body: string,
      now: Date,
    ): Promise<Note | NoteProblem> {
      const changed = await changing(
        scope,
        note,
        (row) => row.authorUserId === actor.userId,
        async (tx, row): Promise<Row> => {
          // The same text again isn't a change, so it isn't marked as one.
          if (row.body === body) return row;
          const change = { body, editedAt: now };
          await tx.update(customerNotes).set(change).where(eq(customerNotes.id, row.id));
          return { ...row, ...change };
        },
      );
      return written(scope, actor.userId, changed);
    },

    remove(
      scope: CompanyScope,
      actor: NoteActor,
      note: { customerId: string; noteId: string },
    ): Promise<'removed' | NoteProblem> {
      return changing(
        scope,
        note,
        (row) => row.authorUserId === actor.userId || actor.manages,
        async (tx, row) => {
          await tx.delete(customerNotes).where(eq(customerNotes.id, row.id));
          return 'removed' as const;
        },
      );
    },
  };
}
