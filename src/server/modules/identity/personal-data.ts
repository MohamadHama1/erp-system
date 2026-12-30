// Identity's personal data (SPEC-privacy §4–§7, T28): accounts, memberships, sessions, sign-in
// places, invitations, sign-ups and the security log. It lives in identity because most of these
// tables have no company_id (an account belongs to one company, T23a), so only identity reaches
// them, through the raw database client the lint rule keeps here.
// - Never exported: password hashes, TOTP keys, backup codes, token hashes and session tokens
//   (COMPLIANCE.md). Each file's columns are listed by name, so a new column stays out until it's
//   added on purpose.
// - Deleting a person deletes their account and everything tied to it, signs them out everywhere,
//   and anonymises the invitations they sent. The security log keeps its entries about them until
//   they're 90 days old (LOG-4, the exception in SPEC-privacy §15).
// - Deleting the company deletes every member's account, reserves its workspace address for 90 days,
//   and runs last, after the modules whose rows point at accounts and the company.
import { and, eq, gte, inArray, isNull, max, ne, or, sql, type SQL } from 'drizzle-orm';
import type { CountryCode } from '../../../shared/jurisdiction/types.ts';
import { retryOnClash } from '../../db/batches.ts';
import type { Database } from '../../db/client.ts';
import {
  accounts,
  companies,
  invitations,
  knownDevices,
  loginThrottles,
  memberships,
  ownerCountries,
  passwordResetTokens,
  retiredWorkspaces,
  securityEvents,
  sessions,
  signupRequests,
  twoFactors,
  users,
  verifications,
} from '../../db/schema/index.ts';
import {
  CompanyGoneError,
  type Described,
  type ErasureContext,
  type ErasureTransaction,
  type ExportContext,
  type ExportOut,
  type Outcome,
  type PersonalDataHandler,
} from '../privacy/types.ts';
import { invitationCompany } from './invitations.ts';
import { forCompany, type CompanyScope } from './scope.ts';
import { endSignInSteps } from './sign-in-steps.ts';
import { throttleKeyFor } from './throttle.ts';

type Transaction = Parameters<Parameters<Database['transaction']>[0]>[0];
type Reader = Pick<Database, 'select' | '$count'>;

const day = 24 * 60 * 60_000;
/** LOG-4: the security log keeps every entry unchanged for 90 days. */
export const securityLogDays = 90;
/** How long a deleted company's workspace address stays reserved (§7). */
export const workspaceReservedDays = 90;

