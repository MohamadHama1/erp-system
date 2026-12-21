// The company's own row in `companies`, for the company module (SPEC-company §3, §7, T27). The row
// is identity's, outside the company scope, so identity hands out a narrow handle to it: only the
// signed-in company's row, only its name and country, and only inside a transaction that also
// gives the company scope. Locking the row first puts every change to one company's settings in a
// queue, so two saves can't both create its profile, and a country change can't race a save.
import { eq } from 'drizzle-orm';
import type { Database } from '../../db/client.ts';
import { companies } from '../../db/schema/index.ts';
import { forCompany, type CompanyScope } from './scope.ts';

export type CountryCode = 'SE' | 'DE';

export interface CompanyRecord {
  readonly name: string;
  readonly country: CountryCode;
  rename(name: string): Promise<void>;
  changeCountry(country: CountryCode): Promise<void>;
}

export type CompanyTransaction = <R>(
  companyId: string,
  work: (scope: CompanyScope, record: CompanyRecord) => Promise<R>,
) => Promise<R>;

/** Runs `work` in a transaction, with the company's row locked until it ends. */
export function companyTransaction(db: Database): CompanyTransaction {
  return (companyId, work) =>
    db.transaction(async (tx) => {
      const [row] = await tx
        .select({ name: companies.name, country: companies.country })
        .from(companies)
        .where(eq(companies.id, companyId))
        .for('update');
      if (row === undefined) throw new Error('company not found');
      const record: CompanyRecord = {
        ...row,
        async rename(name) {
          await tx.update(companies).set({ name }).where(eq(companies.id, companyId));
        },
        async changeCountry(country) {
          await tx.update(companies).set({ country }).where(eq(companies.id, companyId));
        },
      };
      return work(forCompany(tx, companyId), record);
    });
}
