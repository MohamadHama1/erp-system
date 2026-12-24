// Writes an export into a stream, as it downloads (SPEC-privacy §5): each module's files, then
// README.txt and manifest.json. Nothing is kept on the server once the stream ends.
// - Module files must sit in a folder (`identity/members.csv`), so none can take README.txt's or
//   manifest.json's place.
// - The manifest names every file with its size and SHA-256, so the person can check none changed.
import { createHash } from 'node:crypto';
import type { Writable } from 'node:stream';
import { toCsv } from './csv.ts';
import { readme } from './readme.ts';
import type {
  Described,
  ExportContext,
  ExportLanguage,
  ExportOut,
  PersonalDataHandler,
  Subject,
} from './types.ts';
import { createZipWriter } from './zip.ts';

export type ExportScope = { readonly kind: 'company' } | ({ readonly name: string } & SubjectScope);
/** One person's export, member or customer: the scope is the subject's kind. */
type SubjectScope = {
  [Kind in Subject['kind']]: {
    readonly kind: Kind;
    readonly subject: Extract<Subject, { kind: Kind }>;
  };
}[Subject['kind']];

const idOf = (subject: Subject) =>
  subject.kind === 'member' ? subject.userId : subject.customerId;

export interface ExportPlan {
  readonly handlers: readonly PersonalDataHandler[];
  readonly ctx: ExportContext;
  readonly scope: ExportScope;
  /** The Owner's language, for the README; English follows it. */
  readonly language: ExportLanguage;
  readonly appVersion: string;
}

export interface ManifestFile {
  readonly path: string;
  readonly bytes: number;
  readonly sha256: string;
}

const about = {
  readme: {
    en: 'This file, in your language and in English.',
    sv: 'Den här filen, på ditt språk och på engelska.',
    de: 'Diese Datei, in Ihrer Sprache und auf Englisch.',
    ar: 'هذا الملف، بلغتك وبالإنجليزية.',
  },
  manifest: {
    en: 'What the export is, when it was made, and every file with its size and SHA-256 checksum.',
    sv: 'Vad exporten är, när den gjordes, och varje fil med dess storlek och SHA-256-kontrollsumma.',
    de: 'Was der Export ist, wann er erstellt wurde, und jede Datei mit Größe und SHA-256-Prüfsumme.',
    ar: 'ما هو التصدير ومتى أُنشئ، وكل ملف مع حجمه وبصمة SHA-256 الخاصة به.',
  },
} satisfies Record<string, Described>;

const sha256 = (data: Buffer) => createHash('sha256').update(data).digest('hex');

/** The ZIP's name: ours, from the workspace address (already a safe slug), the scope and the day. */
export function exportFileName(workspace: string, scope: ExportScope, day: string): string {
  const what =
    scope.kind === 'company' ? 'company' : `${scope.kind}-${idOf(scope.subject).slice(0, 8)}`;
  return `erp-system-${workspace}-${what}-${day}.zip`;
}

/** Writes the whole export into `stream`, and ends it. Rejects if any module fails. */
export async function writeExport(stream: Writable, plan: ExportPlan): Promise<ManifestFile[]> {
  const { ctx, scope } = plan;
  const zip = createZipWriter(stream);
  const files: ManifestFile[] = [];
  const described: { path: string; about: Described }[] = [];

  async function write(path: string, data: Buffer): Promise<void> {
    await zip.add(path, data, ctx.now);
    files.push({ path, bytes: data.length, sha256: sha256(data) });
  }
  async function add(path: string, data: Buffer, fileAbout: Described): Promise<void> {
    await write(path, data);
    described.push({ path, about: fileAbout });
  }
  const inFolder = (path: string) => {
    if (!path.includes('/')) throw new Error(`a module's file must be in its folder: ${path}`);
    return path;
  };
  const out: ExportOut = {
    json: (path, value, fileAbout) =>
      add(inFolder(path), Buffer.from(`${JSON.stringify(value, null, 2)}\n`, 'utf8'), fileAbout),
    csv: (path, header, rows, fileAbout) => add(inFolder(path), toCsv(header, rows), fileAbout),
    file: (path, data, fileAbout) => add(inFolder(path), data, fileAbout),
    folder(folder, folderAbout) {
      let isDescribed = false;
      return async (name, data) => {
        const path = `${folder}/${name}`;
        await write(path, data);
        // One with nothing in it isn't in the ZIP either.
        if (!isDescribed) described.push({ path: `${folder}/`, about: folderAbout });
        isDescribed = true;
        return path;
      };
    },
  };

  for (const handler of plan.handlers) {
    if (scope.kind === 'company') await handler.exportCompany(ctx, out);
    else await handler.exportPerson(ctx, scope.subject, out);
  }

  const text = readme(plan.language, {
    company: ctx.company,
    person: scope.kind === 'company' ? undefined : scope.name,
    at: ctx.now,
    files: [
      ...described,
      { path: 'README.txt', about: about.readme },
      { path: 'manifest.json', about: about.manifest },
    ],
  });
  await add('README.txt', text, about.readme);
  const manifest = {
    format: 'erp-system-export',
    formatVersion: 1,
    appVersion: plan.appVersion,
    scope: scope.kind,
    company: { id: ctx.company.id, workspace: ctx.company.workspace, name: ctx.company.name },
    ...(scope.kind === 'company' ? {} : { subject: { kind: scope.kind, id: idOf(scope.subject) } }),
    exportedAt: ctx.now.toISOString(),
    files: [...files],
  };
  await zip.add('manifest.json', Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`), ctx.now);
  await zip.finish();
  return files;
}
