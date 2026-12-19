// Which app module each stop shows (SPEC-website §5). A module counts as built only when app.md §5
// ticks all its criteria; until then its stop says "Being built". vite.config.ts works out the
// built modules from app.md when the site is built (build-facts.ts).
import type { StopId } from './timeline.ts';

/** The stops that show a module of the app, and the module's id in app.md §5. */
export const stopModules = {
  dashboard: 'insights',
  tasks: 'tasks',
  customers: 'customers',
  invoices: 'sales',
  expenses: 'finance',
  calendar: 'calendar',
  staff: 'staff',
} as const satisfies Partial<Record<StopId, string>>;

export type ModuleStop = keyof typeof stopModules;

export const moduleStops = Object.keys(stopModules) as ModuleStop[];

/** The module stops whose module isn't built yet. */
export function stopsBeingBuilt(built: readonly string[]): ModuleStop[] {
  return moduleStops.filter((stop) => !built.includes(stopModules[stop]));
}