const about = {
  members: {
    en: 'Everything in this folder in one file, nested: the workspace (in a company export), each member’s account and membership with their sessions and sign-in places, the invitations and the security log.',
    sv: 'Allt i den här mappen i en fil, ordnat: arbetsytan (i en export av hela företaget), varje medlems konto och medlemskap med sessioner och inloggningsplatser, inbjudningarna och säkerhetsloggen.',
    de: 'Alles aus diesem Ordner in einer Datei, verschachtelt: der Arbeitsbereich (im Export des ganzen Unternehmens), Konto und Mitgliedschaft jedes Mitglieds mit Sitzungen und Anmeldeorten, die Einladungen und das Sicherheitsprotokoll.',
    ar: 'كل ما في هذا المجلد في ملف واحد ومرتّب: مساحة العمل (في تصدير الشركة كاملة)، وحساب كل عضو وعضويته مع جلساته وأماكن تسجيل دخوله، والدعوات، وسجل الأمان.',
  },
  membersCsv: {
    en: 'One row per member: name, email, role, status, language, whether two-step sign-in is on, and when they joined.',
    sv: 'En rad per medlem: namn, e-post, roll, status, språk, om inloggning i två steg är på, och när medlemmen gick med.',
    de: 'Eine Zeile pro Mitglied: Name, E-Mail, Rolle, Status, Sprache, ob die Anmeldung in zwei Schritten aktiv ist, und wann es beigetreten ist.',
    ar: 'صف لكل عضو: الاسم والبريد الإلكتروني والدور والحالة واللغة، وهل تسجيل الدخول بخطوتين مفعّل، ومتى انضم.',
  },
  sessions: {
    en: 'Signed-in sessions: when each started, was last used and ends, its IP address and browser.',
    sv: 'Inloggade sessioner: när var och en började, senast användes och tar slut, dess IP-adress och webbläsare.',
    de: 'Angemeldete Sitzungen: wann jede begann, zuletzt genutzt wurde und endet, ihre IP-Adresse und ihr Browser.',
    ar: 'الجلسات المسجّل دخولها: متى بدأت كل جلسة ومتى استُخدمت آخر مرة ومتى تنتهي، وعنوان IP والمتصفح.',
  },
  places: {
    en: 'Where Owners sign in from: the devices and countries known for each, first and last seen. A device is known only by a hash of a random cookie.',
    sv: 'Varifrån ägare loggar in: kända enheter och länder för var och en, först och senast sedda. En enhet känns bara igen på ett hashvärde av en slumpmässig kaka.',
    de: 'Von wo Inhaber sich anmelden: die bekannten Geräte und Länder jedes Inhabers, zuerst und zuletzt gesehen. Ein Gerät ist nur am Hash eines zufälligen Cookies erkennbar.',
    ar: 'من أين يسجّل المالكون دخولهم: الأجهزة والدول المعروفة لكل منهم، وأول وآخر ظهور. يُعرف الجهاز فقط ببصمة ملف تعريف ارتباط عشوائي.',
  },
  invitations: {
    en: 'Invitations: the email, role, who sent it, and when it was sent, expires, was accepted or revoked.',
    sv: 'Inbjudningar: e-post, roll, vem som skickade den, och när den skickades, går ut, accepterades eller återkallades.',
    de: 'Einladungen: E-Mail, Rolle, wer sie gesendet hat, und wann sie gesendet wurde, abläuft, angenommen oder widerrufen wurde.',
    ar: 'الدعوات: البريد الإلكتروني والدور ومن أرسلها، ومتى أُرسلت وتنتهي وقُبلت أو أُلغيت.',
  },
  securityLog: {
    en: 'The security log of the last 90 days: each event, its outcome, who and whom it was about, the IP address and browser.',
    sv: 'Säkerhetsloggen för de senaste 90 dagarna: varje händelse, dess utfall, vem som gjorde den och vem den gällde, IP-adress och webbläsare.',
    de: 'Das Sicherheitsprotokoll der letzten 90 Tage: jedes Ereignis, sein Ergebnis, wer es ausgelöst hat und wen es betraf, IP-Adresse und Browser.',
    ar: 'سجل الأمان لآخر 90 يومًا: كل حدث ونتيجته، ومن قام به ومن يخصه، وعنوان IP والمتصفح.',
  },
} satisfies Record<string, Described>;

/** One table's outcome, left out when nothing of the person's is in it. */
function outcomes(rows: readonly [Outcome['table'], 'deleted' | 'anonymised', number][]) {
  return rows
    .filter(([, , count]) => count > 0)
    .map(([table, action, count]): Outcome => ({ table, action, rows: count }));
}

const isoDay = (at: Date) => at.toISOString().slice(0, 10);

/** A member, as export and deletion name them. */
export interface PrivacyMember {
  readonly userId: string;
  readonly name: string;
  readonly email: string;
}

export interface IdentityPersonalData {
  readonly handler: PersonalDataHandler;
  readonly erasureTransaction: ErasureTransaction;
  /** A member of the scope's company by their membership's ID; undefined in another company. */
  readonly memberById: (
    scope: CompanyScope,
    membershipId: string,
  ) => Promise<PrivacyMember | undefined>;
  /**
   * The company a working invitation link is for, with its scope, so the staff notice can be read
   * before joining (§8.2). Undefined for a link that doesn't work.
   */
  readonly invitationCompany: (
    token: string,
    now: Date,
  ) => Promise<{ scope: CompanyScope; company: InvitedCompany } | undefined>;
}

export interface InvitedCompany {
  readonly id: string;
  readonly name: string;
  readonly country: CountryCode;
}

