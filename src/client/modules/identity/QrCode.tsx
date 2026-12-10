// The setup QR code (SPEC-identity §8, T20), drawn as SVG from the module pattern `uqr` gives: no
// canvas, no inline script or style, so it works under the strict CSP. Always dark on light, in
// every design and in dark mode, because not every authenticator app reads an inverted code.
import { useMemo } from 'react';
import { encode } from 'uqr';
import { qrPath } from './two-factor-format.ts';

/** The light margin every QR code needs around it, in modules (ISO/IEC 18004). */
const quietZone = 4;

export function QrCode({ value, label }: { value: string; label: string }) {
  const { path, size } = useMemo(() => {
    const qr = encode(value, { ecc: 'M', border: 0 });
    return { path: qrPath(qr.data), size: qr.size + quietZone * 2 };
  }, [value]);

  return (
    <svg
      className="qr-code"
      viewBox={`${-quietZone} ${-quietZone} ${size} ${size}`}
      role="img"
      aria-label={label}
      shapeRendering="crispEdges"
    >
      <rect className="qr-plate" x={-quietZone} y={-quietZone} width={size} height={size} />
      <path className="qr-ink" d={path} />
    </svg>
  );
}
