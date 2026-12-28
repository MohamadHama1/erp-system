// Demo projects (T38), tasks (T39) and comments (T41) for `pnpm db:seed` and the tenancy tests
// (SPEC-tasks §15), in both demo companies, for some of their demo customers. All of it is made up
// (app.md §2).
import { randomUUID } from 'node:crypto';
import { addDays } from '../../../shared/days.ts';
import type { IsoDate } from '../../../shared/jurisdiction/types.ts';
import { commentBody } from '../../../shared/tasks/comment.ts';
import { projectBody, type ProjectStatus } from '../../../shared/tasks/project.ts';
import { taskBody, type TaskPriority, type TaskStatus } from '../../../shared/tasks/task.ts';
import {
  customers,
  memberships,
  projectMembers,
  projects,
  taskComments,
  tasks,
} from '../../db/schema/index.ts';
import type { CompanyScope } from '../identity/scope.ts';
import type { Contact } from '../identity/members.ts';

interface DemoProject {
  readonly name: string;
  readonly description: string | null;
  readonly status: ProjectStatus;
  /** By name, one of the company's demo customers. */
  readonly customer?: string;
  /** By email. */
  readonly members: readonly string[];
  readonly createdBy: string;
}

const astrid = 'astrid.lindqvist@nordvik-lund.example';
const johan = 'johan.ek@nordvik-lund.example';
const layla = 'layla.haddad@nordvik-lund.example';
const elin = 'elin.sandberg@sandberg-redovisning.example';
const katrin = 'katrin.bergmann@bergmann-haustechnik.example';
const lukas = 'lukas.weber@bergmann-haustechnik.example';
const mehmet = 'mehmet.yilmaz@bergmann-haustechnik.example';
const sabine = 'sabine.krueger@krueger-steuerberatung.example';

/** By workspace address (`demoCompanies`), the oldest first. */
export const demoProjects: Readonly<Record<string, readonly DemoProject[]>> = {
  'nordvik-lund': [
    {
      name: 'Montern på möbelmässan',
      description: 'Allt som hörde till montern i Älvsjö: ritningar, bokningar och utvärdering.',
      status: 'archived',
      members: [astrid, johan, layla],
      createdBy: astrid,
    },
    {
      name: 'Inventering av lagret',
      description: 'Räkna, märk om och stäm av mot bokföringen.',
      status: 'done',
      members: [layla, elin],
      createdBy: johan,
    },
    {
      name: 'Bänkar till innergården',
      description: 'Fyra bänkar i ek och åtta planteringslådor.\nMåtten är bekräftade.',
      status: 'active',
      customer: 'Bostadsrättsföreningen Lyktan 7',
      members: [johan],
      createdBy: johan,
    },
    {
      name: 'Uteserveringen i Malmö',
      description:
        'Sex runda bord och tolv stolar som går att stapla.\nAllt ska stå på plats till första maj.',
      status: 'active',
      customer: 'Kafé Måsen i Malmö',
      members: [johan, layla],
      createdBy: johan,
    },
    {
      name: 'Ny webbplats',
      description: null,
      status: 'active',
      members: [astrid, johan, layla, elin],
      createdBy: astrid,
    },
  ],
  'bergmann-haustechnik': [
    {
      name: 'Schulung zu Wärmepumpen',
      description: 'Unterlagen, Termine und Teilnahmebescheinigungen.',
      status: 'archived',
      members: [katrin, lukas, mehmet],
      createdBy: katrin,
    },
    {
      name: 'Klimaanlage im Gasthof',
      description: 'Einbau im Gastraum und in der Küche. Abgenommen.',
      status: 'done',
      customer: 'Gasthof Zum Steinbock',
      members: [lukas, mehmet],
      createdBy: lukas,
    },
    {
      name: 'Umzug ins neue Lager',
      description: null,
      status: 'active',
      members: [katrin, lukas, sabine],
      createdBy: katrin,
    },
    {
      name: 'Jahreswartung der Backstube',
      description: 'Heizung in der Backstube und Lüftung im Laden.\nTermine vier Wochen vorher.',
      status: 'active',
      customer: 'Bäckerei Körnle',
      members: [lukas, mehmet],
      createdBy: lukas,
    },
    {
      name: 'Neue Heizungen für vier Häuser',
      description: 'Ein Angebot pro Haus, eine Rechnung für alle.',
      status: 'active',
      customer: 'Hausverwaltung Schönblick GmbH',
      members: [katrin, lukas, mehmet, sabine],
      createdBy: lukas,
    },
  ],
};

