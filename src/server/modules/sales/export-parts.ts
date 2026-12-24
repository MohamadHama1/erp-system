// What the exports of quotes and invoices share (SPEC-sales §12, SPEC-privacy §5): the columns both
// tables have, and how a line and the sealed copy of the seller are written out.
import type { invoiceLines, quoteLines, quotes } from '../../db/schema/index.ts';
import type { FieldCipher } from '../../security/field-crypto.ts';
import type { PrintedSeller } from '../../../shared/sales/printed.ts';
import type { CsvValue } from '../privacy/csv.ts';
import { openSeller } from './documents.ts';

/** The columns quotes and invoices have in common. */
type DocumentRow = Omit<
  typeof quotes.$inferSelect,
  'status' | 'validUntil' | 'answeredOn' | 'sentBy'
>;
type LineRow = Omit<typeof quoteLines.$inferSelect, 'quoteId'> | typeof invoiceLines.$inferSelect;

/** What's on a document, without anyone of the staff. */
export const contentOf = (row: DocumentRow) => ({
  reference: row.reference,
  text: row.text,
  language: row.language,
  buyer: row.buyerName === null ? null : { name: row.buyerName, ...row.buyerAddress },
  notes: row.notes,
  smallBusinessExempt: row.smallBusinessExempt,
  vatPerRate: row.vatPerRate,
  net: row.net,
  vat: row.vat,
  total: row.total,
  createdAt: row.createdAt,
  updatedAt: row.updatedAt,
});

/** The seller's details as the document printed them, or null for a draft. */
export const sellerIn = <Printed extends PrintedSeller>(
  cipher: FieldCipher,
  row: DocumentRow,
): Printed | null => (row.seller === null ? null : openSeller<Printed>(cipher, row));

const lineOf = (line: LineRow) => ({
  description: line.description,
  quantity: line.quantity,
  unit: line.unit,
  unitPrice: line.unitPrice,
  vatRate: line.vatRate,
  exemptReason: line.exemptReason,
  basisPoints: line.basisPoints,
  net: line.net,
});

/** The lines of each document, in the order they were read. */
export function linesOfEach<Line extends LineRow>(
  lines: readonly Line[],
  documentOf: (line: Line) => string,
): (documentId: string) => ReturnType<typeof lineOf>[] {
  const linesIn = new Map<string, Line[]>();
  for (const line of lines) {
    const id = documentOf(line);
    linesIn.set(id, [...(linesIn.get(id) ?? []), line]);
  }
  return (id) => (linesIn.get(id) ?? []).map(lineOf);
}

export const lineHeader = [
  'position',
  'description',
  'quantity',
  'unit',
  'unit_price',
  'vat_rate',
  'exempt_reason',
  'basis_points',
  'net',
] as const;

export const lineCells = (line: LineRow): CsvValue[] => [
  line.position,
  line.description,
  line.quantity,
  line.unit,
  line.unitPrice,
  line.vatRate,
  line.exemptReason,
  line.basisPoints,
  line.net,
];

export const textHeader = [
  'reference',
  'text',
  'language',
  'seller_name',
  'seller_tax_number',
  'seller_vat_number',
] as const;

export const textCells = (row: DocumentRow, seller: PrintedSeller | null): CsvValue[] => [
  row.reference,
  row.text,
  row.language,
  seller?.name ?? null,
  seller?.taxNumber ?? null,
  seller?.vatNumber ?? null,
];

export const buyerHeader = [
  'buyer_name',
  'buyer_street',
  'buyer_street2',
  'buyer_postal_code',
  'buyer_city',
  'buyer_country',
  'small_business_exempt',
  'net',
  'vat',
  'total',
] as const;

export const buyerCells = (row: DocumentRow): CsvValue[] => [
  row.buyerName,
  row.buyerAddress?.street ?? null,
  row.buyerAddress?.street2 ?? null,
  row.buyerAddress?.postalCode ?? null,
  row.buyerAddress?.city ?? null,
  row.buyerAddress?.country ?? null,
  row.smallBusinessExempt,
  row.net,
  row.vat,
  row.total,
];
