import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { companyFiles, isMissing } from './company-files.ts';

const company = '0b8f6a52-4d2e-4f3c-9a1b-1c2d3e4f5a6b';
const other = 'a7c1e2d3-0000-4000-8000-000000000001';
let storageDir: string;

beforeAll(async () => {
  storageDir = await mkdtemp(join(tmpdir(), 'company-files-'));
});
afterAll(() => rm(storageDir, { recursive: true, force: true }));

describe('a company’s files (INP-5)', () => {
  const open = () => companyFiles(storageDir, { folder: 'sales', extensions: ['enc'] });

  it('go under a random name in the company’s own folder, and come back as they were', async () => {
    const files = open();
    const file = await files.save(company, 'enc', Buffer.from('one'));
    const second = await files.save(company, 'enc', Buffer.from('two'));
    expect(file).toMatch(/^[0-9a-f-]{36}\.enc$/);
    expect(second).not.toBe(file);
    expect((await files.read(company, file)).toString()).toBe('one');
    expect((await readdir(join(storageDir, 'uploads', 'sales', company))).sort()).toEqual(
      [file, second].sort(),
    );
    await expect(files.read(other, file)).rejects.toSatisfy(isMissing);
  });

  it('are deleted one by one or all at once, and never twice with an error', async () => {
    const files = open();
    const mine = await files.save(company, 'enc', Buffer.from('mine'));
    const theirs = await files.save(other, 'enc', Buffer.from('theirs'));
    await files.remove(company, mine);
    await files.remove(company, mine);
    await files.removeAll(company);
    await files.removeAll(company);
    await expect(files.read(company, mine)).rejects.toSatisfy(isMissing);
    expect((await files.read(other, theirs)).toString()).toBe('theirs');
  });

  it('can’t be reached by a name or an ID that isn’t one', () => {
    const files = open();
    const name = `${company}.enc`;
    for (const bad of ['../secret.enc', `../${other}/${name}`, `${name}/x`, `${company}.pdf`, '']) {
      expect(() => files.read(company, bad)).toThrow('not a file name');
    }
    for (const bad of ['..', `${company}/..`, '', company.toUpperCase()]) {
      expect(() => files.read(bad, name)).toThrow('not a company ID');
      expect(() => files.removeAll(bad)).toThrow('not a company ID');
    }
  });
});
