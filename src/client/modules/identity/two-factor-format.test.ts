import { encode } from 'uqr';
import { describe, expect, it } from 'vitest';
import { backupCodesFile, groupKey, qrPath } from './two-factor-format.ts';

describe('the 2FA pages’ formatting', () => {
  it('groups the key in fours', () => {
    expect(groupKey('JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP')).toBe(
      'JBSW Y3DP EHPK 3PXP JBSW Y3DP EHPK 3PXP',
    );
    expect(groupKey('ABCDEF')).toBe('ABCD EF');
    expect(groupKey('')).toBe('');
  });

  it('draws one square for each dark module, and nothing for the light ones', () => {
    expect(
      qrPath([
        [true, false],
        [false, true],
      ]),
    ).toBe('M0 0h1v1h-1zM1 1h1v1h-1z');
    expect(qrPath([[false]])).toBe('');
  });

  it('draws a real otpauth QR code with every dark module of uqr’s pattern', () => {
    const uri =
      'otpauth://totp/ERP%20System:astrid%40nordvik-lund.example?secret=JBSWY3DPEHPK3PXP&issuer=ERP%20System&algorithm=SHA1&digits=6&period=30';
    const { data, size } = encode(uri, { ecc: 'M', border: 0 });
    const dark = data.flat().filter(Boolean).length;
    expect(size).toBeGreaterThan(21);
    expect(qrPath(data).match(/M/g)).toHaveLength(dark);
    expect(qrPath(data)).not.toMatch(/[^Mhvz0-9 -]/);
  });

  it('writes the backup codes one a line, under a heading', () => {
    expect(backupCodesFile('Backup codes', ['abcde-12345', 'fghij-67890'])).toBe(
      'Backup codes\n\nabcde-12345\nfghij-67890\n',
    );
  });
});
