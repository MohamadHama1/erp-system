// Demo projects for `pnpm db:seed` and the tenancy tests (SPEC-tasks §15, T38), in both demo
// companies, for some of their demo customers. All of it is made up (app.md §2).
import { randomUUID } from 'node:crypto';
import { projectBody, type ProjectStatus } from '../../../shared/tasks/project.ts';
import { customers, memberships, projectMembers, projects } from '../../db/schema/index.ts';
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
