// What the company module needs to know about quotes and invoices, which `sales` owns: it answers in
// sales/numbers.ts (T42). Tests pass their own answers.
import type { CompanyScope } from '../identity/scope.ts';

export interface CompanyDocuments {
  /** The company has a quote or an invoice, drafts included: its country is locked (§7). */
  any(scope: CompanyScope): Promise<boolean>;
  /** A document of this kind has been issued: its number pattern is locked (§5). */
  issued(scope: CompanyScope, kind: DocumentKind): Promise<boolean>;
  /** The number the next document of this kind gets, if it goes out in this year. */
  nextNumber(
    scope: CompanyScope,
    kind: DocumentKind,
    pattern: string,
    year: number,
  ): Promise<string>;
}

export type DocumentKind = 'quote' | 'invoice';
