// Reading and writing the company profile (SPEC-company §9). The ID numbers and bank accounts are
// encrypted before they're written and decrypted after they're read (DB-3, §9.2), each bound to
// its company and column, so the rest of the module only ever sees plain values.
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import {
  emptyProfile,
  type CompanyProfile,
  type GermanDetails,
  type SwedishDetails,
} from '../../../shared/company/profile.ts';
import { getJurisdiction } from '../../../shared/jurisdiction/index.ts';
import type { CountryCode } from '../../../shared/jurisdiction/types.ts';
import { companyProfiles, type LogoType } from '../../db/schema/index.ts';
import type { FieldCipher } from '../../security/field-crypto.ts';
import type { CompanyRecord } from '../identity/company-record.ts';
import type { CompanyScope } from '../identity/scope.ts';

/** The encrypted fields, by the column their AAD names. */
const sealedColumns = {
  taxNumber: 'tax_number',
  vatNumber: 'vat_number',
  bankgiro: 'bankgiro',
  plusgiro: 'plusgiro',
  iban: 'iban',
} as const;
type SealedField = keyof typeof sealedColumns;
const sealedFields = Object.keys(sealedColumns) as SealedField[];

export interface StoredLogo {
  readonly file: string;
  readonly type: LogoType;
  readonly hash: string;
}

export interface StoredProfile {
  readonly profile: CompanyProfile;
  /** False until the page is first saved: the profile is then the country's defaults. */
  readonly saved: boolean;
  readonly logo: StoredLogo | null;
}

type Row = typeof companyProfiles.$inferSelect;

const logoIn = ({ logoFile, logoType, logoHash }: Pick<Row, LogoColumn>): StoredLogo | null =>
  logoFile !== null && logoType !== null && logoHash !== null
    ? { file: logoFile, type: logoType, hash: logoHash }
    : null;
type LogoColumn = 'logoFile' | 'logoType' | 'logoHash';

export type ProfileStore = ReturnType<typeof createProfileStore>;

