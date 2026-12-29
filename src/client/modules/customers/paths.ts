// Where the customer pages live (SPEC-customers §10), and what they tell each other when moving.
// That goes in the history's own state, never in the address: the search text is often a person's
// name (§4).
import { workspaceHref } from '../identity/paths.ts';
import type { DeletedState } from '../privacy/paths.ts';

export function customersHref(workspace: string): string {
  return workspaceHref(workspace, '/customers');
}

export function newCustomerHref(workspace: string): string {
  return `${customersHref(workspace)}/new`;
}

export function customerHref(workspace: string, id: string): string {
  return `${customersHref(workspace)}/${encodeURIComponent(id)}`;
}

/** Everything that has happened with them, the second tab of their page (SPEC-insights §6, T55). */
export function customerHistoryHref(workspace: string, id: string): string {
  return `${customerHref(workspace, id)}/history`;
}

export function editCustomerHref(workspace: string, id: string): string {
  return `${customerHref(workspace, id)}/edit`;
}

export function deleteCustomerHref(workspace: string, id: string): string {
  return `${customerHref(workspace, id)}/delete`;
}

/** The list: what's searched for, so going back finds the same customers. */
export interface CustomersState extends DeletedState {
  search?: string;
}

/** What their page tells the tab under the contact details. */
export interface CustomerTab {
  /** They were deleted meanwhile. */
  onGone: () => void;
}

/** One customer's pages. */
export interface CustomerState {
  /** The list they were opened from: its query, and what was searched for. */
  list?: { query: string; search: string };
  /** What the form just did, for the customer's page to say once. */
  done?: 'added' | 'saved';
}
