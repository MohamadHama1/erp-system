// The tasks module's part in exports and deletions (SPEC-tasks §9, SPEC-privacy §4 to §7): projects
// and who is on them (T38). Tasks come with T39 and their comments with T41.
// - A customer's export has the projects linked to them, and nothing about the staff. A person's has
//   the projects they're on or created, by name, status and dates: the description can be about
//   someone else.
// - Deleting a customer keeps their projects, without the link. What the text says about them the
//   app can't know, so the deletion page lists the projects for the Owner to clean first.
// - Deleting a person takes them off every project. The ones they created say "A former member".
import { and, asc, eq, isNotNull, or } from 'drizzle-orm';
import { maxLinkedProjects, type LinkedProjects } from '../../../shared/privacy/api.ts';
import { projectMembers, projects } from '../../db/schema/index.ts';
import type { CompanyScope } from '../identity/scope.ts';
import type { Described, Outcome, PersonalDataHandler, Subject } from '../privacy/types.ts';

const about = {
  all: {
    en: 'Every project, archived ones too: name, description, the customer it’s for, status, and who created it and when. People are named by the member_id in identity/members.csv.',
    sv: 'Alla projekt, även arkiverade: namn, beskrivning, vilken kund det gäller, status, och vem som skapade det och när. Personer anges med member_id från identity/members.csv.',
    de: 'Alle Projekte, auch archivierte: Name, Beschreibung, für welchen Kunden, Status, und wer es wann angelegt hat. Personen sind mit der member_id aus identity/members.csv angegeben.',
    ar: 'كل المشاريع بما فيها المؤرشفة: الاسم والوصف والعميل الذي يخصه المشروع والحالة ومن أنشأه ومتى. يُشار إلى الأشخاص بالمعرّف member_id الموجود في identity/members.csv.',
  },
  members: {
    en: 'Who is on which project, one row for each person on each project.',
    sv: 'Vem som är med i vilket projekt, en rad per person och projekt.',
    de: 'Wer in welchem Projekt ist, eine Zeile pro Person und Projekt.',
    ar: 'من يشارك في أي مشروع، صف لكل شخص في كل مشروع.',
  },
  customer: {
    en: 'The projects linked to the customer: name, description, status, and when each was created and last changed.',
    sv: 'Projekten som är kopplade till kunden: namn, beskrivning, status, och när vart och ett skapades och senast ändrades.',
    de: 'Die mit dem Kunden verknüpften Projekte: Name, Beschreibung, Status, und wann jedes angelegt und zuletzt geändert wurde.',
    ar: 'المشاريع المرتبطة بالعميل: الاسم والوصف والحالة ومتى أُنشئ كل منها وآخر تعديل له.',
  },
  person: {
    en: 'The projects they’re on (member) or created (created): name, status, and when each was created and last changed. The descriptions aren’t here: they can be about someone else.',
    sv: 'Projekten personen är med i (member) eller har skapat (created): namn, status, och när vart och ett skapades och senast ändrades. Beskrivningarna finns inte här: de kan handla om någon annan.',
    de: 'Die Projekte, in denen die Person ist (member) oder die sie angelegt hat (created): Name, Status, und wann jedes angelegt und zuletzt geändert wurde. Die Beschreibungen stehen nicht hier: Sie können andere betreffen.',
    ar: 'المشاريع التي يشارك فيها الشخص (member) أو أنشأها (created): الاسم والحالة ومتى أُنشئ كل منها وآخر تعديل له. الأوصاف غير موجودة هنا لأنها قد تخص شخصًا آخر.',
  },
} satisfies Record<string, Described>;

const forCustomer = (customerId: string) => eq(projects.customerId, customerId);
const createdBy = (userId: string) => eq(projects.createdBy, userId);
const membershipOf = (userId: string) => eq(projectMembers.userId, userId);

const oldestFirst = [asc(projects.createdAt), asc(projects.id)] as const;

async function outcomesFor(scope: CompanyScope, subject: Subject): Promise<Outcome[]> {
  const outcomes: Outcome[] = [];
  if (subject.kind === 'customer') {
    const rows = await scope.count(projects, forCustomer(subject.customerId));
    outcomes.push({ table: 'projects', action: 'anonymised', rows });
  } else {
    const [memberOf, created] = await Promise.all([
      scope.count(projectMembers, membershipOf(subject.userId)),
      scope.count(projects, createdBy(subject.userId)),
    ]);
    outcomes.push(
      { table: 'projects', action: 'anonymised', rows: created },
      { table: 'project_members', action: 'deleted', rows: memberOf },
    );
  }
  return outcomes.filter((outcome) => outcome.rows > 0);
}