export function identityPersonalData(options: {
  db: Database;
  /** The login throttle's key, to forget a deleted person's failed sign-ins. */
  throttleKey: Buffer;
}): IdentityPersonalData {
  const { db, throttleKey } = options;
  // The transaction each erasure context runs on. Only identity's own handler looks it up: other
  // modules get the company scope, and nothing else.
  const transactions = new WeakMap<ErasureContext, Transaction>();
  const txOf = (ctx: ErasureContext) => {
    const tx = transactions.get(ctx);
    if (tx === undefined) throw new Error('not an erasure that identity started');
    return tx;
  };

  /** The security log's entries about the person, in this company or before sign-in. */
  const aboutPerson = (companyId: string, userId: string): SQL | undefined =>
    and(
      or(eq(securityEvents.companyId, companyId), isNull(securityEvents.companyId)),
      or(eq(securityEvents.userId, userId), eq(securityEvents.targetUserId, userId)),
    );

  /**
   * The company's members with their accounts: `only` one, or all. The memberships come through the
   * company scope; the accounts by their IDs, since users have no company_id.
   */
  async function membersOf(on: Reader, scope: CompanyScope, only: string | undefined) {
    const rows = await scope
      .select()
      .from(memberships)
      .where(only === undefined ? undefined : eq(memberships.userId, only));
    if (rows.length === 0) return [];
    const people = await on
      .select()
      .from(users)
      .where(
        inArray(
          users.id,
          rows.map((row) => row.userId),
        ),
      );
    return rows.flatMap((membership) => {
      const user = people.find((person) => person.id === membership.userId);
      return user === undefined ? [] : [{ membership, user }];
    });
  }

  /** The person's account and membership in the scope's company; throws if they have none. */
  async function memberOf(on: Reader, scope: CompanyScope, userId: string) {
    const [member] = await membersOf(on, scope, userId);
    if (member === undefined) throw new Error('not a member of the company');
    return member;
  }

  async function writeExport(ctx: ExportContext, out: ExportOut, only: string | undefined) {
    const { scope, now, company } = ctx;
    const members =
      only === undefined
        ? await membersOf(db, scope, undefined)
        : [await memberOf(db, scope, only)];
    const ids = members.map((member) => member.user.id);
    const ofMembers = <T extends { userId: string }>(rows: T[], userId: string) =>
      rows.filter((row) => row.userId === userId);

    const memberSessions = await scope
      .select({
        userId: sessions.userId,
        startedAt: sessions.createdAt,
        lastSeenAt: sessions.lastSeenAt,
        expiresAt: sessions.expiresAt,
        ipAddress: sessions.ipAddress,
        browser: sessions.userAgent,
      })
      .from(sessions)
      .where(only === undefined ? undefined : eq(sessions.userId, only));
    const devices =
      ids.length === 0
        ? []
        : await db
            .select({
              userId: knownDevices.userId,
              firstSeenAt: knownDevices.createdAt,
              lastSeenAt: knownDevices.lastSeenAt,
            })
            .from(knownDevices)
            .where(inArray(knownDevices.userId, ids));
    const countries =
      ids.length === 0
        ? []
        : await db
            .select({
              userId: ownerCountries.userId,
              country: ownerCountries.country,
              firstSeenAt: ownerCountries.createdAt,
              lastSeenAt: ownerCountries.lastSeenAt,
            })
            .from(ownerCountries)
            .where(inArray(ownerCountries.userId, ids));
    const sentInvitations = await scope
      .select({
        email: invitations.email,
        role: invitations.role,
        invitedBy: invitations.invitedBy,
        language: invitations.language,
        sentAt: invitations.createdAt,
        expiresAt: invitations.expiresAt,
        acceptedAt: invitations.acceptedAt,
        revokedAt: invitations.revokedAt,
      })
      .from(invitations)
      .where(only === undefined ? undefined : eq(invitations.email, members[0]?.user.email ?? ''));
    const since = new Date(now.getTime() - securityLogDays * day);
    const log = await db
      .select({
        at: securityEvents.createdAt,
        event: securityEvents.event,
        outcome: securityEvents.outcome,
        userId: securityEvents.userId,
        targetUserId: securityEvents.targetUserId,
        ip: securityEvents.ip,
        browser: securityEvents.userAgent,
        details: securityEvents.details,
      })
      .from(securityEvents)
      .where(
        and(
          gte(securityEvents.createdAt, since),
          only === undefined
            ? eq(securityEvents.companyId, company.id)
            : aboutPerson(company.id, only),
        ),
      )
      .orderBy(securityEvents.createdAt);

    const nested = members.map(({ membership, user }) => ({
      id: user.id,
      name: user.name,
      email: user.email,
      emailVerified: user.emailVerified,
      language: user.emailLanguage,
      twoStepSignIn: user.twoFactorEnabled,
      accountCreatedAt: user.createdAt,
      accountUpdatedAt: user.updatedAt,
      membership: {
        role: membership.role,
        status: membership.status,
        joinedAt: membership.createdAt,
        disabledAt: membership.disabledAt,
      },
      sessions: ofMembers(memberSessions, user.id).map((row) => ({
        startedAt: row.startedAt,
        lastSeenAt: row.lastSeenAt,
        expiresAt: row.expiresAt,
        ipAddress: row.ipAddress,
        browser: row.browser,
      })),
      signInPlaces: {
        devices: ofMembers(devices, user.id).map((row) => ({
          firstSeenAt: row.firstSeenAt,
          lastSeenAt: row.lastSeenAt,
        })),
        countries: ofMembers(countries, user.id).map((row) => ({
          country: row.country,
          firstSeenAt: row.firstSeenAt,
          lastSeenAt: row.lastSeenAt,
        })),
      },
    }));
    await out.json(
      'identity/members.json',
      {
        ...(only === undefined
          ? {
              workspace: {
                address: company.workspace,
                name: company.name,
                country: company.country,
              },
            }
          : {}),
        members: nested,
        invitations: sentInvitations,
        securityLog: log,
      },
      about.members,
    );
    await out.csv(
      'identity/members.csv',
      [
        'member_id',
        'name',
        'email',
        'role',
        'status',
        'language',
        'two_step_sign_in',
        'joined_at',
        'disabled_at',
        'account_created_at',
      ],
      members.map(({ membership, user }) => [
        user.id,
        user.name,
        user.email,
        membership.role,
        membership.status,
        user.emailLanguage,
        user.twoFactorEnabled,
        membership.createdAt,
        membership.disabledAt,
        user.createdAt,
      ]),
      about.membersCsv,
    );
    await out.csv(
      'identity/sessions.csv',
      ['member_id', 'started_at', 'last_seen_at', 'expires_at', 'ip_address', 'browser'],
      memberSessions.map((row) => [
        row.userId,
        row.startedAt,
        row.lastSeenAt,
        row.expiresAt,
        row.ipAddress,
        row.browser,
      ]),
      about.sessions,
    );
    await out.csv(
      'identity/sign-in-places.csv',
      ['member_id', 'kind', 'country', 'first_seen_at', 'last_seen_at'],
      [
        ...devices.map((row) => [row.userId, 'device', null, row.firstSeenAt, row.lastSeenAt]),
        ...countries.map((row) => [
          row.userId,
          'country',
          row.country,
          row.firstSeenAt,
          row.lastSeenAt,
        ]),
      ],
      about.places,
    );
    await out.csv(
      'identity/invitations.csv',
      [
        'email',
        'role',
        'invited_by_member_id',
        'language',
        'sent_at',
        'expires_at',
        'accepted_at',
        'revoked_at',
      ],
      sentInvitations.map((row) => [
        row.email,
        row.role,
        row.invitedBy,
        row.language,
        row.sentAt,
        row.expiresAt,
        row.acceptedAt,
        row.revokedAt,
      ]),
      about.invitations,
    );
    await out.csv(
      'identity/security-log.csv',
      [
        'time',
        'event',
        'outcome',
        'member_id',
        'about_member_id',
        'ip_address',
        'browser',
        'details',
      ],
      log.map((row) => [
        row.at,
        row.event,
        row.outcome,
        row.userId,
        row.targetUserId,
        row.ip,
        row.browser,
        JSON.stringify(row.details),
      ]),
      about.securityLog,
    );
  }

  /** What deleting the person does to identity's tables, counted on `on`. */
  async function personOutcomes(
    on: Reader,
    scope: CompanyScope,
    user: { id: string; email: string },
  ): Promise<Outcome[]> {
    const [log] = await on
      .select({ rows: sql<number>`count(*)`, newest: max(securityEvents.createdAt) })
      .from(securityEvents)
      .where(aboutPerson(scope.companyId, user.id));
    const kept: Outcome[] =
      log === undefined || Number(log.rows) === 0 || log.newest === null
        ? []
        : [
            {
              table: 'security_events',
              action: 'kept',
              rows: Number(log.rows),
              until: isoDay(new Date(log.newest.getTime() + securityLogDays * day)),
              why: 'security-log',
            },
          ];
    return [
      ...outcomes([
        ['users', 'deleted', 1],
        ['accounts', 'deleted', await on.$count(accounts, eq(accounts.userId, user.id))],
        ['two_factors', 'deleted', await on.$count(twoFactors, eq(twoFactors.userId, user.id))],
        ['sessions', 'deleted', await scope.count(sessions, eq(sessions.userId, user.id))],
        ['memberships', 'deleted', await scope.count(memberships, eq(memberships.userId, user.id))],
        [
          'known_devices',
          'deleted',
          await on.$count(knownDevices, eq(knownDevices.userId, user.id)),
        ],
        [
          'owner_countries',
          'deleted',
          await on.$count(ownerCountries, eq(ownerCountries.userId, user.id)),
        ],
        [
          'password_reset_tokens',
          'deleted',
          await on.$count(passwordResetTokens, eq(passwordResetTokens.userId, user.id)),
        ],
        [
          'invitations',
          'deleted',
          await scope.count(invitations, eq(invitations.email, user.email)),
        ],
        [
          'signup_requests',
          'deleted',
          await on.$count(signupRequests, eq(signupRequests.email, user.email)),
        ],
        [
          'verifications',
          'deleted',
          await on.$count(verifications, eq(verifications.value, user.id)),
        ],
        [
          'invitations',
          'anonymised',
          await scope.count(
            invitations,
            and(eq(invitations.invitedBy, user.id), ne(invitations.email, user.email)),
          ),
        ],
      ]),
      ...kept,
    ];
  }

  const handler: PersonalDataHandler = {
    module: 'identity',
    noticeSections: ['identity.account', 'identity.security'],
    tables: [
      users,
      accounts,
      companies,
      memberships,
      invitations,
      signupRequests,
      passwordResetTokens,
      sessions,
      twoFactors,
      loginThrottles,
      verifications,
      knownDevices,
      ownerCountries,
      securityEvents,
    ],

    exportCompany: (ctx, out) => writeExport(ctx, out, undefined),
    // A customer has no account, so identity holds nothing about them.
    exportPerson: (ctx, subject, out) =>
      subject.kind === 'member' ? writeExport(ctx, out, subject.userId) : Promise.resolve(),

    async describeErasure(ctx, subject) {
      if (subject.kind !== 'member') return [];
      const member = await memberOf(db, ctx.scope, subject.userId);
      return personOutcomes(db, ctx.scope, member.user);
    },

    async erasePerson(ctx, subject) {
      if (subject.kind !== 'member') return [];
      const tx = txOf(ctx);
      const member = await memberOf(tx, ctx.scope, subject.userId);
      const { id, email } = member.user;
      // Counted before anything goes, on the same transaction, so the answer is what happened.
      const done = await personOutcomes(tx, ctx.scope, member.user);
      // Invitations they sent stay, and still work: they show as sent by a former member.
      await ctx.scope
        .update(invitations)
        .set({ invitedBy: null })
        .where(and(eq(invitations.invitedBy, id), ne(invitations.email, email)));
      await ctx.scope.delete(invitations).where(eq(invitations.email, email));
      // Signed out everywhere: every session goes with the account.
      await tx.delete(sessions).where(eq(sessions.userId, id));
      await tx.delete(twoFactors).where(eq(twoFactors.userId, id));
      await tx.delete(accounts).where(eq(accounts.userId, id));
      await tx.delete(knownDevices).where(eq(knownDevices.userId, id));
      await tx.delete(ownerCountries).where(eq(ownerCountries.userId, id));
      await tx.delete(passwordResetTokens).where(eq(passwordResetTokens.userId, id));
      ctx.afterCommit(() => endSignInSteps(db, [id]));
      await tx.delete(signupRequests).where(eq(signupRequests.email, email));
      await tx
        .delete(loginThrottles)
        .where(eq(loginThrottles.key, throttleKeyFor(throttleKey, email)));
      await ctx.scope.delete(memberships).where(eq(memberships.userId, id));
      // Their email is free for a new account from here on.
      await tx.delete(users).where(eq(users.id, id));
      return done;
    },

    async eraseCompany(ctx) {
      const tx = txOf(ctx);
      const people = (await membersOf(tx, ctx.scope, undefined)).map(({ user }) => user);
      const ids = people.map((person) => person.id);
      await ctx.scope.delete(sessions);
      await ctx.scope.delete(invitations);
      await ctx.scope.delete(memberships);
      if (ids.length > 0) {
        await tx.delete(sessions).where(inArray(sessions.userId, ids));
        await tx.delete(twoFactors).where(inArray(twoFactors.userId, ids));
        await tx.delete(accounts).where(inArray(accounts.userId, ids));
        await tx.delete(knownDevices).where(inArray(knownDevices.userId, ids));
        await tx.delete(ownerCountries).where(inArray(ownerCountries.userId, ids));
        await tx.delete(passwordResetTokens).where(inArray(passwordResetTokens.userId, ids));
        ctx.afterCommit(() => endSignInSteps(db, ids));
        await tx.delete(loginThrottles).where(
          inArray(
            loginThrottles.key,
            people.map((person) => throttleKeyFor(throttleKey, person.email)),
          ),
        );
        // Invitations other companies' Owners sent to these people stay theirs.
        await tx
          .update(invitations)
          .set({ invitedBy: null })
          .where(inArray(invitations.invitedBy, ids));
        await tx.delete(users).where(inArray(users.id, ids));
      }
      const [company] = await tx
        .select({ skeleton: companies.slugSkeleton, isDemo: companies.isDemo })
        .from(companies)
        .where(eq(companies.id, ctx.companyId));
      if (company === undefined) throw new Error('company not found');
      // Nobody can sign up with a demo company's address, so there's nothing to keep it back from.
      if (!company.isDemo) {
        const freeFrom = new Date(ctx.now.getTime() + workspaceReservedDays * day);
        await tx
          .insert(retiredWorkspaces)
          .values({ slugSkeleton: company.skeleton, freeFrom })
          .onDuplicateKeyUpdate({ set: { freeFrom } });
      }
      await tx.delete(companies).where(eq(companies.id, ctx.companyId));
    },
  };

  const erasureTransaction: ErasureTransaction = async (companyId, now, work) => {
    // The database refuses a transaction that meets a row changed since it began, such as when the
    // person signs in at that moment. Nothing has happened by then, so it runs again.
    const { result, tasks } = await retryOnClash(() =>
      db.transaction(async (tx) => {
        // The company's row, locked first: deletions and settings changes in one company take
        // turns, so two Owners can't delete each other at the same moment.
        const [row] = await tx
          .select({ id: companies.id })
          .from(companies)
          .where(eq(companies.id, companyId))
          .for('update');
        if (row === undefined) throw new CompanyGoneError();
        const afterCommit: (() => Promise<void>)[] = [];
        const ctx: ErasureContext = {
          scope: forCompany(tx, companyId),
          companyId,
          now,
          afterCommit(task) {
            afterCommit.push(task);
          },
        };
        transactions.set(ctx, tx);
        return { result: await work(ctx), tasks: afterCommit };
      }),
    );
    // Only after the commit: a deletion that rolled back leaves every file where it was.
    const leftovers: unknown[] = [];
    for (const task of tasks) {
      try {
        await task();
      } catch (error) {
        leftovers.push(error);
      }
    }
    return { result, leftovers };
  };

  async function memberById(scope: CompanyScope, membershipId: string) {
    const [membership] = await scope
      .select({ userId: memberships.userId })
      .from(memberships)
      .where(eq(memberships.id, membershipId));
    if (membership === undefined) return undefined;
    const [user] = await db
      .select({ userId: users.id, name: users.name, email: users.email })
      .from(users)
      .where(eq(users.id, membership.userId));
    return user;
  }

  async function companyOfInvitation(token: string, now: Date) {
    const company = await invitationCompany(db, token, now);
    return company && { scope: forCompany(db, company.id), company };
  }

  return { handler, erasureTransaction, memberById, invitationCompany: companyOfInvitation };
}
