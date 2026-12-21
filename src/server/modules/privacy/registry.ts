// The handlers every module registers (SPEC-privacy §4). Identity's comes first: it owns the
// accounts and the company, which every other module's rows point at. So exports start with it, and
// deletions run it last, once every other module's rows are gone.
import { getTableName } from 'drizzle-orm';
import type { PersonalDataHandler } from './types.ts';

export interface PersonalDataRegistry {
  /** Adds a module's handler. A module, or a table, registered twice is a bug: it throws. */
  register(handler: PersonalDataHandler): void;
  /** For exports: accounts first, then each module in the order it registered. */
  readonly forExport: () => readonly PersonalDataHandler[];
  /** For deletions: each module, newest first, then accounts last. */
  readonly forErasure: () => readonly PersonalDataHandler[];
  /** Every registered table's name, and the module that owns it. */
  readonly tables: () => ReadonlyMap<string, string>;
}

export function createPersonalDataRegistry(accounts: PersonalDataHandler): PersonalDataRegistry {
  const handlers: PersonalDataHandler[] = [];
  const owners = new Map<string, string>();
  const sections = new Map<string, string>();

  function register(handler: PersonalDataHandler): void {
    if (handlers.some((known) => known.module === handler.module)) {
      throw new Error(`${handler.module} has already registered its personal data`);
    }
    for (const table of handler.tables) {
      const name = getTableName(table);
      const owner = owners.get(name);
      if (owner !== undefined) throw new Error(`${name} belongs to ${owner} already`);
      owners.set(name, handler.module);
    }
    for (const section of handler.noticeSections) {
      const owner = sections.get(section);
      if (owner !== undefined)
        throw new Error(`the notice's ${section} belongs to ${owner} already`);
      sections.set(section, handler.module);
    }
    handlers.push(handler);
  }

  register(accounts);
  return {
    register,
    forExport: () => [...handlers],
    forErasure: () => [...handlers.slice(1).reverse(), accounts],
    tables: () => new Map(owners),
  };
}