/** The projects linked to a customer, for the page that deletes them (SPEC-tasks §9). */
export async function projectsLinkedTo(
  scope: CompanyScope,
  customerId: string,
): Promise<LinkedProjects> {
  const [items, total] = await Promise.all([
    scope
      .select({ id: projects.id, name: projects.name })
      .from(projects)
      .where(forCustomer(customerId))
      .orderBy(asc(projects.name), asc(projects.id))
      .limit(maxLinkedProjects),
    scope.count(projects, forCustomer(customerId)),
  ]);
  return { items, total };
}

export const tasksPersonalData: PersonalDataHandler = {
  module: 'tasks',
  tables: [projects, projectMembers],
  noticeSections: ['tasks.work'],

  async exportCompany({ scope }, out) {
    const rows = await scope
      .select()
      .from(projects)
      .orderBy(...oldestFirst);
    const members = await scope
      .select({ projectId: projectMembers.projectId, memberId: projectMembers.userId })
      .from(projectMembers)
      .orderBy(asc(projectMembers.projectId), asc(projectMembers.userId));
    const on = new Map<string, string[]>(rows.map(({ id }) => [id, []]));
    for (const { projectId, memberId } of members) on.get(projectId)?.push(memberId);
    await out.json(
      'tasks/projects.json',
      {
        projects: rows.map((row) => ({
          id: row.id,
          name: row.name,
          description: row.description,
          customerId: row.customerId,
          status: row.status,
          memberIds: on.get(row.id),
          createdByMemberId: row.createdBy,
          createdAt: row.createdAt,
          updatedAt: row.updatedAt,
        })),
      },
      about.all,
    );
    await out.csv(
      'tasks/projects.csv',
      [
        'id',
        'name',
        'description',
        'customer_id',
        'status',
        'created_by_member_id',
        'created_at',
        'updated_at',
      ],
      rows.map((row) => [
        row.id,
        row.name,
        row.description,
        row.customerId,
        row.status,
        row.createdBy,
        row.createdAt,
        row.updatedAt,
      ]),
      about.all,
    );
    await out.csv(
      'tasks/project-members.csv',
      ['project_id', 'member_id'],
      members.map((member) => [member.projectId, member.memberId]),
      about.members,
    );
  },

  async exportPerson({ scope }, subject, out) {
    // The columns by name in both, so nothing about anyone else can slip in.
    const columns = {
      name: projects.name,
      status: projects.status,
      createdAt: projects.createdAt,
      updatedAt: projects.updatedAt,
    };
    if (subject.kind === 'customer') {
      const linked = await scope
        .select({ ...columns, description: projects.description })
        .from(projects)
        .where(forCustomer(subject.customerId))
        .orderBy(...oldestFirst);
      await out.json('tasks/projects.json', { projects: linked }, about.customer);
      return;
    }
    const theirs = await scope
      .select({ ...columns, createdBy: projects.createdBy, membership: projectMembers.id })
      .from(projects)
      .leftJoin(
        projectMembers,
        and(eq(projectMembers.projectId, projects.id), membershipOf(subject.userId)),
      )
      .where(or(createdBy(subject.userId), isNotNull(projectMembers.id)))
      .orderBy(...oldestFirst);
    await out.json(
      'tasks/projects.json',
      {
        projects: theirs.map(({ createdBy: creator, membership, ...project }) => ({
          ...project,
          member: membership !== null,
          created: creator === subject.userId,
        })),
      },
      about.person,
    );
  },

  describeErasure: ({ scope }, subject) => outcomesFor(scope, subject),

  async erasePerson({ scope }, subject) {
    // Counted before anything goes, on the same transaction, so the answer is what happened.
    const done = await outcomesFor(scope, subject);
    if (subject.kind === 'customer') {
      await scope.update(projects).set({ customerId: null }).where(forCustomer(subject.customerId));
    } else {
      await scope.delete(projectMembers).where(membershipOf(subject.userId));
      await scope.update(projects).set({ createdBy: null }).where(createdBy(subject.userId));
    }
    return done;
  },

  async eraseCompany({ scope }) {
    await scope.delete(projectMembers);
    await scope.delete(projects);
  },
};
