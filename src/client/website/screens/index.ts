// The screens in the office, one per stop that has one (SPEC-website §3.2). They're real HTML in the
// app's look, in the visitor's language, built from the jurisdiction module and the fictional demo
// companies. The 3D world places them in the scene; the calm version shows each beside its text.
import type { StopId } from '../timeline.ts';
import { calendarScreen } from './calendar.ts';
import { customersScreen } from './customers.ts';
import { dashboardScreen } from './dashboard.ts';
import { demoOf, type ScreenContext } from './shell.ts';
import { expensesScreen } from './expenses.ts';
import { invoiceFields, invoicesScreen } from './invoices.ts';
import { languagesSign, securityKeypad } from './signs.ts';
import { staffScreen } from './staff.ts';
import { tasksScreen } from './tasks.ts';

export type { ScreenContext } from './shell.ts';

export const screenIds = [
  'dashboard',
  'tasks',
  'customers',
  'invoices',
  'expenses',
  'calendar',
  'staff',
  'languages',
  'security',
] as const satisfies readonly StopId[];

export type ScreenId = (typeof screenIds)[number];

const builders: Record<ScreenId, (ctx: ScreenContext) => HTMLElement> = {
  dashboard: dashboardScreen,
  tasks: tasksScreen,
  customers: customersScreen,
  invoices: invoicesScreen,
  expenses: expensesScreen,
  calendar: calendarScreen,
  staff: staffScreen,
  languages: languagesSign,
  security: securityKeypad,
};

export function isScreen(id: string): id is ScreenId {
  return (screenIds as readonly string[]).includes(id);
}

export function buildScreen(id: ScreenId, ctx: ScreenContext): HTMLElement {
  return builders[id](ctx);
}

/** What a screen shows, in words, for the calm version's pictures (role="img"). */
export function describeScreen(id: ScreenId, ctx: ScreenContext): string {
  const { t } = ctx;
  const demo = demoOf(ctx);
  switch (id) {
    case 'dashboard':
      return t('picture.dashboard', { company: demo.company });
    case 'customers':
      return t('picture.customers', { customer: demo.customers[0] });
    case 'invoices':
      return t('picture.invoices', { customer: demo.customers[0], n: invoiceFields(ctx).length });
    case 'expenses':
      return t('picture.expenses', { person: demo.employee });
    case 'calendar':
      return t('picture.calendar', { person: demo.manager });
    case 'staff':
      return t('picture.staff', { person: demo.employee });
    default:
      return t(`picture.${id}`);
  }
}