/**
 * Gives a demo company its projects, a week apart. Safe to run again: a company that has projects is
 * left as it is. Someone who isn't there any more is left out. Returns how many were created.
 */
export async function seedDemoProjects(
  scope: CompanyScope,
  /** The members' names and emails, from identity. */
  contacts: (userIds: readonly string[]) => Promise<Map<string, Contact>>,
  workspace: string,
  now = new Date(),
): Promise<number> {
  const demo = demoProjects[workspace] ?? [];
  if ((await scope.count(projects)) > 0) return 0;
  const members = await scope.select({ userId: memberships.userId }).from(memberships);
  const people = await contacts(members.map((member) => member.userId));
  const idOf = new Map([...people].map(([id, { email }]) => [email, id]));
  const customerIds = new Map(
    (await scope.select({ id: customers.id, name: customers.name }).from(customers)).map(
      (customer) => [customer.name, customer.id],
    ),
  );
  for (const [index, project] of demo.entries()) {
    const id = randomUUID();
    const at = new Date(now.getTime() - (demo.length - index) * 7 * 24 * 60 * 60_000);
    // Checked as a save would be.
    const { name, description, customerId } = projectBody.parse({
      name: project.name,
      description: project.description,
      customerId: customerIds.get(project.customer ?? '') ?? null,
      memberIds: [],
    });
    await scope.insert(projects).values({
      id,
      name,
      description,
      customerId,
      status: project.status,
      createdBy: idOf.get(project.createdBy) ?? null,
      createdAt: at,
      updatedAt: at,
    });
    const on = project.members.flatMap((email) => idOf.get(email) ?? []);
    if (on.length > 0) {
      await scope
        .insert(projectMembers)
        .values(on.map((userId) => ({ id: randomUUID(), projectId: id, userId })));
    }
  }
  return demo.length;
}

interface DemoTask {
  readonly title: string;
  readonly description: string | null;
  /** By name, one of the company's demo projects. */
  readonly project?: string;
  /** By email. Someone who can open it (§5). */
  readonly assignee?: string;
  /** Days from the day it's seeded: late when below zero. */
  readonly due: number | null;
  readonly priority: TaskPriority;
  readonly status: TaskStatus;
  /** How many days ago it was finished. */
  readonly finished?: number;
  readonly createdBy: string;
}

