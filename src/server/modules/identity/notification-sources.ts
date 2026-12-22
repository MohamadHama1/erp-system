// What identity gives the notification list (SPEC-notifications §4, T26): current names for the
// people who acted, and the resolver for members, the items of its "joined" notification. A member
// opens on the members page, so only those who may manage members (the Owner) see one. For anyone
// else, or once the membership is gone, the line is "no longer available", with no name in it.
import { inArray } from 'drizzle-orm';
import { can } from '../../../shared/identity/permissions.ts';
import type { Database } from '../../db/client.ts';
import { memberships } from '../../db/schema/index.ts';
import type { NotificationSources, Resolved, Resolver } from '../notifications/resolve.ts';
import { namesInCompany } from './members.ts';

/** The members page, in the workspace. The browser's `membersHref` gives the same page. */
export const membersPagePath = '/settings/members';

/** Everyone's names, and the resolver for identity's own items. Other modules bring theirs. */
export interface IdentityNotificationSources extends Pick<NotificationSources, 'names'> {
  readonly resolvers: Pick<NotificationSources['resolvers'], 'member'>;
}

export function identityNotificationSources(db: Database): IdentityNotificationSources {
  const resolveMembers: Resolver = async (scope, viewer, ids) => {
    const resolved = new Map<string, Resolved>();
    if (!can(viewer.role, 'members:manage') || ids.length === 0) return resolved;
    const rows = await scope
      .select({ id: memberships.id, userId: memberships.userId })
      .from(memberships)
      .where(inArray(memberships.id, [...ids]));
    const names = await namesInCompany(
      scope,
      db,
      rows.map((row) => row.userId),
    );
    for (const row of rows) {
      const name = names.get(row.userId);
      if (name !== undefined) resolved.set(row.id, { label: name, path: membersPagePath });
    }
    return resolved;
  };

  return {
    resolvers: { member: resolveMembers },
    names: (scope, userIds) => namesInCompany(scope, db, userIds),
  };
}
