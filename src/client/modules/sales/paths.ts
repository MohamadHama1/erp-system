// Where the pages of quotes and invoices live (SPEC-sales §16, T42, T43), and what they tell each
// other when moving. That goes in the history's own state, never in the address: what's searched for
// is often a name (LOG-2).
import { workspaceHref } from '../identity/paths.ts';

/** The two kinds of document, by the name their addresses, routes and words go by. */
export type DocumentKind = 'quotes' | 'invoices';

export function documentsHref(of: DocumentKind, workspace: string): string {
  return workspaceHref(workspace, `/${of}`);
}

export function newDocumentHref(of: DocumentKind, workspace: string): string {
  return `${documentsHref(of, workspace)}/new`;
}

export function documentHref(of: DocumentKind, workspace: string, id: string): string {
  return `${documentsHref(of, workspace)}/${encodeURIComponent(id)}`;
}

export function editDocumentHref(of: DocumentKind, workspace: string, id: string): string {
  return `${documentHref(of, workspace, id)}/edit`;
}

/** Where a draft is checked before it's issued. */
export function issueInvoiceHref(workspace: string, id: string): string {
  return `${documentHref('invoices', workspace, id)}/issue`;
}

/** A list: what's searched for, so going back finds the same ones, and what was just done. */
export interface ListState {
  search?: string;
  /** A draft was deleted, for the list to say once. */
  deleted?: boolean;
}

/** One document's pages. */
export interface DocumentState {
  /** The list they were opened from: its query, and what was searched for. */
  list?: { query: string; search: string };
  /** What was just done, for the document's page to say once. */
  done?: 'added' | 'saved' | 'copied' | 'corrected' | 'converted' | 'issued' | 'cancelled';
}

/** Where "back to the list" goes: the list as it was left. */
export function backToList(
  of: DocumentKind,
  workspace: string,
  list: DocumentState['list'],
): { to: string; state: ListState } {
  return {
    to: `${documentsHref(of, workspace)}${list?.query ?? ''}`,
    state: list === undefined ? {} : { search: list.search },
  };
}
