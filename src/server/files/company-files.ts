// Files a company has on disk (INP-5): STORAGE_DIR/uploads/<folder>/<company id>/, outside every
// deploy's folder (T05), under a random name with its type's extension. A person's own file name is
// never used. Both parts of a path are checked before use, so nothing can point outside the folder.
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const uuidPattern = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const uuid = new RegExp(`^${uuidPattern}$`);

export interface CompanyFiles<Extension extends string> {
  /** Saves the bytes under a new random name, and returns the name. */
  save(companyId: string, extension: Extension, bytes: Buffer): Promise<string>;
  read(companyId: string, file: string): Promise<Buffer>;
  /** Deletes a file; one already gone is fine. */
  remove(companyId: string, file: string): Promise<void>;
  /** Deletes the company's whole folder, when the company is deleted (SPEC-privacy §7). */
  removeAll(companyId: string): Promise<void>;
}

/** The folders under `uploads`, each with files of one kind. */
export type UploadFolder = 'company' | 'sales' | 'finance';

export function companyFiles<Extension extends string>(
  storageDir: string,
  { folder, extensions }: { folder: UploadFolder; extensions: readonly Extension[] },
): CompanyFiles<Extension> {
  const fileName = new RegExp(`^${uuidPattern}\\.(${extensions.join('|')})$`);
  const folderOf = (companyId: string) => {
    if (!uuid.test(companyId)) throw new Error('not a company ID');
    return join(storageDir, 'uploads', folder, companyId);
  };
  const path = (companyId: string, file: string) => {
    if (!fileName.test(file)) throw new Error(`not a file name of ${folder}`);
    return join(folderOf(companyId), file);
  };
  return {
    async save(companyId, extension, bytes) {
      const file = `${randomUUID()}.${extension}`;
      await mkdir(folderOf(companyId), { recursive: true });
      // On the disk before its name is: a row never points to a file a power cut took half of.
      await writeFile(path(companyId, file), bytes, { flag: 'wx', mode: 0o600, flush: true });
      return file;
    },
    read: (companyId, file) => readFile(path(companyId, file)),
    remove: (companyId, file) => rm(path(companyId, file), { force: true }),
    removeAll: (companyId) => rm(folderOf(companyId), { recursive: true, force: true }),
  };
}

/** True for a file that isn't there. */
export const isMissing = (error: unknown): boolean =>
  error instanceof Error && 'code' in error && error.code === 'ENOENT';
