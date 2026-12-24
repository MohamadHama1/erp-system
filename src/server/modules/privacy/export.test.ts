import { createHash } from 'node:crypto';
import { PassThrough } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { unzip } from '../../../../tests/fixtures/unzip.ts';
import type { CompanyScope } from '../identity/scope.ts';
import { exportFileName, writeExport, type ExportScope } from './export.ts';
import type { Described, ExportContext, PersonalDataHandler } from './types.ts';

const about: Described = { en: 'English', sv: 'Svenska', de: 'Deutsch', ar: 'العربية' };
const ctx: ExportContext = {
  // The fake handlers below never touch the database.
  scope: {} as CompanyScope,
  company: { id: 'c1', name: 'Ljungby Måleri AB', workspace: 'ljungby-maleri', country: 'SE' },
  now: new Date('2026-12-21T10:30:00.000Z'),
};

function handler(module: string, write: PersonalDataHandler['exportCompany']): PersonalDataHandler {
  return {
    module,
    tables: [],
    noticeSections: [],
    exportCompany: write,
    exportPerson: (context, _subject, out) => write(context, out),
    describeErasure: () => Promise.resolve([]),
    erasePerson: () => Promise.resolve([]),
    eraseCompany: () => Promise.resolve(),
  };
}

const modules = [
  handler('identity', async (_ctx, out) => {
    await out.json('identity/members.json', { members: [{ name: 'Maja Ljung' }] }, about);
    await out.csv('identity/members.csv', ['name'], [['=cmd'], ['Åsa']], about);
  }),
  handler('company', (_ctx, out) => out.file('files/company/logo.png', Buffer.from('png'), about)),
];

async function exported(scope: ExportScope, language: 'en' | 'sv' = 'sv', handlers = modules) {
  const stream = new PassThrough();
  const chunks: Buffer[] = [];
  stream.on('data', (chunk: Buffer) => chunks.push(chunk));
  await writeExport(stream, { handlers, ctx, scope, language, appVersion: '1.2.3' });
  return unzip(Buffer.concat(chunks));
}

const text = (files: Map<string, { data: Buffer }>, name: string) =>
  files.get(name)?.data.toString('utf8') ?? '';

describe('an export', () => {
  it('holds each module’s files, then README.txt and manifest.json', async () => {
    const files = await exported({ kind: 'company' });
    expect([...files.keys()]).toEqual([
      'identity/members.json',
      'identity/members.csv',
      'files/company/logo.png',
      'README.txt',
      'manifest.json',
    ]);
    // CSV through csv.ts: the byte-order mark, and the formula defused.
    expect(text(files, 'identity/members.csv')).toBe("\uFEFFname\r\n'=cmd\r\nÅsa\r\n");
  });

  it('describes a folder of files alike once, and lists each one in the manifest', async () => {
    const paths: string[] = [];
    const files = await exported({ kind: 'company' }, 'en', [
      handler('sales', async (_ctx, out) => {
        const save = out.folder('files/sales/invoices', about);
        out.folder('files/sales/quotes', about);
        for (const name of ['F-1.pdf', 'F-2.pdf']) paths.push(await save(name, Buffer.from(name)));
      }),
    ]);
    expect(paths).toEqual(['files/sales/invoices/F-1.pdf', 'files/sales/invoices/F-2.pdf']);
    expect([...files.keys()]).toEqual([...paths, 'README.txt', 'manifest.json']);
    const readme = text(files, 'README.txt');
    expect(readme.match(/files\/sales.*/g)).toEqual(['files/sales/invoices/']);
    const { files: listed } = JSON.parse(text(files, 'manifest.json')) as {
      files: { path: string }[];
    };
    expect(listed.map(({ path }) => path)).toEqual([...paths, 'README.txt']);
  });

  it('lists every other file in the manifest, with its size and the right SHA-256', async () => {
    const files = await exported({ kind: 'company' });
    const manifest = JSON.parse(text(files, 'manifest.json')) as {
      scope: string;
      appVersion: string;
      exportedAt: string;
      company: { workspace: string };
      files: { path: string; bytes: number; sha256: string }[];
    };
    expect(manifest).toMatchObject({
      scope: 'company',
      appVersion: '1.2.3',
      exportedAt: '2026-12-21T10:30:00.000Z',
      company: { workspace: 'ljungby-maleri' },
    });
    expect(manifest.files.map((file) => file.path)).toEqual(
      [...files.keys()].filter((name) => name !== 'manifest.json'),
    );
    for (const file of manifest.files) {
      const data = files.get(file.path)?.data ?? Buffer.alloc(0);
      expect(file.bytes, file.path).toBe(data.length);
      expect(file.sha256, file.path).toBe(createHash('sha256').update(data).digest('hex'));
    }
  });

  it('names the member it’s about, in the Owner’s language and then English', async () => {
    const subject = { kind: 'member', userId: '3f2a9c1e-0000-4000-8000-000000000000' } as const;
    const files = await exported({ kind: 'member', subject, name: 'Oskar Nyberg' });
    const readme = text(files, 'README.txt');
    expect(readme).toContain('Uppgifterna om Oskar Nyberg');
    expect(readme).toContain('The data about Oskar Nyberg');
    expect(readme.indexOf('Svenska')).toBeLessThan(readme.indexOf('English'));
    for (const name of files.keys()) expect(readme).toContain(name);
    const manifest = JSON.parse(text(files, 'manifest.json')) as { subject: unknown };
    expect(manifest.subject).toEqual({ kind: 'member', id: subject.userId });
  });

  it('names a customer the same way, and the manifest says it’s one (T32)', async () => {
    const subject = {
      kind: 'customer',
      customerId: '7b1d5e2f-0000-4000-8000-000000000000',
    } as const;
    const files = await exported({ kind: 'customer', subject, name: 'Kafé Måsen' });
    expect(text(files, 'README.txt')).toContain('Uppgifterna om Kafé Måsen');
    expect(JSON.parse(text(files, 'manifest.json'))).toMatchObject({
      scope: 'customer',
      subject: { kind: 'customer', id: subject.customerId },
    });
  });

  it('writes English once when the Owner reads English', async () => {
    const readme = text(await exported({ kind: 'company' }, 'en'), 'README.txt');
    expect(readme.match(/ERP System: data export/g)).toHaveLength(1);
  });

  it('keeps each module’s files in a folder, so none takes the README’s place', async () => {
    const intruder = handler('intruder', (_ctx, out) =>
      out.json('manifest.json', { forged: true }, about),
    );
    await expect(exported({ kind: 'company' }, 'en', [intruder])).rejects.toThrow(/folder/);
  });
});

describe('the export’s file name', () => {
  it('is ours: the workspace, the scope and the day', () => {
    expect(exportFileName('ljungby-maleri', { kind: 'company' }, '2026-12-21')).toBe(
      'erp-system-ljungby-maleri-company-2026-12-21.zip',
    );
    const subject = { kind: 'member', userId: '3f2a9c1e-0000-4000-8000-000000000000' } as const;
    expect(
      exportFileName('ljungby-maleri', { kind: 'member', subject, name: '../evil' }, '2026-12-21'),
    ).toBe('erp-system-ljungby-maleri-member-3f2a9c1e-2026-12-21.zip');
    const customer = {
      kind: 'customer',
      customerId: '7b1d5e2f-0000-4000-8000-000000000000',
    } as const;
    expect(
      exportFileName(
        'ljungby-maleri',
        { kind: 'customer', subject: customer, name: '../evil' },
        '2026-12-21',
      ),
    ).toBe('erp-system-ljungby-maleri-customer-7b1d5e2f-2026-12-21.zip');
  });
});
