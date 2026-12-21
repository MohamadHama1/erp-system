// Labels come from the source, every time (SPEC-notifications §4). A notification stores IDs, and
// when the list is shown, the module that owns each kind of item turns them into labels and pages
// for the person looking, and says 'gone' for any they can no longer open: deleted, or out of
// reach after a role change. So a title never outlives the person's right to see it.
import type { NotificationItem, SubjectKind } from '../../../shared/notifications/types.ts';
import type { notifications, Role } from '../../db/schema/index.ts';
import type { CompanyScope } from '../identity/scope.ts';

/** The person looking at the list. */
export interface Viewer {
  readonly userId: string;
  readonly role: Role;
}

/** An item's label and its page in the workspace (`/settings/members`), or 'gone'. */
export type Resolved = { label: string; path: string } | 'gone';

/**
 * A module's resolver: for each ID, what `viewer` may see of it, checked with the same rules as
 * the item's own page. An ID missing from the map counts as 'gone'.
 */
export type Resolver = (
  scope: CompanyScope,
  viewer: Viewer,
  ids: readonly string[],
) => Promise<ReadonlyMap<string, Resolved>>;

export interface NotificationSources {
  /** One resolver per kind of item, from the module that owns it. */
  readonly resolvers: Readonly<Record<SubjectKind, Resolver>>;
  /**
   * The current names of the people among `userIds` who are members of the scope's company. Anyone
   * missing has been deleted, and shows as "A former member".
   */
  readonly names: (
    scope: CompanyScope,
    userIds: readonly string[],
  ) => Promise<ReadonlyMap<string, string>>;
}

type Row = typeof notifications.$inferSelect;

/** Turns stored rows into the list's lines for `viewer`, resolving each kind of item once. */
export async function resolveRows(
  scope: CompanyScope,
  viewer: Viewer,
  rows: readonly Row[],
  sources: NotificationSources,
): Promise<NotificationItem[]> {
  const idsByKind = new Map<string, Set<string>>();
  for (const row of rows) {
    const ids = idsByKind.get(row.subjectKind) ?? new Set<string>();
    ids.add(row.subjectId);
    idsByKind.set(row.subjectKind, ids);
  }
  const resolved = new Map<string, ReadonlyMap<string, Resolved>>();
  for (const [kind, ids] of idsByKind) {
    const resolver = sources.resolvers[kind as SubjectKind] as Resolver | undefined;
    // A kind no module resolves any more (a type removed since): nothing can be shown of it.
    resolved.set(
      kind,
      resolver === undefined ? new Map() : await resolver(scope, viewer, [...ids]),
    );
  }
  const actorIds = rows.flatMap((row) => (row.actorUserId === null ? [] : [row.actorUserId]));
  const names = await sources.names(scope, [...new Set(actorIds)]);

  return rows.map((row) => {
    const subject = resolved.get(row.subjectKind)?.get(row.subjectId) ?? 'gone';
    const base = {
      id: row.id,
      type: row.type as NotificationItem['type'],
      count: row.count,
      at: row.updatedAt.toISOString(),
      read: row.readAt !== null,
    };
    // An item they can't open shows nothing of it: no label, no params, no actor.
    if (subject === 'gone') return { ...base, params: {}, actor: null, subject };
    return {
      ...base,
      params: row.params,
      actor: row.actorUserId === null ? null : { name: names.get(row.actorUserId) ?? null },
      subject,
    };
  });
}
