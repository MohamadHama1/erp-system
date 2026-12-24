// Where logos are kept (SPEC-company §6, INP-5): uploads/company/<company id>/, with the image type's
// own extension.
import type { LogoType } from '../../db/schema/index.ts';
import { companyFiles, type CompanyFiles } from '../../files/company-files.ts';

export type LogoFiles = Pick<CompanyFiles<'png' | 'jpg'>, 'read' | 'remove' | 'removeAll'> & {
  /** Saves the bytes under a new random name, and returns the name. */
  save(companyId: string, type: LogoType, bytes: Buffer): Promise<string>;
};

export function logoFiles(storageDir: string): LogoFiles {
  const files = companyFiles(storageDir, { folder: 'company', extensions: ['png', 'jpg'] });
  return {
    ...files,
    save: (companyId, type, bytes) => files.save(companyId, type === 'png' ? 'png' : 'jpg', bytes),
  };
}
