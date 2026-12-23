// The tasks module's part in exports and deletions (SPEC-tasks §9, SPEC-privacy §4 to §7): projects
// and who is on them (T38), tasks (T39), and the comments on them (T41).
// - A customer's export has the projects linked to them with their tasks and comments, and nothing
//   about the staff. A person's has the projects they're on or created, and the tasks they have,
//   created or changed last, by name, status and dates: the descriptions can be about someone else.
//   So can what they commented, so there it says when, not what.
// - Deleting a customer keeps their projects, without the link. What the text says about them the
//   app can't know, so the deletion page lists the projects for the Owner to clean first.
// - Deleting a person takes them off every project and leaves their tasks to nobody. What they created
//   or changed says "A former member", and so do their comments.
import { and, asc, eq, inArray, isNotNull, or } from 'drizzle-orm';
import { maxLinkedProjects, type LinkedProjects } from '../../../shared/privacy/api.ts';
import { projectMembers, projects, taskComments, tasks } from '../../db/schema/index.ts';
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
    en: 'The projects linked to the customer: name, description, status, and when each was created and last changed. Under each are its tasks: title, description, due date, priority, status, when each was finished, created and last changed, and the comments on it with when each was written and last changed.',
    sv: 'Projekten som är kopplade till kunden: namn, beskrivning, status, och när vart och ett skapades och senast ändrades. Under varje projekt finns dess uppgifter: titel, beskrivning, förfallodatum, prioritet, status, när var och en blev klar, skapades och senast ändrades, och kommentarerna till den med när var och en skrevs och senast ändrades.',
    de: 'Die mit dem Kunden verknüpften Projekte: Name, Beschreibung, Status, und wann jedes angelegt und zuletzt geändert wurde. Unter jedem stehen seine Aufgaben: Titel, Beschreibung, Fälligkeitsdatum, Priorität, Status, wann jede erledigt, angelegt und zuletzt geändert wurde, und die Kommentare dazu mit dem Zeitpunkt, an dem jeder geschrieben und zuletzt geändert wurde.',
    ar: 'المشاريع المرتبطة بالعميل: الاسم والوصف والحالة ومتى أُنشئ كل منها وآخر تعديل له. وتحت كل مشروع مهامه: العنوان والوصف وتاريخ الاستحقاق والأولوية والحالة ومتى أُنجزت كل مهمة وأُنشئت وآخر تعديل لها، والتعليقات عليها مع وقت كتابة كل منها وآخر تعديل له.',
  },
  tasks: {
    en: 'Every task, those of archived projects too: title, description, project, who has it, due date, priority, status, when it was finished, and who created it and changed it last, and when. People are named by the member_id in identity/members.csv.',
    sv: 'Alla uppgifter, även i arkiverade projekt: titel, beskrivning, projekt, vem som har den, förfallodatum, prioritet, status, när den blev klar, och vem som skapade den och senast ändrade den, och när. Personer anges med member_id från identity/members.csv.',
    de: 'Alle Aufgaben, auch die archivierter Projekte: Titel, Beschreibung, Projekt, wer sie hat, Fälligkeitsdatum, Priorität, Status, wann sie erledigt wurde, und wer sie wann angelegt und zuletzt geändert hat. Personen sind mit der member_id aus identity/members.csv angegeben.',
    ar: 'كل المهام بما فيها مهام المشاريع المؤرشفة: العنوان والوصف والمشروع ومن أُسندت إليه وتاريخ الاستحقاق والأولوية والحالة ومتى أُنجزت، ومن أنشأها ومن عدّلها آخر مرة ومتى. يُشار إلى الأشخاص بالمعرّف member_id الموجود في identity/members.csv.',
  },
  personTasks: {
    en: 'The tasks they have (assigned), created (created) or changed last (changed): title, status, due date, and when each was finished, created and last changed. The descriptions aren’t here: they can be about someone else.',
    sv: 'Uppgifterna personen har (assigned), har skapat (created) eller senast har ändrat (changed): titel, status, förfallodatum, och när var och en blev klar, skapades och senast ändrades. Beskrivningarna finns inte här: de kan handla om någon annan.',
    de: 'Die Aufgaben, die die Person hat (assigned), angelegt hat (created) oder zuletzt geändert hat (changed): Titel, Status, Fälligkeitsdatum, und wann jede erledigt, angelegt und zuletzt geändert wurde. Die Beschreibungen stehen nicht hier: Sie können andere betreffen.',
    ar: 'المهام المسندة إلى الشخص (assigned) أو التي أنشأها (created) أو عدّلها آخر مرة (changed): العنوان والحالة وتاريخ الاستحقاق ومتى أُنجزت كل مهمة وأُنشئت وآخر تعديل لها. الأوصاف غير موجودة هنا لأنها قد تخص شخصًا آخر.',
  },
  comments: {
    en: 'Every comment on a task: which task, who wrote it (empty once their account was deleted), the text, and when it was written and last changed. People are named by the member_id in identity/members.csv.',
    sv: 'Alla kommentarer till uppgifter: vilken uppgift, vem som skrev den (tomt när kontot har raderats), texten, och när den skrevs och senast ändrades. Personer anges med member_id från identity/members.csv.',
    de: 'Alle Kommentare zu Aufgaben: zu welcher Aufgabe, wer ihn geschrieben hat (leer, sobald das Konto gelöscht ist), der Text, und wann er geschrieben und zuletzt geändert wurde. Personen sind mit der member_id aus identity/members.csv angegeben.',
    ar: 'كل التعليقات على المهام: على أي مهمة، ومن كتبها (فارغ بعد حذف حسابه)، والنص، ومتى كُتبت وآخر تعديل لها. يُشار إلى الأشخاص بالمعرّف member_id الموجود في identity/members.csv.',
  },
  written: {
    en: 'When they commented on tasks, and last changed those comments. The text isn’t here: it can be about someone else.',
    sv: 'När personen kommenterade uppgifter och senast ändrade kommentarerna. Texten finns inte här: den kan handla om någon annan.',
    de: 'Wann die Person Aufgaben kommentiert und diese Kommentare zuletzt geändert hat. Der Text steht nicht hier: Er kann andere betreffen.',
    ar: 'متى علّق الشخص على المهام ومتى عدّل تعليقاته آخر مرة. النص غير موجود هنا لأنه قد يخص شخصًا آخر.',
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

const has = (userId: string) => eq(tasks.assigneeUserId, userId);
const madeTask = (userId: string) => eq(tasks.createdBy, userId);
const changedTask = (userId: string) => eq(tasks.updatedBy, userId);
/** The tasks a person is named in: theirs, and the ones they created or changed last. */
const namedIn = (userId: string) => or(has(userId), madeTask(userId), changedTask(userId));

const writtenBy = (userId: string) => eq(taskComments.authorUserId, userId);

const oldestFirst = [asc(projects.createdAt), asc(projects.id)] as const;
const oldestTasksFirst = [asc(tasks.createdAt), asc(tasks.id)] as const;
const oldestCommentsFirst = [asc(taskComments.createdAt), asc(taskComments.id)] as const;

async function outcomesFor(scope: CompanyScope, subject: Subject): Promise<Outcome[]> {
  const outcomes: Outcome[] = [];
  if (subject.kind === 'customer') {
    const rows = await scope.count(projects, forCustomer(subject.customerId));
    outcomes.push({ table: 'projects', action: 'anonymised', rows });
  } else {
    const [memberOf, created, named, written] = await Promise.all([
      scope.count(projectMembers, membershipOf(subject.userId)),
      scope.count(projects, createdBy(subject.userId)),
      scope.count(tasks, namedIn(subject.userId)),
      scope.count(taskComments, writtenBy(subject.userId)),
    ]);
    outcomes.push(
      { table: 'projects', action: 'anonymised', rows: created },
      { table: 'project_members', action: 'deleted', rows: memberOf },
      { table: 'tasks', action: 'anonymised', rows: named },
      { table: 'task_comments', action: 'anonymised', rows: written },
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
  tables: [projects, projectMembers, tasks, taskComments],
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
    const everyTask = await scope
      .select()
      .from(tasks)
      .orderBy(...oldestTasksFirst);
    await out.json(
      'tasks/tasks.json',
      {
        tasks: everyTask.map((task) => ({
          id: task.id,
          title: task.title,
          description: task.description,
          projectId: task.projectId,
          assigneeMemberId: task.assigneeUserId,
          dueOn: task.dueOn,
          priority: task.priority,
          status: task.status,
          doneAt: task.doneAt,
          createdByMemberId: task.createdBy,
          updatedByMemberId: task.updatedBy,
          createdAt: task.createdAt,
          updatedAt: task.updatedAt,
        })),
      },
      about.tasks,
    );
    await out.csv(
      'tasks/tasks.csv',
      [
        'id',
        'title',
        'description',
        'project_id',
        'assignee_member_id',
        'due_on',
        'priority',
        'status',
        'done_at',
        'created_by_member_id',
        'updated_by_member_id',
        'created_at',
        'updated_at',
      ],
      everyTask.map((task) => [
        task.id,
        task.title,
        task.description,
        task.projectId,
        task.assigneeUserId,
        task.dueOn,
        task.priority,
        task.status,
        task.doneAt,
        task.createdBy,
        task.updatedBy,
        task.createdAt,
        task.updatedAt,
      ]),
      about.tasks,
    );
    const everyComment = await scope
      .select()
      .from(taskComments)
      .orderBy(...oldestCommentsFirst);
    await out.json(
      'tasks/comments.json',
      {
        comments: everyComment.map((comment) => ({
          id: comment.id,
          taskId: comment.taskId,
          authorMemberId: comment.authorUserId,
          body: comment.body,
          createdAt: comment.createdAt,
          editedAt: comment.editedAt,
        })),
      },
      about.comments,
    );
    await out.csv(
      'tasks/comments.csv',
      ['id', 'task_id', 'author_member_id', 'body', 'created_at', 'edited_at'],
      everyComment.map((comment) => [
        comment.id,
        comment.taskId,
        comment.authorUserId,
        comment.body,
        comment.createdAt,
        comment.editedAt,
      ]),
      about.comments,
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
    const taskColumns = {
      title: tasks.title,
      status: tasks.status,
      dueOn: tasks.dueOn,
      doneAt: tasks.doneAt,
      createdAt: tasks.createdAt,
      updatedAt: tasks.updatedAt,
    };
    if (subject.kind === 'customer') {
      const linked = await scope
        .select({ id: projects.id, ...columns, description: projects.description })
        .from(projects)
        .where(forCustomer(subject.customerId))
        .orderBy(...oldestFirst);
      const ids = linked.map(({ id }) => id);
      const theirTasks =
        ids.length === 0
          ? []
          : await scope
              .select({
                id: tasks.id,
                projectId: tasks.projectId,
                ...taskColumns,
                description: tasks.description,
                priority: tasks.priority,
              })
              .from(tasks)
              .where(inArray(tasks.projectId, ids))
              .orderBy(...oldestTasksFirst);
      const commentsOn = new Map<string, object[]>(theirTasks.map((task) => [task.id, []]));
      if (ids.length > 0) {
        const comments = await scope
          .select({
            taskId: taskComments.taskId,
            body: taskComments.body,
            createdAt: taskComments.createdAt,
            editedAt: taskComments.editedAt,
          })
          .from(taskComments)
          .innerJoin(tasks, eq(tasks.id, taskComments.taskId))
          .where(inArray(tasks.projectId, ids))
          .orderBy(...oldestCommentsFirst);
        for (const { taskId, ...comment } of comments) commentsOn.get(taskId)?.push(comment);
      }
      await out.json(
        'tasks/projects.json',
        {
          projects: linked.map(({ id, ...project }) => ({
            ...project,
            tasks: theirTasks.flatMap(({ id: taskId, projectId, ...task }) =>
              projectId === id ? [{ ...task, comments: commentsOn.get(taskId) }] : [],
            ),
          })),
        },
        about.customer,
      );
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
    const { userId } = subject;
    const named = await scope
      .select({
        ...taskColumns,
        assignee: tasks.assigneeUserId,
        createdBy: tasks.createdBy,
        updatedBy: tasks.updatedBy,
      })
      .from(tasks)
      .where(namedIn(userId))
      .orderBy(...oldestTasksFirst);
    await out.json(
      'tasks/tasks.json',
      {
        tasks: named.map(({ assignee, createdBy: creator, updatedBy, ...task }) => ({
          ...task,
          assigned: assignee === userId,
          created: creator === userId,
          changed: updatedBy === userId,
        })),
      },
      about.personTasks,
    );
    const written = await scope
      .select({ createdAt: taskComments.createdAt, editedAt: taskComments.editedAt })
      .from(taskComments)
      .where(writtenBy(userId))
      .orderBy(...oldestCommentsFirst);
    await out.csv(
      'tasks/comments-written.csv',
      ['created_at', 'edited_at'],
      written.map((comment) => [comment.createdAt, comment.editedAt]),
      about.written,
    );
  },

  describeErasure: ({ scope }, subject) => outcomesFor(scope, subject),

  async erasePerson({ scope }, subject) {
    // Counted before anything goes, on the same transaction, so the answer is what happened.
    const done = await outcomesFor(scope, subject);
    if (subject.kind === 'customer') {
      await scope.update(projects).set({ customerId: null }).where(forCustomer(subject.customerId));
    } else {
      const { userId } = subject;
      await scope.delete(projectMembers).where(membershipOf(userId));
      await scope.update(projects).set({ createdBy: null }).where(createdBy(userId));
      await scope.update(tasks).set({ assigneeUserId: null }).where(has(userId));
      await scope.update(tasks).set({ createdBy: null }).where(madeTask(userId));
      await scope.update(tasks).set({ updatedBy: null }).where(changedTask(userId));
      await scope.update(taskComments).set({ authorUserId: null }).where(writtenBy(userId));
    }
    return done;
  },

  async eraseCompany({ scope }) {
    await scope.delete(taskComments);
    await scope.delete(tasks);
    await scope.delete(projectMembers);
    await scope.delete(projects);
  },
};