/** By workspace address, as the projects are. */
export const demoTasks: Readonly<Record<string, readonly DemoTask[]>> = {
  'nordvik-lund': [
    {
      title: 'Boka monterplatsen',
      description: null,
      project: 'Montern på möbelmässan',
      assignee: astrid,
      due: -75,
      priority: 'high',
      status: 'done',
      finished: 78,
      createdBy: astrid,
    },
    {
      title: 'Räkna beslagen i förråd B',
      description: 'Hyllorna till vänster om dörren.',
      project: 'Inventering av lagret',
      assignee: layla,
      due: -28,
      priority: 'normal',
      status: 'done',
      finished: 29,
      createdBy: johan,
    },
    {
      title: 'Mät upp serveringen på plats',
      description: 'Ta med lasermätaren och rita in brunnen.',
      project: 'Uteserveringen i Malmö',
      assignee: layla,
      due: -9,
      priority: 'high',
      status: 'done',
      finished: 10,
      createdBy: johan,
    },
    {
      title: 'Ring Kafé Måsen om bordens höjd',
      description: 'De ville ha två av borden i barhöjd. Stäm av innan ritningen skickas.',
      project: 'Uteserveringen i Malmö',
      assignee: layla,
      due: -2,
      priority: 'urgent',
      status: 'todo',
      createdBy: johan,
    },
    {
      title: 'Beställ ek till sex bordsskivor',
      description: null,
      project: 'Uteserveringen i Malmö',
      assignee: johan,
      due: 3,
      priority: 'high',
      status: 'in_progress',
      createdBy: johan,
    },
    {
      title: 'Provmontera en stapelstol',
      description: 'Kontrollera att sex stolar går att stapla utan att repa lacken.',
      project: 'Uteserveringen i Malmö',
      assignee: layla,
      due: 5,
      priority: 'normal',
      status: 'todo',
      createdBy: johan,
    },
    {
      title: 'Olja provbiten till bänkarna',
      description: null,
      project: 'Bänkar till innergården',
      assignee: johan,
      due: 0,
      priority: 'normal',
      status: 'todo',
      createdBy: johan,
    },
    {
      title: 'Boka transport till Lund',
      description: 'Fyra bänkar och åtta lådor. Bakgavellyft behövs.',
      project: 'Bänkar till innergården',
      due: 21,
      priority: 'low',
      status: 'todo',
      createdBy: johan,
    },
    {
      title: 'Samla bilder på klara möbler',
      description: 'Minst tio bilder i liggande format.',
      project: 'Ny webbplats',
      assignee: layla,
      due: 6,
      priority: 'normal',
      status: 'in_progress',
      createdBy: astrid,
    },
    {
      title: 'Skriv om sidan om verkstaden',
      description: null,
      project: 'Ny webbplats',
      due: null,
      priority: 'low',
      status: 'todo',
      createdBy: astrid,
    },
    {
      title: 'Välj ny startsida av de tre förslagen',
      description: null,
      project: 'Ny webbplats',
      assignee: astrid,
      due: -4,
      priority: 'normal',
      status: 'done',
      finished: 3,
      createdBy: astrid,
    },
    {
      title: 'Byt filter i spånsugen',
      description: null,
      assignee: layla,
      due: 1,
      priority: 'normal',
      status: 'todo',
      createdBy: layla,
    },
    {
      title: 'Godkänn texterna till webbplatsen',
      description: null,
      project: 'Ny webbplats',
      assignee: astrid,
      due: 0,
      priority: 'high',
      status: 'todo',
      createdBy: astrid,
    },
    {
      title: 'Ring banken om det nya företagskortet',
      description: 'Kortet går ut vid månadsskiftet.',
      assignee: astrid,
      due: -1,
      priority: 'normal',
      status: 'todo',
      createdBy: astrid,
    },
    {
      title: 'Gå igenom verkstadens försäkring',
      description: 'Den förnyas av sig själv om vi inte säger något.',
      assignee: astrid,
      due: 30,
      priority: 'low',
      status: 'todo',
      createdBy: astrid,
    },
  ],
  'bergmann-haustechnik': [
    {
      title: 'Teilnahmebescheinigungen verteilen',
      description: null,
      project: 'Schulung zu Wärmepumpen',
      assignee: katrin,
      due: -70,
      priority: 'low',
      status: 'done',
      finished: 71,
      createdBy: katrin,
    },
    {
      title: 'Abnahmeprotokoll ablegen',
      description: null,
      project: 'Klimaanlage im Gasthof',
      assignee: lukas,
      due: -25,
      priority: 'normal',
      status: 'done',
      finished: 26,
      createdBy: lukas,
    },
    {
      title: 'Fotos der vier Heizungskeller sammeln',
      description: 'Typenschild, Anschlüsse und Abgasrohr.',
      project: 'Neue Heizungen für vier Häuser',
      assignee: mehmet,
      due: -6,
      priority: 'normal',
      status: 'done',
      finished: 5,
      createdBy: lukas,
    },
    {
      title: 'Heizlast für Haus 3 berechnen',
      description: 'Der Dachboden ist seit dem Sommer gedämmt.',
      project: 'Neue Heizungen für vier Häuser',
      assignee: mehmet,
      due: -3,
      priority: 'urgent',
      status: 'todo',
      createdBy: lukas,
    },
    {
      title: 'Angebot für Haus 2 prüfen',
      description: null,
      project: 'Neue Heizungen für vier Häuser',
      assignee: lukas,
      due: 2,
      priority: 'high',
      status: 'in_progress',
      createdBy: katrin,
    },
    {
      title: 'Altgeräte zur Entsorgung anmelden',
      description: null,
      project: 'Neue Heizungen für vier Häuser',
      due: 14,
      priority: 'normal',
      status: 'todo',
      createdBy: lukas,
    },
    {
      title: 'Filter für die Lüftung bestellen',
      description: 'Zwei Sätze, damit einer im Wagen bleibt.',
      project: 'Jahreswartung der Backstube',
      assignee: mehmet,
      due: 0,
      priority: 'high',
      status: 'todo',
      createdBy: lukas,
    },
    {
      title: 'Termin mit der Bäckerei abstimmen',
      description: 'Am besten nach 11 Uhr, wenn die Öfen aus sind.',
      project: 'Jahreswartung der Backstube',
      assignee: lukas,
      due: 5,
      priority: 'normal',
      status: 'todo',
      createdBy: lukas,
    },
    {
      title: 'Checkliste vom letzten Jahr durchgehen',
      description: null,
      project: 'Jahreswartung der Backstube',
      assignee: mehmet,
      due: null,
      priority: 'normal',
      status: 'done',
      finished: 2,
      createdBy: mehmet,
    },
    {
      title: 'Umzugswagen reservieren',
      description: null,
      project: 'Umzug ins neue Lager',
      assignee: katrin,
      due: 9,
      priority: 'normal',
      status: 'in_progress',
      createdBy: katrin,
    },
    {
      title: 'Alte Ordner aussortieren',
      description: 'Erst nachsehen, was aufbewahrt werden muss.',
      project: 'Umzug ins neue Lager',
      assignee: sabine,
      due: null,
      priority: 'low',
      status: 'todo',
      createdBy: katrin,
    },
    {
      title: 'Werkzeugkoffer auffüllen',
      description: null,
      assignee: mehmet,
      due: 1,
      priority: 'normal',
      status: 'todo',
      createdBy: mehmet,
    },
    {
      title: 'Mietvertrag für das neue Lager unterschreiben',
      description: 'Vorher die Kündigungsfrist prüfen.',
      project: 'Umzug ins neue Lager',
      assignee: katrin,
      due: 0,
      priority: 'high',
      status: 'todo',
      createdBy: katrin,
    },
    {
      title: 'Versicherung der Transporter vergleichen',
      description: null,
      assignee: katrin,
      due: -1,
      priority: 'normal',
      status: 'todo',
      createdBy: katrin,
    },
    {
      title: 'Schlüssel für Haus 1 abholen',
      description: null,
      project: 'Neue Heizungen für vier Häuser',
      assignee: lukas,
      due: 0,
      priority: 'normal',
      status: 'todo',
      createdBy: lukas,
    },
    {
      title: 'Fahrzeugpapiere der beiden Transporter prüfen',
      description: null,
      assignee: lukas,
      due: 21,
      priority: 'low',
      status: 'todo',
      createdBy: katrin,
    },
  ],
};

