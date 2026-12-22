// The company profile's part in exports and deletions (SPEC-privacy §4–§7, SPEC-company §12, T28).
// The profile is the company's, not any member's: it's in the whole company's export, with its ID
// numbers and bank details decrypted and the logo, and in no person's. Deleting a person leaves it;
// deleting the company deletes the row, then the logo folder once the deletion has committed.
import { companyProfiles } from '../../db/schema/index.ts';
import type { FieldCipher } from '../../security/field-crypto.ts';
import type { Described, PersonalDataHandler } from '../privacy/types.ts';
import type { LogoFiles } from './logo-files.ts';
import { createProfileStore } from './store.ts';

const about = {
  profile: {
    en: 'The company profile: address, tax and registration details, bank details and document numbering, with the ID numbers and bank details decrypted.',
    sv: 'Företagsprofilen: adress, skatte- och registreringsuppgifter, bankuppgifter och dokumentnumrering, med organisationsnummer och bankuppgifter i klartext.',
    de: 'Das Unternehmensprofil: Anschrift, Steuer- und Registerangaben, Bankverbindung und Belegnummerierung, mit Steuernummern und Bankverbindung entschlüsselt.',
    ar: 'ملف الشركة: العنوان وبيانات الضرائب والتسجيل والبيانات المصرفية وترقيم المستندات، مع فك تشفير أرقام التعريف والبيانات المصرفية.',
  },
  logo: {
    en: 'The company’s logo, as it was uploaded.',
    sv: 'Företagets logotyp, som den laddades upp.',
    de: 'Das Logo des Unternehmens, wie es hochgeladen wurde.',
    ar: 'شعار الشركة كما رُفع.',
  },
} satisfies Record<string, Described>;

/** True for a file that isn't there: a logo lost from the disk leaves the export without it. */
const isMissing = (error: unknown) =>
  error instanceof Error && 'code' in error && error.code === 'ENOENT';

export function companyPersonalData(options: {
  cipher: FieldCipher;
  files: LogoFiles;
}): PersonalDataHandler {
  const store = createProfileStore(options.cipher);
  const { files } = options;

  return {
    module: 'company',
    tables: [companyProfiles],
    // A director, the supervisory board's chair or the privacy contact can be one of the staff.
    noticeSections: ['company.details'],

    async exportCompany({ scope, company }, out) {
      const stored = await store.read(scope, company);
      let logo: string | null = null;
      if (stored.logo !== null) {
        try {
          const bytes = await files.read(company.id, stored.logo.file);
          logo = `files/company/logo.${stored.logo.type === 'png' ? 'png' : 'jpg'}`;
          await out.file(logo, bytes, about.logo);
        } catch (error) {
          if (!isMissing(error)) throw error;
        }
      }
      await out.json(
        'company/profile.json',
        { country: company.country, saved: stored.saved, profile: stored.profile, logo },
        about.profile,
      );
    },

    // Nothing in the profile is about a member or a customer.
    exportPerson: () => Promise.resolve(),
    describeErasure: () => Promise.resolve([]),
    erasePerson: () => Promise.resolve([]),

    async eraseCompany(ctx) {
      await ctx.scope.delete(companyProfiles);
      ctx.afterCommit(() => files.removeAll(ctx.companyId));
    },
  };
}
