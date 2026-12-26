// Test PDFs for the receipts (SPEC-finance §7): one empty page, written by hand.

/** A small PDF that readers open, with whatever comes after its `%%EOF`. */
export function makePdf({
  version = '1.7',
  ending = '\n',
  text = '',
}: { version?: string; ending?: string; text?: string } = {}): Buffer {
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] >>',
    `<< /Producer (${text}) >>`,
  ];
  let body = `%PDF-${version}\n`;
  const starts = objects.map((object, i) => {
    const at = body.length;
    body += `${i + 1} 0 obj\n${object}\nendobj\n`;
    return at;
  });
  const table = starts.map((at) => `${String(at).padStart(10, '0')} 00000 n \n`).join('');
  const size = objects.length + 1;
  const trailer = `trailer\n<< /Size ${size} /Root 1 0 R /Info 4 0 R >>\nstartxref\n${body.length}`;
  body += `xref\n0 ${size}\n0000000000 65535 f \n${table}${trailer}\n%%EOF${ending}`;
  return Buffer.from(body, 'latin1');
}