const dayMs = 24 * 60 * 60_000;

/**
 * Gives a demo company its tasks, with dates around the day it's done. Safe to run again: a company
 * that has tasks is left as it is. Someone, or a project, that isn't there any more is left out.
 * Returns how many were created.
 */
export async function seedDemoTasks(
  scope: CompanyScope,
  /** The members' names and emails, from identity. */
  contacts: (userIds: readonly string[]) => Promise<Map<string, Contact>>,
  workspace: string,
  now = new Date(),
): Promise<number> {
  const demo = demoTasks[workspace] ?? [];
  if ((await scope.count(tasks)) > 0) return 0;
  const members = await scope.select({ userId: memberships.userId }).from(memberships);
  const people = await contacts(members.map((member) => member.userId));
  const idOf = new Map([...people].map(([id, { email }]) => [email, id]));
  const projectIds = new Map(
    (await scope.select({ id: projects.id, name: projects.name }).from(projects)).map((project) => [
      project.name,
      project.id,
    ]),
  );
  const today = now.toISOString().slice(0, 10) as IsoDate;
  const rows = demo.map((task, index) => {
    // Checked as a save would be. The assignee is stored as a person, so they're added below.
    const { title, description, projectId, dueOn, priority, status } = taskBody.parse({
      title: task.title,
      description: task.description,
      projectId: projectIds.get(task.project ?? '') ?? null,
      assigneeId: null,
      dueOn: task.due === null ? null : addDays(today, task.due),
      priority: task.priority,
      status: task.status,
    });
    const finished = task.finished === undefined ? null : task.finished * dayMs;
    const doneAt = finished === null ? null : new Date(now.getTime() - finished);
    // The oldest first, and each finished one a week after it was created.
    const createdAt = new Date(
      now.getTime() -
        (finished === null ? (demo.length - index) * 60 * 60_000 : finished + 7 * dayMs),
    );
    const createdBy = idOf.get(task.createdBy) ?? null;
    const assigneeUserId = idOf.get(task.assignee ?? '') ?? null;
    return {
      id: randomUUID(),
      title,
      description,
      projectId,
      assigneeUserId,
      dueOn,
      priority,
      status,
      doneAt,
      createdBy,
      updatedBy: doneAt === null ? createdBy : (assigneeUserId ?? createdBy),
      createdAt,
      updatedAt: doneAt ?? createdAt,
    };
  });
  if (rows.length > 0) await scope.insert(tasks).values(rows);
  return rows.length;
}

interface DemoComment {
  /** By title, one of the company's demo tasks. */
  readonly task: string;
  /** By email. Someone who can open it (§5). */
  readonly by: string;
  /** Hours after the task was created. */
  readonly after: number;
  readonly body: string;
  /** Changed by its author an hour later. */
  readonly edited?: true;
}

