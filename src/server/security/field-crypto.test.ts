// DB-3: encrypted fields round-trip, and refuse to decrypt anywhere but where they were sealed.
import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { createFieldCipher } from './field-crypto.ts';

const key = () => randomBytes(32).toString('base64');
const cipher = createFieldCipher(key());
const companyA = { companyId: '0b8f6a52-4d2e-4f3c-9a1b-1c2d3e4f5a6b', column: 'iban' };
const iban = 'SE4550000000058398257466';

describe('encrypted fields (DB-3)', () => {
  it('round-trip, with the key version first and none of the value in sight', () => {
    const sealed = cipher.encrypt(iban, companyA);
    expect(sealed.startsWith('v1:')).toBe(true);
    expect(sealed).not.toContain('5839');
    expect(cipher.decrypt(sealed, companyA)).toBe(iban);
    expect(cipher.decrypt(cipher.encrypt('', companyA), companyA)).toBe('');
    expect(cipher.decrypt(cipher.encrypt('Malmö ß 😀', companyA), companyA)).toBe('Malmö ß 😀');
  });

  it('use a new IV every time', () => {
    expect(cipher.encrypt(iban, companyA)).not.toBe(cipher.encrypt(iban, companyA));
  });

  it("can't be read in another company's row", () => {
    const sealed = cipher.encrypt(iban, companyA);
    const companyB = { ...companyA, companyId: 'a7c1e2d3-0000-4000-8000-000000000001' };
    expect(() => cipher.decrypt(sealed, companyB)).toThrow();
  });

  it("can't be read in another column", () => {
    const sealed = cipher.encrypt(iban, companyA);
    expect(() => cipher.decrypt(sealed, { ...companyA, column: 'bankgiro' })).toThrow();
  });

  it("can't be read in another row, when the table has many (T32)", () => {
    const row = { ...companyA, column: 'vat_id', rowId: 'b1b1b1b1-0000-4000-8000-000000000001' };
    const sealed = cipher.encrypt('SE850100123701', row);
    expect(cipher.decrypt(sealed, row)).toBe('SE850100123701');
    const other = { ...row, rowId: 'b1b1b1b1-0000-4000-8000-000000000002' };
    expect(() => cipher.decrypt(sealed, other)).toThrow();
    const { rowId, ...withoutRow } = row;
    void rowId;
    expect(() => cipher.decrypt(sealed, withoutRow)).toThrow();
    expect(() => cipher.decrypt(cipher.encrypt('x', withoutRow), row)).toThrow();
  });

  it('still open a value sealed before rows were part of it', () => {
    // Made by T27's code, with this throwaway key: the company profile's rows look like this.
    const before = createFieldCipher(Buffer.alloc(32, 7).toString('base64'));
    const stored = 'v1:YjgnBllPGPBvtPDjnLxGB0ZPzsZVz312KeHnZSK3igwxWzKAgAqDx_AUOmtX57Efq3_Fkw';
    expect(before.decrypt(stored, companyA)).toBe(iban);
  });

  it('refuse a changed value', () => {
    const sealed = cipher.encrypt(iban, companyA);
    const bytes = Buffer.from(sealed.slice(3), 'base64url');
    bytes[14] = (bytes[14] ?? 0) ^ 1;
    expect(() => cipher.decrypt(`v1:${bytes.toString('base64url')}`, companyA)).toThrow();
  });

  it('refuse another key, another version and a value too short to hold a tag', () => {
    const sealed = cipher.encrypt(iban, companyA);
    expect(() => createFieldCipher(key()).decrypt(sealed, companyA)).toThrow();
    expect(() => cipher.decrypt(`v2:${sealed.slice(3)}`, companyA)).toThrow('format');
    expect(() => cipher.decrypt('v1:AAAA', companyA)).toThrow('too short');
  });

  it('need a 32-byte key', () => {
    expect(() => createFieldCipher(randomBytes(16).toString('base64'))).toThrow('32 bytes');
  });
});

describe('encrypted files (SPEC-sales §9, T44)', () => {
  const whose = {
    companyId: companyA.companyId,
    kind: 'invoice' as const,
    documentId: 'b1b1b1b1-0000-4000-8000-000000000001',
  };
  const file = Buffer.from('%PDF-1.7 Lindholm Bygg AB');

  it('round-trip, with nothing of what’s in them in sight', () => {
    const sealed = cipher.encryptFile(file, whose);
    expect(sealed.includes('PDF')).toBe(false);
    expect(sealed.includes('Lindholm')).toBe(false);
    expect(cipher.decryptFile(sealed, whose).equals(file)).toBe(true);
    expect(cipher.encryptFile(file, whose).equals(sealed)).toBe(false);
  });

  it('open for their own document only: not another one, nor a quote with its ID, nor elsewhere', () => {
    const sealed = cipher.encryptFile(file, whose);
    for (const other of [
      { ...whose, documentId: 'b1b1b1b1-0000-4000-8000-000000000002' },
      { ...whose, kind: 'quote' as const },
      { ...whose, companyId: 'a7c1e2d3-0000-4000-8000-000000000001' },
    ]) {
      expect(() => cipher.decryptFile(sealed, other)).toThrow();
    }
    expect(() => createFieldCipher(key()).decryptFile(sealed, whose)).toThrow();
  });

  it('refuse a changed, cut or unknown file', () => {
    const sealed = cipher.encryptFile(file, whose);
    const changed = Buffer.from(sealed);
    changed[20] = (changed[20] ?? 0) ^ 1;
    const later = Buffer.from(sealed);
    later[0] = 2;
    for (const bad of [changed, later, sealed.subarray(0, 40), file, Buffer.alloc(0)]) {
      expect(() => cipher.decryptFile(bad, whose)).toThrow();
    }
  });

  it('never open as a field, nor a field as a file', () => {
    const where = { companyId: whose.companyId, column: 'invoice', rowId: whose.documentId };
    const field = Buffer.from(cipher.encrypt('x', where).slice(3), 'base64url');
    const asFile = Buffer.concat([Buffer.from([1]), field]);
    expect(() => cipher.decryptFile(asFile, whose)).toThrow();
    const sealed = cipher.encryptFile(file, whose).subarray(1).toString('base64url');
    expect(() => cipher.decrypt(`v1:${sealed}`, where)).toThrow();
  });
});
