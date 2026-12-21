import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { unzip } from '../../../../tests/fixtures/unzip.ts';
import { createZipWriter } from './zip.ts';

const at = new Date('2026-12-21T10:30:44.000Z');

/** Writes `files` into a ZIP and returns its bytes. */
async function zipOf(files: [string, Buffer][]): Promise<Buffer> {
  const out = new PassThrough();
  const chunks: Buffer[] = [];
  out.on('data', (chunk: Buffer) => chunks.push(chunk));
  const zip = createZipWriter(out);
  for (const [name, data] of files) await zip.add(name, data, at);
  await zip.finish();
  return Buffer.concat(chunks);
}

const files: [string, Buffer][] = [
  ['readme.txt', Buffer.from('Vad varje fil innehåller. ما يحتويه كل ملف.\r\n', 'utf8')],
  ['identity/members.csv', Buffer.from('id,name\r\n1,Åsa\r\n'.repeat(200), 'utf8')],
  ['identity/empty.json', Buffer.alloc(0)],
  // Random bytes don't deflate, so they're stored as they are.
  ['files/company/logo.png', randomBytes(4096)],
];

describe('the ZIP writer', () => {
  it('writes files that read back byte for byte, with their CRC-32s', async () => {
    const read = unzip(await zipOf(files));
    expect([...read.keys()]).toEqual(files.map(([name]) => name));
    for (const [name, data] of files) expect(read.get(name)?.data.equals(data), name).toBe(true);
  });

  it('deflates what gets smaller, stores what doesn’t, and marks names as UTF-8', async () => {
    const read = unzip(await zipOf(files));
    expect(read.get('identity/members.csv')?.method).toBe(8);
    expect(read.get('files/company/logo.png')?.method).toBe(0);
    expect(read.get('identity/empty.json')?.method).toBe(0);
    for (const file of read.values()) expect(file.flags & 0x0800).toBe(0x0800);
  });

  it('makes an archive that unzip -t accepts', async (context) => {
    const probe = spawnSync('unzip', ['-v'], { encoding: 'utf8' });
    if (probe.error !== undefined) context.skip(); // CI's Linux has unzip; not every machine does
    const folder = mkdtempSync(join(tmpdir(), 'erp-zip-'));
    try {
      const path = join(folder, 'export.zip');
      writeFileSync(path, await zipOf(files));
      const test = spawnSync('unzip', ['-t', path], { encoding: 'utf8' });
      expect(test.stdout).toContain('No errors detected');
      expect(test.status).toBe(0);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });

  it('writes each file as it’s added, before the archive is finished', async () => {
    const out = new PassThrough();
    const chunks: Buffer[] = [];
    out.on('data', (chunk: Buffer) => chunks.push(chunk));
    const zip = createZipWriter(out);
    await zip.add('one.txt', Buffer.from('first'), at);
    expect(Buffer.concat(chunks).includes(Buffer.from('one.txt'))).toBe(true);
    await zip.finish();
  });

  it('refuses names that could reach outside the folder, or that a person typed', async () => {
    const zip = createZipWriter(new PassThrough());
    for (const name of [
      '../escape.txt',
      'identity/../../escape.txt',
      '/absolute.txt',
      'C:/windows.txt',
      'back\\slash.txt',
      'é.txt',
      'space name.txt',
      'identity//double.txt',
      '.hidden',
      'name\u0000.txt',
      `${'a'.repeat(201)}`,
    ]) {
      await expect(zip.add(name, Buffer.from('x'), at), name).rejects.toThrow(/file name/);
    }
  });

  it('refuses the same name twice, and adding after the end', async () => {
    const zip = createZipWriter(new PassThrough());
    await zip.add('one.txt', Buffer.from('x'), at);
    await expect(zip.add('one.txt', Buffer.from('y'), at)).rejects.toThrow(/already in the ZIP/);
    await zip.finish();
    await expect(zip.add('two.txt', Buffer.from('z'), at)).rejects.toThrow(/finished/);
  });
});
