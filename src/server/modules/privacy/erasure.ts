// Deleting a person or the whole company (SPEC-privacy §6, §7). Every handler runs inside one
// transaction, with the company's row locked: it all happens or none of it does. Files go after the
// commit. The routes check who may do it; the checks here repeat inside the lock what another Owner
// could have changed meanwhile. A person is a member or, from T32, a customer.
import { and, eq } from 'drizzle-orm';
import { memberships } from '../../db/schema/index.ts';
import type { CompanyScope } from '../identity/scope.ts';
import type { PersonalDataRegistry } from './registry.ts';
import type { ErasureTransaction, ExportContext, Outcome, Subject } from './types.ts';

/** What deleting the person would do now: every handler's outcomes, in deletion order. */
export async function previewErasure(
  registry: PersonalDataRegistry,
  ctx: ExportContext,
  subject: Subject,
): Promise<Outcome[]> {
  const outcomes: Outcome[] = [];
  for (const handler of registry.forErasure()) {
    outcomes.push(...(await handler.describeErasure(ctx, subject)));
  }
  return outcomes;
}

export type PersonErasure =
  | { readonly ok: true; readonly outcomes: Outcome[]; readonly leftovers: unknown[] }
  | { readonly ok: false; readonly reason: 'own' | 'not-owner' | 'gone' };

export async function erasePerson(
  registry: PersonalDataRegistry,
  transaction: ErasureTransaction,
  input: {
    companyId: string;
    actorUserId: string;
    subject: Subject;
    /** Whether the person is still in the company, asked inside the lock. */
    isThere: (scope: CompanyScope) => Promise<boolean>;
    now: Date;
  },
): Promise<PersonErasure> {
  const { subject } = input;
  // An Owner leaves by deleting the company, or by another Owner deleting them (§6).
  if (subject.kind === 'member' && input.actorUserId === subject.userId) {
    return { ok: false, reason: 'own' };
  }
  const { result, leftovers } = await transaction(input.companyId, input.now, async (ctx) => {
    const [actor] = await ctx.scope
      .select({ id: memberships.id })
      .from(memberships)
      .where(
        and(
          eq(memberships.userId, input.actorUserId),
          eq(memberships.role, 'owner'),
          eq(memberships.status, 'active'),
        ),
      );
    if (actor === undefined) return { ok: false, reason: 'not-owner' } as const;
    if (!(await input.isThere(ctx.scope))) return { ok: false, reason: 'gone' } as const;
    const outcomes: Outcome[] = [];
    for (const handler of registry.forErasure()) {
      outcomes.push(...(await handler.erasePerson(ctx, subject)));
    }
    return { ok: true, outcomes } as const;
  });
  return result.ok ? { ...result, leftovers } : result;
}

/** Deletes every row the company has, then its files. Returns what failed after the commit. */
export async function eraseCompany(
  registry: PersonalDataRegistry,
  transaction: ErasureTransaction,
  input: { companyId: string; now: Date },
): Promise<{ leftovers: unknown[] }> {
  const { leftovers } = await transaction(input.companyId, input.now, async (ctx) => {
    for (const handler of registry.forErasure()) await handler.eraseCompany(ctx);
  });
  return { leftovers };
}
