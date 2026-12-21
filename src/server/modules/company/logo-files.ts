// Where logos are kept (SPEC-company §6, INP-5): STORAGE_DIR/uploads/company/<company id>/, outside
// every deploy's folder (T05), under a random name with the type's extension. The person's own
// file name is never used. Both parts of a path are checked before use, so nothing can point
// outside the folder.
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { LogoType } from '../../db/schema/index.ts';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const fileName = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(png|jpg)$/;

export interface LogoFiles {
  /** Saves the bytes under a new random name, and returns the name. */
  save(companyId: string, type: LogoType, bytes: Buffer): Promise<string>;
  read(companyId: string, file: string): Promise<Buffer>;
  /** Deletes a file; one already gone is fine. */
  remove(companyId: string, file: string): Promise<void>;
  /** Deletes the company's whole folder, when the company is deleted (SPEC-privacy §7). */
  removeAll(companyId: string): Promise<void>;
}

export function logoFiles(storageDir: string): LogoFiles {
  const folder = (companyId: string) => {
    if (!uuid.test(companyId)) throw new Error('not a company ID');
    return join(storageDir, 'uploads', 'company', companyId);
  };
  const path = (companyId: string, file: string) => {
    if (!fileName.test(file)) throw new Error('not a logo file name');
    return join(folder(companyId), file);
  };
  return {
    async save(companyId, type, bytes) {
      const file = `${randomUUID()}.${type === 'png' ? 'png' : 'jpg'}`;
      await mkdir(folder(companyId), { recursive: true });
      await writeFile(path(companyId, file), bytes, { flag: 'wx', mode: 0o600 });
      return file;
    },
    read: (companyId, file) => readFile(path(companyId, file)),
    remove: (companyId, file) => rm(path(companyId, file), { force: true }),
    removeAll: (companyId) => rm(folder(companyId), { recursive: true, force: true }),
  };
}