/** By workspace address, as the tasks are. Each task's oldest first. */
export const demoComments: Readonly<Record<string, readonly DemoComment[]>> = {
  'nordvik-lund': [
    {
      task: 'Räkna beslagen i förråd B',
      by: layla,
      after: 30,
      body: '212 gångjärn och 96 handtag. Två lådor saknar etikett.',
    },
    {
      task: 'Ring Kafé Måsen om bordens höjd',
      by: layla,
      after: 20,
      body: 'Ringde i morse men ingen svarade. Försöker igen efter lunch.',
    },
    {
      task: 'Ring Kafé Måsen om bordens höjd',
      by: johan,
      after: 26,
      body: 'De är lättast att nå före 11.\nFråga också om de vill ha fotstöd på barborden.',
    },
    {
      task: 'Ring Kafé Måsen om bordens höjd',
      by: layla,
      after: 47,
      body: 'Två bord i barhöjd, 110 cm. De andra fyra ska vara vanliga, 74 cm. Fotstöd: de återkommer.',
      edited: true,
    },
    {
      task: 'Beställ ek till sex bordsskivor',
      by: johan,
      after: 52,
      body: 'Sågverket har 40 mm ek från nästa vecka. Beställer åtta skivor, så har vi två i reserv.',
    },
    {
      task: 'Samla bilder på klara möbler',
      by: astrid,
      after: 5,
      body: 'Ta gärna med matbordet i valnöt.',
    },
    {
      task: 'Samla bilder på klara möbler',
      by: layla,
      after: 28,
      body: 'Det är med. Åtta av tio är klara.',
    },
  ],
  'bergmann-haustechnik': [
    {
      task: 'Fotos der vier Heizungskeller sammeln',
      by: mehmet,
      after: 40,
      body: 'Haus 4 fehlt noch, dort war niemand da.',
    },
    {
      task: 'Heizlast für Haus 3 berechnen',
      by: mehmet,
      after: 18,
      body: 'Welchen U-Wert soll ich für das gedämmte Dach nehmen?',
    },
    {
      task: 'Heizlast für Haus 3 berechnen',
      by: lukas,
      after: 22,
      body: '0,14. Das Datenblatt liegt im Ordner zu Haus 3.\nDie Fenster sind von 2008.',
    },
    {
      task: 'Angebot für Haus 2 prüfen',
      by: katrin,
      after: 9,
      body: 'Bitte die Demontage der alten Anlage getrennt ausweisen.',
    },
    {
      task: 'Angebot für Haus 2 prüfen',
      by: lukas,
      after: 31,
      body: 'Ist geändert. Es fehlt nur noch der Preis für den Speicher.',
      edited: true,
    },
    {
      task: 'Filter für die Lüftung bestellen',
      by: mehmet,
      after: 12,
      body: 'Der Händler hat F7 auf Lager, G4 erst am Donnerstag.',
    },
  ],
};

/**
 * Gives the demo tasks their comments. Safe to run again: a company that has comments is left as it
 * is. A comment by someone who isn't in the company is left out. Returns how many were created.
 */
export async function seedDemoComments(
  scope: CompanyScope,
  /** The members' names and emails, from identity. */
  contacts: (userIds: readonly string[]) => Promise<Map<string, Contact>>,
  workspace: string,
): Promise<number> {
  if ((await scope.count(taskComments)) > 0) return 0;
  const members = await scope.select({ userId: memberships.userId }).from(memberships);
  const people = await contacts(members.map((member) => member.userId));
  const idOf = new Map([...people].map(([id, { email }]) => [email, id]));
  const byTitle = new Map(
    (
      await scope
        .select({ id: tasks.id, title: tasks.title, createdAt: tasks.createdAt })
        .from(tasks)
    ).map((task) => [task.title, task]),
  );
  const hour = 60 * 60_000;
  const rows = (demoComments[workspace] ?? []).flatMap((comment) => {
    const task = byTitle.get(comment.task);
    const author = idOf.get(comment.by);
    if (task === undefined || author === undefined) return [];
    const at = task.createdAt.getTime() + comment.after * hour;
    return {
      id: randomUUID(),
      taskId: task.id,
      authorUserId: author,
      ...commentBody.parse({ body: comment.body }),
      createdAt: new Date(at),
      editedAt: comment.edited ? new Date(at + hour) : null,
    };
  });
  if (rows.length > 0) await scope.insert(taskComments).values(rows);
  return rows.length;
}
