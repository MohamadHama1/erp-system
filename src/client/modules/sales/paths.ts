// Where the quote pages live (SPEC-sales §16, T42), and what they tell each other when moving. That
// goes in the history's own state, never in the address: what's searched for is often a name (LOG-2).
import { workspaceHref } from '../identity/paths.ts';

export function quotesHref(workspace: string): string {
  return workspaceHref(workspace, '/quotes');
}

export function newQuoteHref(workspace: string): string {
  return `${quotesHref(workspace)}/new`;
}

export function quoteHref(workspace: string, id: string): string {
  return `${quotesHref(workspace)}/${encodeURIComponent(id)}`;
}

export function editQuoteHref(workspace: string, id: string): string {
  return `${quoteHref(workspace, id)}/edit`;
}

/** The list: what's searched for, so going back finds the same quotes, and what was just done. */
export interface QuotesState {
  search?: string;
  /** A draft was deleted, for the list to say once. */
  deleted?: boolean;
}

/** One quote's pages. */
export interface QuoteState {
  /** The list they were opened from: its query, and what was searched for. */
  list?: { query: string; search: string };
  /** What was just done, for the quote's page to say once. */
  done?: 'added' | 'saved' | 'copied';
}

/** Where "back to the list" goes: the list as it was left. */
export function backToQuotes(
  workspace: string,
  list: QuoteState['list'],
): { to: string; state: QuotesState } {
  return {
    to: `${quotesHref(workspace)}${list?.query ?? ''}`,
    state: list === undefined ? {} : { search: list.search },
  };
}