export function createProfileStore(cipher: FieldCipher) {
  const seal = (companyId: string, field: SealedField, value: string | null) =>
    value === null ? null : cipher.encrypt(value, { companyId, column: sealedColumns[field] });
  const open = (companyId: string, field: SealedField, value: string | null) =>
    value === null ? null : cipher.decrypt(value, { companyId, column: sealedColumns[field] });

  function fromRow(row: Row, name: string): CompanyProfile {
    const plain = Object.fromEntries(
      sealedFields.map((field) => [field, open(row.companyId, field, row[field])]),
    ) as Record<SealedField, string | null>;
    return {
      name,
      street: row.street,
      street2: row.street2,
      postalCode: row.postalCode,
      city: row.city,
      paymentTermsDays: row.paymentTermsDays,
      privacyContact: row.privacyContact,
      quoteNumbering: row.quoteNumbering,
      invoiceNumbering: row.invoiceNumbering,
      smallBusinessExempt: row.smallBusinessExempt,
      fSkatt: row.fSkatt,
      aktiebolag: row.aktiebolag,
      state: row.state,
      municipalDays: row.municipalDays,
      legalForm: row.legalForm,
      seat: row.seat,
      registerCourt: row.registerCourt,
      registerNumber: row.registerNumber,
      directors: row.directors,
      supervisoryChair: row.supervisoryChair,
      bic: row.bic,
      ...plain,
    };
  }

  /** The profile's columns, with the sensitive ones sealed. The name stays in `companies`. */
  function toColumns(companyId: string, profile: CompanyProfile) {
    const { name, ...rest } = profile;
    void name;
    const sealed = Object.fromEntries(
      sealedFields.map((field) => [field, seal(companyId, field, profile[field])]),
    ) as Record<SealedField, string | null>;
    return { ...rest, ...sealed };
  }

  async function read(scope: CompanyScope, record: Pick<CompanyRecord, 'name' | 'country'>) {
    const [row] = await scope.select().from(companyProfiles);
    if (row === undefined) {
      return { profile: emptyProfile(record.country, record.name), saved: false, logo: null };
    }
    return {
      profile: fromRow(row, record.name),
      saved: true,
      logo: logoIn(row),
    } satisfies StoredProfile;
  }

  /** Writes the whole profile: the row's first save creates it. Call inside the locked transaction. */
  async function write(
    scope: CompanyScope,
    stored: StoredProfile,
    profile: CompanyProfile,
    now: Date,
  ): Promise<void> {
    const columns = toColumns(scope.companyId, profile);
    if (stored.saved) {
      await scope
        .update(companyProfiles)
        .set({ ...columns, updatedAt: now })
        .where(eq(companyProfiles.companyId, scope.companyId));
    } else {
      await scope
        .insert(companyProfiles)
        .values({ id: randomUUID(), ...columns, createdAt: now, updatedAt: now });
    }
  }

  return {
    read,
    write,

    /** The logo alone, without opening the sealed fields. */
    async logo(scope: CompanyScope): Promise<StoredLogo | null> {
      const { logoFile, logoType, logoHash } = companyProfiles;
      const [row] = await scope.select({ logoFile, logoType, logoHash }).from(companyProfiles);
      return row === undefined ? null : logoIn(row);
    },

    /** Sets or removes the logo, and returns the one it replaced, for its file to be deleted. */
    async setLogo(
      scope: CompanyScope,
      record: Pick<CompanyRecord, 'name' | 'country'>,
      logo: StoredLogo | null,
      now: Date,
    ): Promise<StoredLogo | null> {
      const stored = await read(scope, record);
      const columns = {
        logoFile: logo?.file ?? null,
        logoType: logo?.type ?? null,
        logoHash: logo?.hash ?? null,
      };
      if (stored.saved) {
        await scope
          .update(companyProfiles)
          .set({ ...columns, updatedAt: now })
          .where(eq(companyProfiles.companyId, scope.companyId));
      } else if (logo !== null) {
        await scope.insert(companyProfiles).values({
          id: randomUUID(),
          ...toColumns(scope.companyId, stored.profile),
          ...columns,
          createdAt: now,
          updatedAt: now,
        });
      }
      return stored.logo;
    },

    /** Saves the details (§10, PUT /company), and says which fields changed, by name. */
    async saveDetails(
      scope: CompanyScope,
      record: CompanyRecord,
      details: SwedishDetails | GermanDetails,
      now: Date,
    ): Promise<string[]> {
      const stored = await read(scope, record);
      const next: CompanyProfile = { ...stored.profile, ...details };
      const changed = changedFields(stored.profile, next);
      if (details.name !== record.name) await record.rename(details.name);
      if (changed.length > 0 || !stored.saved) await write(scope, stored, next, now);
      return changed;
    },

    /** Saves the bank details (§8), and says which changed. */
    async saveBank(
      scope: CompanyScope,
      record: CompanyRecord,
      bank: Partial<Pick<CompanyProfile, 'bankgiro' | 'plusgiro' | 'iban' | 'bic'>>,
      now: Date,
    ): Promise<string[]> {
      const stored = await read(scope, record);
      const next: CompanyProfile = { ...stored.profile, ...bank };
      const changed = changedFields(stored.profile, next);
      if (changed.length > 0) await write(scope, stored, next, now);
      return changed;
    },

    /**
     * Moves the company to another country (§7): its tax and bank fields are cleared, and the
     * number patterns go back to the new country's defaults. The address and terms stay.
     */
    async changeCountry(
      scope: CompanyScope,
      record: CompanyRecord,
      country: CountryCode,
      now: Date,
    ): Promise<void> {
      const stored = await read(scope, record);
      const fresh = emptyProfile(country, record.name);
      const { numbering } = getJurisdiction(country);
      const next: CompanyProfile = {
        ...fresh,
        street: stored.profile.street,
        street2: stored.profile.street2,
        postalCode: stored.profile.postalCode,
        city: stored.profile.city,
        paymentTermsDays: stored.profile.paymentTermsDays,
        privacyContact: stored.profile.privacyContact,
        quoteNumbering: numbering.quote,
        invoiceNumbering: numbering.invoice,
      };
      await record.changeCountry(country);
      if (stored.saved) await write(scope, stored, next, now);
    },
  };
}

/** The names of the fields whose values differ. */
export function changedFields(before: CompanyProfile, after: CompanyProfile): string[] {
  return (Object.keys(after) as (keyof CompanyProfile)[]).filter(
    (field) => JSON.stringify(before[field]) !== JSON.stringify(after[field]),
  );
}
