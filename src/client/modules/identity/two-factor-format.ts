// The small pieces of the 2FA pages that aren't React (SPEC-identity §8, T20): the key grouped for
// reading aloud, the QR code as one SVG path, and the backup codes as a text file.

/** `JBSWY3DPEHPK3PXP` → `JBSW Y3DP EHPK 3PXP`: easier to read and type into an app by hand. */
export function groupKey(secret: string): string {
  return (secret.match(/.{1,4}/g) ?? []).join(' ');
}

/**
 * The dark modules of a QR code as one SVG path, a 1×1 square each, in module units. One path
 * instead of hundreds of rects, and no style attribute, so the strict CSP has nothing to object to.
 */
export function qrPath(modules: readonly (readonly boolean[])[]): string {
  const squares: string[] = [];
  modules.forEach((row, y) => {
    row.forEach((dark, x) => {
      if (dark) squares.push(`M${x} ${y}h1v1h-1z`);
    });
  });
  return squares.join('');
}

/** The text file someone saves their backup codes in: one line about them, then one code a line. */
export function backupCodesFile(heading: string, codes: readonly string[]): string {
  return `${[heading, '', ...codes].join('\n')}\n`;
}
