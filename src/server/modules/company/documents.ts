// What the company module needs to know about quotes and invoices, which `sales` will own (T37,
// T43). Until then no company has any, so nothing is locked. Tests pass their own answers.
import type { CompanyScope } from '../identity/scope.ts';

export interface CompanyDocuments {
  /** The company has a quote or an invoice, drafts included: its country is locked (§7). */
  any(scope: CompanyScope): Promise<boolean>;
  /** A document of this kind has been issued: its number pattern is locked (§5). */
  issued(scope: CompanyScope, kind: 'quote' | 'invoice'): Promise<boolean>;
}

export const noDocumentsYet: CompanyDocuments = {
  any: () => Promise.resolve(false),
  issued: () => Promise.resolve(false),
};
